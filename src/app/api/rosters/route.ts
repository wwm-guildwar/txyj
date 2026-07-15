import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import {
  countAssigned,
  createEmptyRoster,
  enforceRosterCap,
  MAX_ROSTER_SIZE,
  mergeDayRosters,
  resizeRoster,
} from "@/lib/roster";
import { updateData } from "@/lib/store";
import type { DayRoster, WarDay } from "@/lib/types";
import { weekendFromSaturday } from "@/lib/week";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  const day = searchParams.get("day") as WarDay | null;

  if (!date || !day || !["saturday", "sunday"].includes(day)) {
    return NextResponse.json(
      { error: "date and day (saturday|sunday) are required" },
      { status: 400 },
    );
  }

  const { data, result, rolled } = await updateData(
    (data) => {
      let roster = data.rosters[date];
      if (!roster) {
        return {
          roster: createEmptyRoster(date, day),
          unsaved: true as const,
          dirty: false,
        };
      }

      const previousUpdatedAt = roster.updatedAt;
      const normalized = resizeRoster(enforceRosterCap(roster), {
        offenseSquadCount: roster.offenseSquadCount,
        defenseSquadCount: roster.defenseSquadCount,
      });
      // Never treat a page load / normalize as an edit — keep last admin touch.
      normalized.updatedAt = previousUpdatedAt;
      const dirty = JSON.stringify(normalized) !== JSON.stringify(roster);
      if (dirty) {
        data.rosters[date] = normalized;
        roster = normalized;
      }
      return { roster, unsaved: false as const, dirty };
    },
    { shouldWrite: (_d, r) => Boolean((r as { dirty: boolean }).dirty) },
  );

  return NextResponse.json({
    roster: result.roster,
    unsaved: result.unsaved,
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
    return NextResponse.json(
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
    return NextResponse.json(
      { error: `出战名单最多 ${MAX_ROSTER_SIZE} 人` },
      { status: 400 },
    );
  }

  const incoming = roster;
  const replace = Boolean(body.replace);

  try {
    const { result } = await updateData((data) => {
      const existing = data.rosters[incoming.date];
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

      for (const squad of merged.defense) {
        for (const slot of squad.slots) {
          slot.isUpperTower = false;
        }
      }

      if (countAssigned(merged) > MAX_ROSTER_SIZE) {
        throw Object.assign(
          new Error(`出战名单最多 ${MAX_ROSTER_SIZE} 人`),
          { status: 400 },
        );
      }

      data.rosters[merged.date] = merged;
      return { roster: merged, merged: Boolean(existing) && !replace };
    });

    return NextResponse.json({
      roster: result.roster,
      merged: result.merged,
    });
  } catch (e) {
    const status =
      e instanceof Error && "status" in e
        ? Number((e as { status: number }).status)
        : 500;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "保存失败" },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}
