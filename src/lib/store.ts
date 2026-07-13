import { promises as fs } from "fs";
import path from "path";
import { getAppCollection, isMongoConfigured } from "./mongo";
import type {
  AppData,
  OccupationsConfig,
  RegistrationWeekArchive,
} from "./types";
import {
  getActiveWeekKey,
  shiftIsoDate,
  warDayFromIso,
  weekendFromSaturday,
} from "./week";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "store.json");
const OCCUPATIONS_FILE = path.join(process.cwd(), "config", "occupations.json");

const emptyData = (): AppData => ({
  weekKey: getActiveWeekKey(),
  registrations: [],
  registrationArchives: {},
  rosters: {},
});

/**
 * Single queue for all store read-modify-write ops so concurrent
 * 添加报名 / roster edits append against the latest document instead of
 * last-write-wins overwriting each other.
 */
let storeChain: Promise<unknown> = Promise.resolve();

function enqueueStore<T>(fn: () => Promise<T>): Promise<T> {
  const run = storeChain.then(fn, fn);
  storeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function ensureDataFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(DATA_FILE, JSON.stringify(emptyData(), null, 2), "utf8");
  }
}

function normalizeAppData(parsed: Partial<AppData>): AppData {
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
    rosters:
      parsed.rosters && typeof parsed.rosters === "object"
        ? parsed.rosters
        : {},
  };
}

function needsAppDataMigrate(parsed: Partial<AppData>): boolean {
  return (
    typeof parsed.weekKey !== "string" ||
    !parsed.weekKey ||
    !parsed.registrationArchives ||
    typeof parsed.registrationArchives !== "object"
  );
}

/** How many war weekends to keep (current + archives). Default 2. */
export function getRetentionWeeks(): number {
  const raw = process.env.DATA_RETENTION_WEEKS?.trim();
  const n = raw ? Number(raw) : 2;
  if (!Number.isFinite(n) || n < 1) return 2;
  return Math.floor(n);
}

/** Saturday ISO for the war week that owns this roster date. */
function weekKeyForRosterDate(isoDate: string): string {
  const day = warDayFromIso(isoDate);
  if (day === "sunday") return shiftIsoDate(isoDate, -1);
  return isoDate;
}

/**
 * Keep only the newest `retentionWeeks` weekends (current week + recent
 * archives). Drops older registrationArchives and matching rosters.
 */
export function pruneToRetentionWeeks(
  data: AppData,
  retentionWeeks = getRetentionWeeks(),
): { data: AppData; prunedWeekKeys: string[] } {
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

  const rosters = { ...data.rosters };
  for (const date of Object.keys(rosters)) {
    const weekKey = weekKeyForRosterDate(date);
    if (!keep.has(weekKey)) {
      delete rosters[date];
      if (!prunedWeekKeys.includes(weekKey)) {
        prunedWeekKeys.push(weekKey);
      }
    }
  }

  if (prunedWeekKeys.length === 0) {
    return { data, prunedWeekKeys };
  }

  return {
    data: {
      ...data,
      registrationArchives: archives,
      rosters,
    },
    prunedWeekKeys,
  };
}

/**
 * If the active UK week (Sun 22:00 cutoff) moved on, archive the old signup
 * sheet and start a fresh empty week, then prune beyond retention.
 */
export function applyWeekRollover(
  data: AppData,
  now = new Date(),
): { data: AppData; rolled: boolean; prunedWeekKeys: string[] } {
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

async function readFileStoreRaw(): Promise<Partial<AppData>> {
  await ensureDataFile();
  const raw = await fs.readFile(DATA_FILE, "utf8");
  try {
    return JSON.parse(raw) as Partial<AppData>;
  } catch (err) {
    throw new Error(
      `Failed to parse data/store.json (${err instanceof Error ? err.message : "invalid JSON"}). ` +
        "Refusing to overwrite with empty data.",
    );
  }
}

async function readRawUnlocked(): Promise<{
  parsed: Partial<AppData>;
  needsMigrate: boolean;
}> {
  if (isMongoConfigured()) {
    const col = await getAppCollection();
    const doc = await col.findOne({ _id: "store" as const });
    if (!doc) {
      // First boot with Atlas: seed from repo file so deploy isn't empty.
      let seed: Partial<AppData> = emptyData();
      try {
        seed = await readFileStoreRaw();
      } catch {
        /* keep empty */
      }
      const normalized = normalizeAppData(seed);
      await col.replaceOne(
        { _id: "store" },
        {
          _id: "store",
          ...normalized,
          updatedAt: new Date().toISOString(),
        },
        { upsert: true },
      );
      return {
        parsed: normalized,
        needsMigrate: needsAppDataMigrate(normalized),
      };
    }
    const { _id: _ignored, updatedAt: _u, ...rest } = doc;
    return {
      parsed: rest as Partial<AppData>,
      needsMigrate: needsAppDataMigrate(rest as Partial<AppData>),
    };
  }

  const parsed = await readFileStoreRaw();
  return { parsed, needsMigrate: needsAppDataMigrate(parsed) };
}

export async function readData(): Promise<AppData> {
  const { parsed } = await readRawUnlocked();
  return normalizeAppData(parsed);
}

async function writeDataUnlocked(
  data: AppData,
  options: WriteDataOptions = {},
): Promise<void> {
  const nextRegs = data.registrations ?? [];
  if (
    !options.allowEmptyRegistrations &&
    nextRegs.length === 0 &&
    (await hasExistingActiveRegistrations())
  ) {
    throw new Error(
      "Refusing to write empty registrations over existing signup data",
    );
  }

  const payload: AppData = {
    weekKey: data.weekKey || getActiveWeekKey(),
    registrations: nextRegs,
    registrationArchives: data.registrationArchives ?? {},
    rosters: data.rosters ?? {},
  };

  if (isMongoConfigured()) {
    const col = await getAppCollection();
    await col.replaceOne(
      { _id: "store" },
      {
        _id: "store",
        ...payload,
        updatedAt: new Date().toISOString(),
      },
      { upsert: true },
    );
    return;
  }

  await ensureDataFile();
  const body = JSON.stringify(payload, null, 2) + "\n";
  const tmp = path.join(
    DATA_DIR,
    `store.${process.pid}.${Date.now()}.${crypto.randomUUID()}.tmp.json`,
  );
  await fs.writeFile(tmp, body, "utf8");
  await fs.rename(tmp, DATA_FILE);
}

export type WriteDataOptions = {
  /** Allow clearing the current signup list (rollover / last delete). */
  allowEmptyRegistrations?: boolean;
};

/** @deprecated Prefer updateData for mutations — kept for rare direct writes. */
export async function writeData(
  data: AppData,
  options: WriteDataOptions = {},
): Promise<void> {
  return enqueueStore(() => writeDataUnlocked(data, options));
}

async function loadWithRolloverUnlocked(
  now = new Date(),
): Promise<{ data: AppData; rolled: boolean }> {
  const { parsed, needsMigrate } = await readRawUnlocked();
  const current = normalizeAppData(parsed);
  const { data, rolled, prunedWeekKeys } = applyWeekRollover(current, now);
  if (rolled || needsMigrate || prunedWeekKeys.length > 0) {
    await writeDataUnlocked(data, { allowEmptyRegistrations: true });
  }
  return { data, rolled };
}

/** Read store (and persist rollover/migrate) under the store lock. */
export async function readDataWithRollover(
  now = new Date(),
): Promise<{ data: AppData; rolled: boolean }> {
  return enqueueStore(() => loadWithRolloverUnlocked(now));
}

export type UpdateDataOptions = WriteDataOptions & {
  now?: Date;
  /** If provided, write only when this returns true (default: always write). */
  shouldWrite?: (data: AppData, result: unknown) => boolean;
};

/**
 * Serialize read → mutate → write against the latest store.
 * Use this for every signup/roster mutation so concurrent adds both survive.
 */
export async function updateData<T>(
  mutator: (data: AppData) => T | Promise<T>,
  options: UpdateDataOptions = {},
): Promise<{ data: AppData; result: T; rolled: boolean }> {
  return enqueueStore(async () => {
    const { data, rolled } = await loadWithRolloverUnlocked(options.now);
    const result = await mutator(data);
    const doWrite = options.shouldWrite?.(data, result) ?? true;
    if (doWrite) {
      await writeDataUnlocked(data, {
        allowEmptyRegistrations:
          options.allowEmptyRegistrations ?? data.registrations.length === 0,
      });
    }
    return { data, result, rolled };
  });
}

async function hasExistingActiveRegistrations(): Promise<boolean> {
  try {
    if (isMongoConfigured()) {
      const col = await getAppCollection();
      const doc = await col.findOne(
        { _id: "store" },
        { projection: { registrations: 1 } },
      );
      const regs = doc?.registrations;
      return Array.isArray(regs) && regs.length > 0;
    }
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<AppData>;
    return (
      Array.isArray(parsed.registrations) && parsed.registrations.length > 0
    );
  } catch {
    return false;
  }
}

/** Resolve signup rows for a given Saturday week key. */
export function getRegistrationsForWeek(
  data: AppData,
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
  data: AppData,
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

async function readOccupationsFromFile(): Promise<OccupationsConfig> {
  const raw = await fs.readFile(OCCUPATIONS_FILE, "utf8");
  return JSON.parse(raw) as OccupationsConfig;
}

export async function readOccupations(): Promise<OccupationsConfig> {
  if (isMongoConfigured()) {
    const col = await getAppCollection();
    const doc = await col.findOne({ _id: "occupations" });
    if (!doc) {
      const seed = await readOccupationsFromFile();
      await col.replaceOne(
        { _id: "occupations" },
        {
          _id: "occupations",
          occupations: seed.occupations,
          updatedAt: new Date().toISOString(),
        },
        { upsert: true },
      );
      return seed;
    }
    const occupations = Array.isArray(doc.occupations)
      ? (doc.occupations as string[])
      : [];
    return { occupations };
  }
  return readOccupationsFromFile();
}

export async function writeOccupations(
  config: OccupationsConfig,
): Promise<void> {
  const occupations = config.occupations ?? [];
  if (isMongoConfigured()) {
    const col = await getAppCollection();
    await col.replaceOne(
      { _id: "occupations" },
      {
        _id: "occupations",
        occupations,
        updatedAt: new Date().toISOString(),
      },
      { upsert: true },
    );
    return;
  }

  const tmp = `${OCCUPATIONS_FILE}.${process.pid}.tmp`;
  const payload = JSON.stringify({ occupations }, null, 2) + "\n";
  await fs.writeFile(tmp, payload, "utf8");
  await fs.rename(tmp, OCCUPATIONS_FILE);
}

/** True when signup/roster/occupations persist to MongoDB Atlas. */
export function isPersistentCloudStore(): boolean {
  return isMongoConfigured();
}
