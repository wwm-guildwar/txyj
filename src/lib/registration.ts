import type { Availability, Registration, WarDay } from "./types";
import { availabilityMatchesDay } from "./week";

type RawRegistration = Partial<Registration> & { isSubstitute?: boolean };

/** Normalize legacy `isSubstitute`; keep per-day 替补 flags independent of availability. */
export function normalizeRegistration(raw: RawRegistration): Registration {
  const availability = (raw.availability ?? "both") as Availability;
  let substituteSaturday = Boolean(raw.substituteSaturday);
  let substituteSunday = Boolean(raw.substituteSunday);

  if (
    raw.substituteSaturday === undefined &&
    raw.substituteSunday === undefined &&
    raw.isSubstitute !== undefined
  ) {
    const old = Boolean(raw.isSubstitute);
    // Legacy single flag → mark 替补 on days that match availability
    substituteSaturday =
      old && (availability === "saturday" || availability === "both");
    substituteSunday =
      old && (availability === "sunday" || availability === "both");
  }

  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? ""),
    availability,
    occupation: String(raw.occupation ?? ""),
    substituteSaturday,
    substituteSunday,
    notes: String(raw.notes ?? ""),
    createdAt: String(raw.createdAt ?? ""),
    updatedAt: String(raw.updatedAt ?? ""),
  };
}

/** Can be placed on that day's 出战名单 (main signup or 替补). */
export function canPlayOnDay(row: Registration, day: WarDay): boolean {
  if (!row.name.trim()) return false;
  return (
    availabilityMatchesDay(row.availability, day) || isSubstituteForDay(row, day)
  );
}

export function daySignupStats(rows: Registration[], day: WarDay) {
  const eligible = rows.filter((r) => canPlayOnDay(r, day));
  const substitutes = eligible.filter((r) => isSubstituteForDay(r, day));

  const tally = new Map<string, number>();
  for (const r of eligible) {
    const key = r.occupation.trim() || "未选流派";
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const byOccupation = [...tally.entries()]
    .map(([occupation, count]) => ({ occupation, count }))
    .sort((a, b) => b.count - a.count || a.occupation.localeCompare(b.occupation, "zh"));

  return {
    total: eligible.length,
    substitutes: substitutes.length,
    byOccupation,
  };
}

export function isSubstituteForDay(
  row: Registration,
  day: WarDay,
): boolean {
  return day === "saturday" ? row.substituteSaturday : row.substituteSunday;
}

/** 替补 may be marked for either day, even if main availability is the other day. */
export function canSubstituteOn(
  _availability: Availability,
  _day: WarDay,
): boolean {
  return true;
}
