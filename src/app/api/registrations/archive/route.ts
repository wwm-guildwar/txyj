import { NextResponse } from "next/server";
import { readDataWithRollover } from "@/lib/store";
import {
  formatShortDate,
  formatWeekendRange,
  weekendFromSaturday,
} from "@/lib/week";

export interface RegistrationArchiveWeek {
  saturday: string;
  sunday: string;
  rangeLabel: string;
  count: number;
  isCurrent: boolean;
  archivedAt: string | null;
}

/** List current + archived signup weeks, newest first. */
export async function GET() {
  const { data } = await readDataWithRollover();
  const bySaturday = new Map<string, RegistrationArchiveWeek>();

  const current = weekendFromSaturday(data.weekKey);
  bySaturday.set(current.saturday, {
    saturday: current.saturday,
    sunday: current.sunday,
    rangeLabel: formatWeekendRange(current),
    count: data.registrations.length,
    isCurrent: true,
    archivedAt: null,
  });

  for (const [saturday, archive] of Object.entries(
    data.registrationArchives,
  )) {
    const weekend = weekendFromSaturday(saturday);
    bySaturday.set(saturday, {
      saturday: weekend.saturday,
      sunday: weekend.sunday,
      rangeLabel: `${formatShortDate(weekend.saturday)} — ${formatShortDate(weekend.sunday)}`,
      count: archive.registrations?.length ?? 0,
      isCurrent: saturday === data.weekKey,
      archivedAt: archive.archivedAt ?? null,
    });
  }

  const weeks = [...bySaturday.values()].sort((a, b) =>
    b.saturday.localeCompare(a.saturday),
  );

  return NextResponse.json({
    weekKey: data.weekKey,
    currentWeekend: current,
    weeks,
  });
}
