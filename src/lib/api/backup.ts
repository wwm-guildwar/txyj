import { requireAdmin } from "@/lib/admin-guard";
import { json } from "@/lib/api/http";
import {
  readDoc,
  readOccupations,
  readRosters,
  replaceAllRosters,
  replaceSignupData,
  writeOccupations,
  type SignupData,
} from "@/lib/store";
import type { AppData, OccupationsConfig } from "@/lib/types";

export type BackupPayload = {
  version: 1;
  exportedAt: string;
  store: AppData;
  occupations: OccupationsConfig;
};

function isAppData(value: unknown): value is AppData {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<AppData>;
  return (
    typeof v.weekKey === "string" &&
    Array.isArray(v.registrations) &&
    v.registrationArchives !== null &&
    typeof v.registrationArchives === "object" &&
    v.rosters !== null &&
    typeof v.rosters === "object"
  );
}

function isOccupations(value: unknown): value is OccupationsConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<OccupationsConfig>;
  return (
    Array.isArray(v.occupations) &&
    v.occupations.every((o) => typeof o === "string")
  );
}

/** Download a full backup of signup/roster store + occupations config. */
export async function GET() {
  const [signupRow, rosters, occupations] = await Promise.all([
    readDoc<Partial<SignupData>>("store"),
    readRosters(),
    readOccupations(),
  ]);
  const signup = signupRow?.data ?? {};
  const store: AppData = {
    weekKey: signup.weekKey ?? "",
    registrations: signup.registrations ?? [],
    registrationArchives: signup.registrationArchives ?? {},
    rosters,
  };
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    store,
    occupations,
  };
  const body = JSON.stringify(payload, null, 2) + "\n";
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="wwm-guild-backup-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Replace store (+ optional occupations) from an exported backup JSON.
 * Body may be the full BackupPayload or a raw AppData / store.json object.
 */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "无效 JSON" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return json({ error: "无效备份内容" }, { status: 400 });
  }

  const raw = body as Record<string, unknown>;
  let store: AppData;
  let occupations: OccupationsConfig | null = null;

  if (raw.version === 1 && isAppData(raw.store)) {
    store = raw.store;
    if (raw.occupations !== undefined) {
      if (!isOccupations(raw.occupations)) {
        return json({ error: "occupations 格式无效" }, { status: 400 });
      }
      occupations = raw.occupations;
    }
  } else if (isAppData(body)) {
    // Raw data/store.json paste
    store = body;
  } else {
    return json(
      {
        error:
          "无法识别备份格式。请使用本站「导出备份」下载的 JSON，或粘贴完整的 store.json。",
      },
      { status: 400 },
    );
  }

  await replaceSignupData({
    weekKey: store.weekKey,
    registrations: store.registrations,
    registrationArchives: store.registrationArchives,
  });
  await replaceAllRosters(store.rosters);

  if (occupations) {
    await writeOccupations(occupations);
  }

  const occ = occupations ?? (await readOccupations());
  return json({
    ok: true,
    store,
    occupations: occ.occupations,
  });
}
