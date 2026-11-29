import { requireAdmin } from "@/lib/admin-guard";
import { json } from "@/lib/api/http";
import { isAdminSession } from "@/lib/auth";
import {
  countAssigned,
  createEmptyRoster,
  enforceRosterCap,
  MAX_ROSTER_SIZE,
  mergeDayRosters,
  resizeRoster,
} from "@/lib/roster";
import { readDataWithRollover, readRoster, updateRoster } from "@/lib/store";
import type { DayRoster, WarDay } from "@/lib/types";
import { weekendFromSaturday } from "@/lib/week";

function normalizeStored(roster: DayRoster): DayRoster {
  const normalized = resizeRoster(enforceRosterCap(roster), {
    offenseSquadCount: roster.offenseSquadCount,
    defenseSquadCount: roster.defenseSquadCount,
  });
  // Never treat a page load / normalize as an edit — keep last admin touch.
  normalized.updatedAt = roster.updatedAt;
  return normalized;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  const day = searchParams.get("day") as WarDay | null;

  if (!date || !day || !["saturday", "sunday"].includes(day)) {
    return json(
      { error: "date and day (saturday|sunday) are required" },
      { status: 400 },
    );
  }

  const { data, rolled } = await readDataWithRollover();
  const stored = await readRoster(date);

  let roster: DayRoster;
  let unsaved = false;
  if (!stored) {
    roster = createEmptyRoster(date, day);
    unsaved = true;
  } else {
    roster = normalizeStored(stored);
    const dirty = JSON.stringify(roster) !== JSON.stringify(stored);
    // Only admins may write rosters; others just see the normalized copy.
    if (dirty && (await isAdminSession())) {
      ({ roster } = await updateRoster(date, (existing) => ({
        roster: existing ? normalizeStored(existing) : roster,
      })));
    }
  }

  return json({
    roster,
    unsaved,
    rolled,
    weekKey: data.weekKey,
    currentWeekend: weekendFromSaturday(data.weekKey),
  });
}

export async function PUT(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as {
    roster?: DayRoster;
    resize?: Partial<
      Pick<
        DayRoster,
        | "offenseSquadCount"
        | "defenseSquadCount"
        | "spotsPerOffenseSquad"
        | "spotsPerDefenseSquad"
      >
    >;
    /** When true, replace the stored sheet entirely (reset / intentional overwrite). */
    replace?: boolean;
  };

  if (!body.roster?.date || !body.roster?.day) {
    return json(
      { error: "roster with date and day is required" },
      { status: 400 },
    );
  }

  let roster = body.roster;
  if (body.resize) {
    roster = resizeRoster(roster, body.resize);
  }
  roster = enforceRosterCap(roster);

  if (countAssigned(roster) > MAX_ROSTER_SIZE) {
    return json(
      { error: `出战名单最多 ${MAX_ROSTER_SIZE} 人` },
      { status: 400 },
    );
  }

  const incoming = roster;
  const replace = Boolean(body.replace);

  try {
    const result = await updateRoster(incoming.date, (existing) => {
      let merged: DayRoster;
      if (!existing || replace) {
        merged = {
          ...incoming,
          updatedAt: new Date().toISOString(),
        };
      } else {
        merged = mergeDayRosters(existing, incoming);
        merged.updatedAt = new Date().toISOString();
      }

      if (countAssigned(merged) > MAX_ROSTER_SIZE) {
        throw Object.assign(
          new Error(`出战名单最多 ${MAX_ROSTER_SIZE} 人`),
          { status: 400 },
        );
      }

      return { roster: merged, merged: Boolean(existing) && !replace };
    });

    return json({
      roster: result.roster,
      merged: result.merged,
    });
  } catch (e) {
    const status =
      e instanceof Error && "status" in e
        ? Number((e as { status: number }).status)
        : 500;
    return json(
      { error: e instanceof Error ? e.message : "保存失败" },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}
