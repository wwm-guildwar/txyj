import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import {
  countAssigned,
  enforceRosterCap,
  filterRosterToWeekSignups,
  MAX_ROSTER_SIZE,
} from "@/lib/roster";
import { getRegistrationsForWeek, updateData } from "@/lib/store";
import type { DayRoster, WarDay } from "@/lib/types";
import {
  dayName,
  formatShortDate,
  shiftIsoDate,
  warDayFromIso,
} from "@/lib/week";

/** Copy one day's roster onto another date, replacing any existing sheet. */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json()) as {
    fromDate?: string;
    toDate?: string;
    toDay?: WarDay;
  };

  const fromDate = body.fromDate?.trim();
  const toDate = body.toDate?.trim();
  if (!fromDate || !toDate) {
    return NextResponse.json(
      { error: "fromDate and toDate are required" },
      { status: 400 },
    );
  }
  if (fromDate === toDate) {
    return NextResponse.json(
      { error: "source and target must be different days" },
      { status: 400 },
    );
  }

  try {
    const { result } = await updateData((data) => {
      const source = data.rosters[fromDate];
      if (!source) {
        throw Object.assign(new Error(`找不到源名单 ${fromDate}`), {
          status: 404,
        });
      }

      const toDay =
        body.toDay ??
        warDayFromIso(toDate) ??
        (source.day === "saturday" ? "sunday" : "saturday");

      if (!["saturday", "sunday"].includes(toDay)) {
        throw Object.assign(new Error("invalid toDay"), { status: 400 });
      }

      const targetSaturday =
        toDay === "saturday" ? toDate : shiftIsoDate(toDate, -1);
      const weekSheet = getRegistrationsForWeek(data, targetSaturday);

      const hadTarget = Boolean(data.rosters[toDate]);
      const cloned: DayRoster = structuredClone(source);
      cloned.date = toDate;
      cloned.day = toDay;
      cloned.updatedAt = new Date().toISOString();

      const { roster: filtered, kept, cleared } = filterRosterToWeekSignups(
        cloned,
        weekSheet.registrations,
      );
      const normalized = enforceRosterCap(filtered);

      if (countAssigned(normalized) > MAX_ROSTER_SIZE) {
        throw Object.assign(
          new Error(`出战名单最多 ${MAX_ROSTER_SIZE} 人`),
          { status: 400 },
        );
      }

      data.rosters[toDate] = normalized;
      return {
        roster: normalized,
        replaced: hadTarget,
        kept,
        cleared,
        message: hadTarget
          ? `已用 ${dayName(source.day)} ${formatShortDate(fromDate)} 覆盖 ${dayName(toDay)} ${formatShortDate(toDate)}（保留 ${kept} 人，清空 ${cleared} 席）`
          : `已复制到 ${dayName(toDay)} ${formatShortDate(toDate)}（保留 ${kept} 人，清空 ${cleared} 席）`,
      };
    });

    return NextResponse.json(result);
  } catch (e) {
    const status =
      e instanceof Error && "status" in e
        ? Number((e as { status: number }).status)
        : 500;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "复制失败" },
      { status: status >= 400 && status < 600 ? status : 500 },
    );
  }
}
