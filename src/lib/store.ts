import {
  DOCS_TABLE,
  ROSTERS_TABLE,
  getSupabase,
  type DocId,
} from "./supabase";
import type {
  AppData,
  DayRoster,
  OccupationsConfig,
  RegistrationWeekArchive,
} from "./types";
import { getActiveWeekKey, weekendFromSaturday } from "./week";

/**
 * Keep the newest N war weekends (current + archives).
 * Must match `keep_weeks` in wwm_guild_prune_rosters (supabase/schema.sql).
 */
export const DATA_RETENTION_WEEKS = 6;

/** Optimistic-concurrency retries before giving up on a contended write. */
const MAX_WRITE_ATTEMPTS = 5;

/** Signup sheet + archives (the publicly writable `store` doc). */
export type SignupData = Omit<AppData, "rosters">;

function fail(message: string, cause?: { message?: string } | null): never {
  throw new Error(cause?.message ? `${message}: ${cause.message}` : message);
}

function normalizeSignupData(parsed: Partial<SignupData>): SignupData {
  const archives =
    parsed.registrationArchives &&
    typeof parsed.registrationArchives === "object"
      ? parsed.registrationArchives
      : {};
  return {
    weekKey:
      typeof parsed.weekKey === "string" && parsed.weekKey
        ? parsed.weekKey
        : getActiveWeekKey(),
    registrations: Array.isArray(parsed.registrations)
      ? parsed.registrations
      : [],
    registrationArchives: archives,
  };
}

function needsSignupMigrate(parsed: Partial<SignupData>): boolean {
  return (
    typeof parsed.weekKey !== "string" ||
    !parsed.weekKey ||
    !parsed.registrationArchives ||
    typeof parsed.registrationArchives !== "object"
  );
}

/**
 * Keep only the newest `retentionWeeks` weekends of signup archives.
 * Old rosters are dropped server-side by wwm_guild_prune_rosters.
 */
export function pruneToRetentionWeeks(
  data: SignupData,
  retentionWeeks = DATA_RETENTION_WEEKS,
): { data: SignupData; prunedWeekKeys: string[] } {
  const keepCount = Math.max(1, retentionWeeks);
  const archiveKeys = Object.keys(data.registrationArchives).sort((a, b) =>
    b.localeCompare(a),
  );
  // Always keep current week; keep (N-1) newest past archives.
  const keep = new Set<string>([
    data.weekKey,
    ...archiveKeys.slice(0, keepCount - 1),
  ]);

  const prunedWeekKeys: string[] = [];
  const archives = { ...data.registrationArchives };
  for (const key of Object.keys(archives)) {
    if (!keep.has(key)) {
      delete archives[key];
      prunedWeekKeys.push(key);
    }
  }

  if (prunedWeekKeys.length === 0) {
    return { data, prunedWeekKeys };
  }
  return {
    data: { ...data, registrationArchives: archives },
    prunedWeekKeys,
  };
}

/**
 * If the active UK week (Sun 22:00 cutoff) moved on, archive the old signup
 * sheet and start a fresh empty week, then prune beyond retention.
 */
export function applyWeekRollover(
  data: SignupData,
  now = new Date(),
): { data: SignupData; rolled: boolean; prunedWeekKeys: string[] } {
  const activeKey = getActiveWeekKey(now);
  let next = data;
  let rolled = false;

  if (data.weekKey !== activeKey) {
    rolled = true;
    const archives = { ...data.registrationArchives };
    const oldKey = data.weekKey;
    if (oldKey) {
      const weekend = weekendFromSaturday(oldKey);
      const existing = archives[oldKey];
      const shouldWrite =
        !existing ||
        (data.registrations.length > 0 &&
          existing.registrations.length === 0);
      if (shouldWrite) {
        const archive: RegistrationWeekArchive = {
          saturday: weekend.saturday,
          sunday: weekend.sunday,
          registrations: data.registrations,
          archivedAt: now.toISOString(),
        };
        archives[oldKey] = archive;
      }
    }

    next = {
      ...data,
      weekKey: activeKey,
      registrations: [],
      registrationArchives: archives,
    };
  }

  const { data: pruned, prunedWeekKeys } = pruneToRetentionWeeks(next);
  return { data: pruned, rolled, prunedWeekKeys };
}

// ---------------------------------------------------------------------------
// Docs table (store / occupations / glossary)
// ---------------------------------------------------------------------------

type DocRow<T> = { data: T; version: number };

export async function readDoc<T>(id: DocId): Promise<DocRow<T> | null> {
  const { data, error } = await getSupabase()
    .from(DOCS_TABLE)
    .select("data, version")
    .eq("id", id)
    .maybeSingle();
  if (error) fail("读取数据失败", error);
  return (data as DocRow<T> | null) ?? null;
}

/** Overwrite a doc (admin-only docs; RLS rejects anyone else). */
export async function writeDoc<T>(id: DocId, value: T): Promise<void> {
  const supabase = getSupabase();
  const current = await readDoc<T>(id);
  const { data, error } = await supabase
    .from(DOCS_TABLE)
    .upsert({
      id,
      data: value,
      version: (current?.version ?? 0) + 1,
      updated_at: new Date().toISOString(),
    })
    .select("id");
  if (error) fail("保存失败", error);
  if (!data?.length) fail("保存失败（需要管理员登录）");
}

/** Write only if nobody else wrote since we read `version`. */
async function casWriteDoc<T>(
  id: DocId,
  value: T,
  version: number | null,
): Promise<boolean> {
  const supabase = getSupabase();
  const now = new Date().toISOString();
  if (version === null) {
    const { error } = await supabase
      .from(DOCS_TABLE)
      .insert({ id, data: value, version: 1, updated_at: now });
    if (!error) return true;
    if (error.code === "23505") return false;
    fail("保存失败", error);
  }
  const { data, error } = await supabase
    .from(DOCS_TABLE)
    .update({ data: value, version: version + 1, updated_at: now })
    .eq("id", id)
    .eq("version", version)
    .select("id");
  if (error) fail("保存失败", error);
  return Boolean(data?.length);
}

// ---------------------------------------------------------------------------
// Signup store (with weekly rollover)
// ---------------------------------------------------------------------------

export type WriteDataOptions = {
  /** Allow clearing the current signup list (rollover / last delete). */
  allowEmptyRegistrations?: boolean;
};

export type UpdateDataOptions = WriteDataOptions & {
  now?: Date;
  /** If provided, write only when this returns true (default: always write). */
  shouldWrite?: (data: SignupData, result: unknown) => boolean;
};

async function pruneOldRosters(): Promise<void> {
  try {
    await getSupabase().rpc("wwm_guild_prune_rosters");
  } catch {
    /* retention is best-effort; next load retries */
  }
}

/**
 * Read → rollover → mutate → compare-and-swap write of the signup store.
 * Retries on concurrent writes so simultaneous 添加报名 both survive.
 */
export async function updateData<T>(
  mutator: (data: SignupData) => T | Promise<T>,
  options: UpdateDataOptions = {},
): Promise<{ data: SignupData; result: T; rolled: boolean }> {
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const row = await readDoc<Partial<SignupData>>("store");
    const parsed = row?.data ?? {};
    const hadRegistrations =
      Array.isArray(parsed.registrations) && parsed.registrations.length > 0;
    const current = normalizeSignupData(parsed);
    const { data, rolled, prunedWeekKeys } = applyWeekRollover(
      current,
      options.now,
    );
    const housekeeping =
      !row || rolled || needsSignupMigrate(parsed) || prunedWeekKeys.length > 0;

    const result = await mutator(data);
    const doWrite = options.shouldWrite?.(data, result) ?? true;

    if (doWrite || housekeeping) {
      const allowEmpty =
        housekeeping ||
        (options.allowEmptyRegistrations ?? data.registrations.length === 0);
      if (!allowEmpty && data.registrations.length === 0 && hadRegistrations) {
        throw new Error(
          "Refusing to write empty registrations over existing signup data",
        );
      }
      const ok = await casWriteDoc("store", data, row?.version ?? null);
      if (!ok) continue;
      if (rolled || prunedWeekKeys.length > 0) await pruneOldRosters();
    }
    return { data, result, rolled };
  }
  throw new Error("保存冲突，请稍后重试");
}

/** Read store (and persist rollover/migrate). */
export async function readDataWithRollover(
  now = new Date(),
): Promise<{ data: SignupData; rolled: boolean }> {
  const { data, rolled } = await updateData(() => null, {
    now,
    shouldWrite: () => false,
  });
  return { data, rolled };
}

/** Resolve signup rows for a given Saturday week key. */
export function getRegistrationsForWeek(
  data: SignupData,
  weekSaturday: string,
): {
  saturday: string;
  sunday: string;
  registrations: AppData["registrations"];
  archivedAt: string | null;
  isCurrent: boolean;
} {
  const weekend = weekendFromSaturday(weekSaturday);
  if (weekSaturday === data.weekKey) {
    return {
      saturday: weekend.saturday,
      sunday: weekend.sunday,
      registrations: data.registrations,
      archivedAt: null,
      isCurrent: true,
    };
  }
  const archived = data.registrationArchives[weekSaturday];
  if (archived) {
    return {
      saturday: archived.saturday,
      sunday: archived.sunday,
      registrations: archived.registrations,
      archivedAt: archived.archivedAt,
      isCurrent: false,
    };
  }
  return {
    saturday: weekend.saturday,
    sunday: weekend.sunday,
    registrations: [],
    archivedAt: null,
    isCurrent: false,
  };
}

export function setRegistrationsForWeek(
  data: SignupData,
  weekSaturday: string,
  registrations: AppData["registrations"],
): void {
  if (weekSaturday === data.weekKey) {
    data.registrations = registrations;
    return;
  }
  const weekend = weekendFromSaturday(weekSaturday);
  const prev = data.registrationArchives[weekSaturday];
  data.registrationArchives[weekSaturday] = {
    saturday: weekend.saturday,
    sunday: weekend.sunday,
    registrations,
    archivedAt: prev?.archivedAt ?? new Date().toISOString(),
  };
}

/** Replace the whole signup store (backup import). Admin only via callers. */
export async function replaceSignupData(next: SignupData): Promise<void> {
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const row = await readDoc<SignupData>("store");
    if (await casWriteDoc("store", next, row?.version ?? null)) return;
  }
  throw new Error("保存冲突，请稍后重试");
}

/**
 * Propagate a signup edit into that weekend's roster seats. Runs as a
 * database function so non-admins can trigger it without roster write access.
 */
export async function syncRosterSlots(
  weekSaturday: string,
  previous: { name: string },
  next: { name: string; occupation: string } | null,
): Promise<void> {
  if (!previous.name.trim()) return;
  if (
    next &&
    next.name.trim() === previous.name.trim() &&
    !next.occupation.trim()
  ) {
    return;
  }
  const { error } = await getSupabase().rpc("wwm_guild_sync_roster_slots", {
    week_saturday: weekSaturday,
    old_name: previous.name,
    new_name: next?.name ?? null,
    new_occupation: next?.occupation ?? null,
  });
  if (error) fail("同步出战名单失败", error);
}

// ---------------------------------------------------------------------------
// Rosters
// ---------------------------------------------------------------------------

type RosterRow = { date: string; data: DayRoster; version: number };

export async function readRosters(): Promise<Record<string, DayRoster>> {
  const { data, error } = await getSupabase()
    .from(ROSTERS_TABLE)
    .select("date, data");
  if (error) fail("读取出战名单失败", error);
  const out: Record<string, DayRoster> = {};
  for (const row of (data ?? []) as Pick<RosterRow, "date" | "data">[]) {
    out[row.date] = row.data;
  }
  return out;
}

async function readRosterRow(date: string): Promise<RosterRow | null> {
  const { data, error } = await getSupabase()
    .from(ROSTERS_TABLE)
    .select("date, data, version")
    .eq("date", date)
    .maybeSingle();
  if (error) fail("读取出战名单失败", error);
  return (data as RosterRow | null) ?? null;
}

export async function readRoster(date: string): Promise<DayRoster | null> {
  return (await readRosterRow(date))?.data ?? null;
}

/** Read → mutate → compare-and-swap one day's roster (admin only). */
export async function updateRoster<T extends { roster: DayRoster }>(
  date: string,
  mutator: (existing: DayRoster | null) => T,
): Promise<T> {
  const supabase = getSupabase();
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const row = await readRosterRow(date);
    const result = mutator(row ? structuredClone(row.data) : null);
    const now = new Date().toISOString();

    if (!row) {
      const { error } = await supabase
        .from(ROSTERS_TABLE)
        .insert({ date, data: result.roster, version: 1, updated_at: now });
      if (!error) return result;
      if (error.code === "23505") continue;
      fail("保存失败", error);
    }

    const { data, error } = await supabase
      .from(ROSTERS_TABLE)
      .update({ data: result.roster, version: row.version + 1, updated_at: now })
      .eq("date", date)
      .eq("version", row.version)
      .select("date");
    if (error) fail("保存失败", error);
    if (data?.length) return result;
  }
  throw new Error("保存冲突，请稍后重试");
}

/** Replace every roster (backup import). Admin only via callers. */
export async function replaceAllRosters(
  rosters: Record<string, DayRoster>,
): Promise<void> {
  const supabase = getSupabase();
  const { error: delError } = await supabase
    .from(ROSTERS_TABLE)
    .delete()
    .neq("date", "");
  if (delError) fail("清空出战名单失败", delError);
  const rows = Object.entries(rosters).map(([date, data]) => ({
    date,
    data,
    version: 1,
    updated_at: new Date().toISOString(),
  }));
  if (rows.length === 0) return;
  const { error } = await supabase.from(ROSTERS_TABLE).insert(rows);
  if (error) fail("写入出战名单失败", error);
}

// ---------------------------------------------------------------------------
// Occupations
// ---------------------------------------------------------------------------

export async function readOccupations(): Promise<OccupationsConfig> {
  const row = await readDoc<Partial<OccupationsConfig>>("occupations");
  const occupations = row?.data?.occupations;
  return {
    occupations: Array.isArray(occupations) ? occupations : [],
  };
}

export async function writeOccupations(
  config: OccupationsConfig,
): Promise<void> {
  await writeDoc("occupations", { occupations: config.occupations ?? [] });
}