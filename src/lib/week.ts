import type { WarDay } from "./types";

const UK_TZ = "Europe/London";
const EU_TZ = "Europe/Paris";
const CN_TZ = "Asia/Shanghai";
/** First war day at 18:30 UK. Earlier days stay 19:30 UK. */
const WAR_TIME_CHANGE = "2026-10-25";

/** Parts of "now" in UK timezone. */
function ukParts(date: Date): {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: UK_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value]),
  );
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: weekdayMap[parts.weekday ?? "Mon"] ?? 1,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Add calendar days to a Y-M-D triple (UTC noon anchor). */
export function addDays(
  year: number,
  month: number,
  day: number,
  delta: number,
): string {
  const d = new Date(Date.UTC(year, month - 1, day + delta, 12, 0, 0));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function parseIsoDate(iso: string): {
  year: number;
  month: number;
  day: number;
} {
  const [year, month, day] = iso.split("-").map(Number);
  return { year, month, day };
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoDate(iso);
  return addDays(year, month, day, deltaDays);
}

export type Weekend = { saturday: string; sunday: string };

/**
 * Active guild-war weekend in UK time.
 * Rolls to next weekend at Sunday 22:00 UK (after that night's war).
 */
export function getWarWeekend(now = new Date()): Weekend {
  const { year, month, day, weekday, hour } = ukParts(now);
  let deltaToSat: number;
  if (weekday === 0) {
    // Sunday: stay on this weekend until 22:00, then next Saturday
    deltaToSat = hour >= 22 ? 6 : -1;
  } else if (weekday === 6) {
    deltaToSat = 0;
  } else {
    deltaToSat = 6 - weekday;
  }
  const saturday = addDays(year, month, day, deltaToSat);
  return weekendFromSaturday(saturday);
}

/** Saturday ISO key for the active signup / roster week. */
export function getActiveWeekKey(now = new Date()): string {
  return getWarWeekend(now).saturday;
}

/**
 * Default 出战名单 day in UK time.
 * Sat 22:00 → Sun 22:00: Sunday sheet; otherwise Saturday.
 * (Sun 22:00+ already rolls `getWarWeekend` to next week.)
 */
export function getDefaultRosterDay(now = new Date()): WarDay {
  const { weekday, hour } = ukParts(now);
  if (weekday === 6 && hour >= 22) return "sunday";
  if (weekday === 0 && hour < 22) return "sunday";
  return "saturday";
}

export function weekendFromSaturday(saturday: string): Weekend {
  return { saturday, sunday: shiftIsoDate(saturday, 1) };
}

/** Shift an entire weekend by N weeks (negative = past). */
export function shiftWeekend(weekend: Weekend, weekDelta: number): Weekend {
  return weekendFromSaturday(shiftIsoDate(weekend.saturday, weekDelta * 7));
}

export function formatUkDateLabel(isoDate: string, day: WarDay): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const label = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "UTC",
    month: "numeric",
    day: "numeric",
  }).format(date);
  const dayNameLabel = day === "saturday" ? "周六" : "周日";
  return `${dayNameLabel} ${label} · ${formatWarClock(isoDate)}`;
}

/** UK war time, EU one hour ahead, and the matching China time for that date. */
export function formatWarClock(isoDate: string): string {
  const clock = warClockParts(isoDate);
  return `${clock.uk} UK · ${clock.eu} EU · ${clock.cn} CN${clock.cnSuffix}`;
}

/** Header line. One clock when both days match; both clocks on the change weekend. */
export function formatWeekendWarClock(saturday: string, sunday: string): string {
  const sat = warClockLine(saturday);
  const sun = warClockLine(sunday);
  if (sat === sun) return `周六 / 周日 ${sat}`;
  return `周六 ${sat} / 周日 ${sun}`;
}

function warClockLine(isoDate: string): string {
  const clock = warClockParts(isoDate);
  return `${clock.uk} UK · ${clock.eu} EU`;
}

function warWallTime(isoDate: string): { hour: number; minute: number } {
  if (isoDate < WAR_TIME_CHANGE) return { hour: 19, minute: 30 };
  return { hour: 18, minute: 30 };
}

function warClockParts(isoDate: string): {
  uk: string;
  eu: string;
  cn: string;
  cnSuffix: string;
} {
  const [year, month, day] = isoDate.split("-").map(Number);
  const wall = warWallTime(isoDate);
  const instant = ukWallTimeToUtc(year, month, day, wall.hour, wall.minute);
  const uk = zoneParts(instant, UK_TZ);
  const eu = zoneParts(instant, EU_TZ);
  const cn = zoneParts(instant, CN_TZ);
  const ukDay = Date.UTC(year, month - 1, day);
  const cnDay = Date.UTC(cn.year, cn.month - 1, cn.day);
  const dayDelta = Math.round((cnDay - ukDay) / 86_400_000);
  const cnSuffix =
    dayDelta === 1 ? "（次日）" : dayDelta === -1 ? "（前日）" : "";
  return { uk: hm(uk), eu: hm(eu), cn: hm(cn), cnSuffix };
}

function hm(parts: { hour: number; minute: number }): string {
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function ukWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset = zoneOffsetMs(new Date(guess), UK_TZ);
  let utc = guess - offset;
  const corrected = zoneOffsetMs(new Date(utc), UK_TZ);
  if (corrected !== offset) utc = guess - corrected;
  return new Date(utc);
}

function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = zoneParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    0,
  );
  return asUtc - date.getTime();
}

function zoneParts(
  date: Date,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value]),
  );
  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  let hour = Number(parts.hour);
  if (hour === 24) {
    hour = 0;
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  return { year, month, day, hour, minute: Number(parts.minute) };
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "UTC",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function formatWeekendRange(weekend: Weekend): string {
  return `${formatShortDate(weekend.saturday)} — ${formatShortDate(weekend.sunday)}`;
}

export function dayName(day: WarDay): string {
  return day === "saturday" ? "周六" : "周日";
}

/** Format an ISO timestamp for display (UK time). */
export function formatUpdatedAt(iso: string | undefined | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function availabilityMatchesDay(
  availability: "saturday" | "sunday" | "both",
  day: WarDay,
): boolean {
  if (availability === "both") return true;
  return availability === day;
}

/** Infer WarDay from an ISO date (Sat/Sun only meaningful for guild war). */
export function warDayFromIso(isoDate: string): WarDay | null {
  const [y, m, d] = isoDate.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  if (weekday === 6) return "saturday";
  if (weekday === 0) return "sunday";
  return null;
}
