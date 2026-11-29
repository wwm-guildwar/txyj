-- WWM guild war — Supabase schema (table prefix: wwm_guild_)
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Access model (same as the old Render site):
--   * Everyone: read everything; add / edit / delete 约战报名 (the `store` doc).
--   * Admins (rows in wwm_guild_admins): also edit 出战名单, 流派配置, 流派资料, backup import.
-- The shared Supabase project hosts other sites, so "logged in" is NOT enough —
-- policies check the wwm_guild_admins allowlist.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Singleton JSON documents (mirrors the old Mongo `app` collection):
--   store       { weekKey, registrations, registrationArchives }
--   occupations { occupations: string[] }
--   glossary    { categories: [{ name, items: [...] }] }
CREATE TABLE IF NOT EXISTS public.wwm_guild_docs (
  id TEXT PRIMARY KEY CHECK (id IN ('store', 'occupations', 'glossary')),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per war day (key = ISO date, e.g. 2026-11-28).
CREATE TABLE IF NOT EXISTS public.wwm_guild_rosters (
  date TEXT PRIMARY KEY CHECK (date ~ '^\d{4}-\d{2}-\d{2}$'),
  data JSONB NOT NULL,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.wwm_guild_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  note TEXT
);

-- ---------------------------------------------------------------------------
-- Admin check
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.wwm_guild_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.wwm_guild_admins WHERE user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Grants + RLS
-- ---------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON public.wwm_guild_docs, public.wwm_guild_rosters TO anon, authenticated;
REVOKE ALL ON public.wwm_guild_admins FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wwm_guild_is_admin() TO anon, authenticated;

ALTER TABLE public.wwm_guild_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wwm_guild_rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wwm_guild_admins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "wwm_guild_docs read" ON public.wwm_guild_docs;
CREATE POLICY "wwm_guild_docs read" ON public.wwm_guild_docs
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "wwm_guild_docs public signup insert" ON public.wwm_guild_docs;
CREATE POLICY "wwm_guild_docs public signup insert" ON public.wwm_guild_docs
  FOR INSERT WITH CHECK (id = 'store');

DROP POLICY IF EXISTS "wwm_guild_docs public signup update" ON public.wwm_guild_docs;
CREATE POLICY "wwm_guild_docs public signup update" ON public.wwm_guild_docs
  FOR UPDATE USING (id = 'store') WITH CHECK (id = 'store');

DROP POLICY IF EXISTS "wwm_guild_docs admin all" ON public.wwm_guild_docs;
CREATE POLICY "wwm_guild_docs admin all" ON public.wwm_guild_docs
  FOR ALL USING (public.wwm_guild_is_admin()) WITH CHECK (public.wwm_guild_is_admin());

DROP POLICY IF EXISTS "wwm_guild_rosters read" ON public.wwm_guild_rosters;
CREATE POLICY "wwm_guild_rosters read" ON public.wwm_guild_rosters
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "wwm_guild_rosters admin all" ON public.wwm_guild_rosters;
CREATE POLICY "wwm_guild_rosters admin all" ON public.wwm_guild_rosters
  FOR ALL USING (public.wwm_guild_is_admin()) WITH CHECK (public.wwm_guild_is_admin());

-- ---------------------------------------------------------------------------
-- Roster side effects that non-admin signup edits are allowed to trigger.
-- Both validate against the stored data, so they cannot be used to edit
-- arbitrary roster seats.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.wwm_guild_patch_squads(
  squads JSONB,
  old_name TEXT,
  new_name TEXT,
  new_occupation TEXT
)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(jsonb_agg(
    CASE WHEN jsonb_typeof(sq->'slots') = 'array' THEN
      jsonb_set(sq, '{slots}', (
        SELECT COALESCE(jsonb_agg(
          CASE
            WHEN btrim(COALESCE(s->>'name', '')) <> old_name THEN s
            WHEN new_name = '' THEN
              s || jsonb_build_object('name', '', 'occupation', '', 'isUpperTower', false)
            WHEN new_occupation = '' THEN
              s || jsonb_build_object('name', new_name)
            ELSE
              s || jsonb_build_object('name', new_name, 'occupation', new_occupation)
          END
          ORDER BY i), '[]'::jsonb)
        FROM jsonb_array_elements(sq->'slots') WITH ORDINALITY AS e(s, i)
      ))
    ELSE sq END
    ORDER BY j), '[]'::jsonb)
  FROM jsonb_array_elements(COALESCE(squads, '[]'::jsonb)) WITH ORDINALITY AS q(sq, j);
$$;

-- Propagate a signup rename / occupation change / delete into that weekend's roster seats.
CREATE OR REPLACE FUNCTION public.wwm_guild_sync_roster_slots(
  week_saturday TEXT,
  old_name TEXT,
  new_name TEXT DEFAULT NULL,
  new_occupation TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  store JSONB;
  regs JSONB;
  old_n TEXT := btrim(COALESCE(old_name, ''));
  new_n TEXT := btrim(COALESCE(new_name, ''));
  new_occ TEXT := btrim(COALESCE(new_occupation, ''));
  touched INTEGER := 0;
  r RECORD;
  patched JSONB;
BEGIN
  IF old_n = '' OR week_saturday !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN 0;
  END IF;

  SELECT data INTO store FROM wwm_guild_docs WHERE id = 'store';
  IF store IS NULL THEN
    RETURN 0;
  END IF;

  IF store->>'weekKey' = week_saturday THEN
    regs := store->'registrations';
  ELSE
    regs := store->'registrationArchives'->week_saturday->'registrations';
  END IF;
  regs := COALESCE(regs, '[]'::jsonb);

  -- The new name must be a real signup with that occupation.
  IF new_n <> '' AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(regs) x
    WHERE btrim(x->>'name') = new_n
      AND btrim(COALESCE(x->>'occupation', '')) = new_occ
  ) THEN
    RETURN 0;
  END IF;

  -- A renamed / deleted name must no longer be signed up.
  IF new_n <> old_n AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(regs) x WHERE btrim(x->>'name') = old_n
  ) THEN
    RETURN 0;
  END IF;

  FOR r IN
    SELECT date, data FROM wwm_guild_rosters
    WHERE date IN (week_saturday, to_char(week_saturday::date + 1, 'YYYY-MM-DD'))
    FOR UPDATE
  LOOP
    patched := jsonb_set(
      jsonb_set(r.data, '{offense}', wwm_guild_patch_squads(r.data->'offense', old_n, new_n, new_occ)),
      '{defense}', wwm_guild_patch_squads(r.data->'defense', old_n, new_n, new_occ)
    );
    IF patched IS DISTINCT FROM r.data THEN
      patched := jsonb_set(
        patched, '{updatedAt}',
        to_jsonb(to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      );
      UPDATE wwm_guild_rosters
        SET data = patched, version = version + 1, updated_at = NOW()
        WHERE date = r.date;
      touched := touched + 1;
    END IF;
  END LOOP;

  RETURN touched;
END;
$$;

-- Weekly retention: drop rosters older than the newest `keep_weeks` war weekends.
-- Keep keep_weeks in sync with DATA_RETENTION_WEEKS in src/lib/store.ts.
CREATE OR REPLACE FUNCTION public.wwm_guild_prune_rosters()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  keep_weeks CONSTANT INTEGER := 6;
  week_key TEXT;
  active_saturday DATE;
  cutoff DATE;
  removed INTEGER;
BEGIN
  SELECT data->>'weekKey' INTO week_key FROM wwm_guild_docs WHERE id = 'store';
  IF week_key IS NULL OR week_key !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN 0;
  END IF;
  -- The store doc is publicly writable; never trust a weekKey far in the future.
  active_saturday := LEAST(week_key::date, CURRENT_DATE + 7);
  cutoff := active_saturday - 7 * (keep_weeks - 1);

  DELETE FROM wwm_guild_rosters
  WHERE (date::date - CASE WHEN extract(isodow FROM date::date) = 7 THEN 1 ELSE 0 END) < cutoff;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.wwm_guild_sync_roster_slots(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.wwm_guild_prune_rosters() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wwm_guild_sync_roster_slots(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wwm_guild_prune_rosters() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage for 流派资料 files (public download, admin upload / delete)
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('wwm-guild-glossary', 'wwm-guild-glossary', true, 10485760)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "wwm_guild glossary read" ON storage.objects;
CREATE POLICY "wwm_guild glossary read" ON storage.objects
  FOR SELECT USING (bucket_id = 'wwm-guild-glossary');

DROP POLICY IF EXISTS "wwm_guild glossary admin insert" ON storage.objects;
CREATE POLICY "wwm_guild glossary admin insert" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'wwm-guild-glossary' AND public.wwm_guild_is_admin());

DROP POLICY IF EXISTS "wwm_guild glossary admin update" ON storage.objects;
CREATE POLICY "wwm_guild glossary admin update" ON storage.objects
  FOR UPDATE USING (bucket_id = 'wwm-guild-glossary' AND public.wwm_guild_is_admin());

DROP POLICY IF EXISTS "wwm_guild glossary admin delete" ON storage.objects;
CREATE POLICY "wwm_guild glossary admin delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'wwm-guild-glossary' AND public.wwm_guild_is_admin());

-- ---------------------------------------------------------------------------
-- Seed rows (no-op if they already exist)
-- ---------------------------------------------------------------------------

INSERT INTO public.wwm_guild_docs (id, data) VALUES
  ('store', '{"weekKey": "", "registrations": [], "registrationArchives": {}}'::jsonb),
  ('occupations', '{"occupations": ["霖霖", "十方奶", "八方奶", "尘尘", "威威", "陌双", "无名", "双刀", "玉玉", "钧八", "钧钧", "风风", "十方陌", "九九", "双剑", "剑奶", "陌奶"]}'::jsonb),
  ('glossary', '{"categories": []}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- After creating the admin user (Authentication → Users → Add user,
-- e.g. admin@wwm-guild.local, "Auto Confirm User" ticked), allow it:
--
--   INSERT INTO public.wwm_guild_admins (user_id, note)
--   SELECT id, 'shared admin' FROM auth.users WHERE email = 'admin@wwm-guild.local'
--   ON CONFLICT DO NOTHING;
-- ---------------------------------------------------------------------------
