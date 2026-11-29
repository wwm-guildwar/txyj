# Where Winds Meet — Guild War

Interactive signup sheet and battle roster for weekend guild wars (19:30 UK through 24 Oct 2026, 18:30 UK from 25 Oct 2026, EU one hour ahead, and the matching China time).

Pure static site (Next.js static export) on **GitHub Pages**: https://wwm-guildwar.github.io/txyj/ The browser talks to **Supabase** directly — there is no server.

## Prerequisites

- [Node.js](https://nodejs.org/) 20+ (LTS recommended)
- npm (comes with Node.js)
- Access to the Supabase project (SQL Editor + Authentication)

## Run on localhost (development)

```bash
cp .env.example .env.local   # fill in the Supabase publishable key
npm install
npm run dev
```

Then open **http://localhost:3000**. Local dev uses the same Supabase database as the live site.

## Build locally

```bash
npm run build                # static files in out/
BASE_PATH=/txyj npm run build   # same paths as the GitHub Pages project site
```

## Tabs

1. **约战报名** — Shared registration sheet (name, availability, occupation, 替补, notes). Week nav + **历史存档** for past weeks.
2. **出战名单** — One roster per Saturday / Sunday. People are filtered by that day’s availability. Filter by occupation, then pick a name. Assigned players cannot be selected again. Max **30** people assigned (seat count can be higher).
3. **流派资料** — Tips archive. Files live in the Supabase Storage bucket `wwm-guild-glossary`; links and file list in the `glossary` doc.

## Who can edit

| | Everyone | Admin (⚙ login, top right) |
|---|---|---|
| 约战报名 add / edit / delete | ✅ | ✅ |
| 出战名单, 流派配置, 流派资料 | read-only | ✅ |
| 数据备份 export | ✅ | ✅ |
| 数据备份 import | — | ✅ |

Editing a signup still renames / clears that person’s roster seats (done by the `wwm_guild_sync_roster_slots` database function, so non-admins never get roster write access).

## Weekly rollover

At **Monday 05:00 China time** (Sunday 21:00 UK in winter, 22:00 in summer), both tabs roll to the next war weekend:

- 约战报名 is archived and starts empty for the new week
- 出战名单 “本周” jumps to the next Sat/Sun (past rosters stay under 历史存档)

The rollover happens on the first page load after the cutoff.

### Retention (keep 6 weeks)

Only the **newest 6 war weekends** are kept (current week + 5 archive weeks). Older signup archives and rosters are deleted automatically. To change it, edit `DATA_RETENTION_WEEKS` in [`src/lib/store.ts`](src/lib/store.ts) **and** `keep_weeks` in [`supabase/schema.sql`](supabase/schema.sql).

Before a week is pruned, export **数据备份** if you want a permanent local copy.

## Supabase setup (one time)

Tables use the `wwm_guild_` prefix (the Supabase project is shared with other sites).

1. **SQL Editor → New query** → paste [`supabase/schema.sql`](supabase/schema.sql) → **Run**. Creates the tables, row-level security, the glossary Storage bucket and seed rows.
2. **Authentication → Users → Add user → Create new user**: email `admin@wwm-guild.local` (or your own email), a password, tick **Auto Confirm User**.
3. Allow that user to edit (SQL Editor):

   ```sql
   INSERT INTO public.wwm_guild_admins (user_id, note)
   SELECT id, 'shared admin' FROM auth.users WHERE email = 'admin@wwm-guild.local'
   ON CONFLICT DO NOTHING;
   ```

On the site, log in with username **`admin`** and that password. To add more admins, repeat steps 2–3 with another email (e.g. `alice@wwm-guild.local` → username `alice`).

| Data | Where it lives |
|------|----------------|
| 约战报名 + 历史存档 | `wwm_guild_docs` row `store` |
| 出战名单 | `wwm_guild_rosters` (one row per date) |
| 流派配置 names | `wwm_guild_docs` row `occupations` |
| 流派资料 list / files | `wwm_guild_docs` row `glossary` + Storage bucket `wwm-guild-glossary` |
| Admin allowlist | `wwm_guild_admins` |

## Deploy (GitHub Pages)

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) builds and deploys on every push to `main`.

1. Repo **Settings → Pages → Source: GitHub Actions**.
2. Repo **Settings → Secrets and variables → Actions → Secrets**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. Optional **Variables** → `ADMIN_EMAIL_DOMAIN` if admins don’t use `@wwm-guild.local`.

The site is served at `https://<owner>.github.io/<repo>/` (`BASE_PATH` is set from the repo name). The two Supabase values are compiled into the public JS — that’s expected; row-level security is what protects the data.

## 数据备份 (export / import)

备份包含：约战报名（含历史存档）、出战名单、流派配置名列表。不含流派资料里的文件 / 外链。

On the site, open **数据备份** to download/upload that JSON. Importing requires admin login. Backups exported from the old Render site import as-is.
