import type { AppData, DayRoster, Registration } from "./types";
import { shiftIsoDate, warDayFromIso } from "./week";

/**
 * Propagate registration edits into battle roster slots.
 * When `weekSaturday` is set, only that weekend's rosters are updated.
 */
export function syncRostersWithRegistration(
  data: AppData,
  previous: Registration,
  next: Registration | null,
  weekSaturday?: string,
): void {
  const oldName = previous.name.trim();
  if (!oldName) return;

  for (const [date, roster] of Object.entries(data.rosters)) {
    if (weekSaturday) {
      const inferred = warDayFromIso(date) ?? roster.day;
      const saturday =
        inferred === "saturday" ? date : shiftIsoDate(date, -1);
      if (saturday !== weekSaturday) continue;
    }
    patchRosterSlots(roster, oldName, next);
  }
}

function patchRosterSlots(
  roster: DayRoster,
  oldName: string,
  next: Registration | null,
): void {
  let touched = false;
  for (const squad of [...roster.offense, ...roster.defense]) {
    for (const slot of squad.slots) {
      if (slot.name.trim() !== oldName) continue;
      touched = true;
      if (!next || !next.name.trim()) {
        slot.name = "";
        slot.occupation = "";
        slot.isUpperTower = false;
        continue;
      }
      slot.name = next.name.trim();
      // Keep slot 流派 in sync when the signup occupation changes
      if (next.occupation.trim()) {
        slot.occupation = next.occupation.trim();
      }
    }
  }
  if (touched) {
    roster.updatedAt = new Date().toISOString();
  }
}
