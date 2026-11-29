import { json } from "@/lib/api/http";
import { countAssigned } from "@/lib/roster";
import { readDataWithRollover, readRosters } from "@/lib/store";
import type { WarDay } from "@/lib/types";
import {
  dayName,
  formatShortDate,
  shiftIsoDate,
  warDayFromIso,
  weekendFromSaturday,
} from "@/lib/week";

export interface ArchiveEntry {
  date: string;
  day: WarDay;
  label: string;
  filled: number;
  updatedAt: string;
}

export interface ArchiveWeekend {
  saturday: string;
  sunday: string;
  rangeLabel: string;
  saturdayRoster: ArchiveEntry | null;
  sundayRoster: ArchiveEntry | null;
}

/** List all saved rosters, grouped by weekend, newest first. */
export async function GET() {
  await readDataWithRollover();
  const rosters = await readRosters();
  const bySaturday = new Map<string, ArchiveWeekend>();

  for (const [date, roster] of Object.entries(rosters)) {
    const inferred = warDayFromIso(date) ?? roster.day;
    const saturday =
      inferred === "saturday" ? date : shiftIsoDate(date, -1);
    const weekend = weekendFromSaturday(saturday);
    let group = bySaturday.get(saturday);
    if (!group) {
      group = {
        saturday: weekend.saturday,
        sunday: weekend.sunday,
        rangeLabel: `${formatShortDate(weekend.saturday)} — ${formatShortDate(weekend.sunday)}`,
        saturdayRoster: null,
        sundayRoster: null,
      };
      bySaturday.set(saturday, group);
    }
    const entry: ArchiveEntry = {
      date,
      day: inferred,
      label: `${dayName(inferred)} ${formatShortDate(date)}`,
      filled: countAssigned(roster),
      updatedAt: roster.updatedAt,
    };
    if (inferred === "saturday") group.saturdayRoster = entry;
    else group.sundayRoster = entry;
  }

  const weekends = [...bySaturday.values()].sort((a, b) =>
    b.saturday.localeCompare(a.saturday),
  );

  return json({ weekends });
}
