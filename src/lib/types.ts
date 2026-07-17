export type Availability = "saturday" | "sunday" | "both";
export type WarDay = "saturday" | "sunday";

export interface Registration {
  id: string;
  name: string;
  availability: Availability;
  occupation: string;
  /** Willing to be Saturday substitute (周六替补). */
  substituteSaturday: boolean;
  /** Willing to be Sunday substitute (周日替补). */
  substituteSunday: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface RosterSlot {
  name: string;
  occupation: string;
  isCaptain: boolean;
  /** Marked to push upper tower (上塔). Max 3 per squad (offense or defense). */
  isUpperTower: boolean;
  /** Per-seat edit time — used to merge concurrent edits to different seats. */
  updatedAt?: string;
}

export interface Squad {
  id: string;
  label: string;
  position: string;
  slots: RosterSlot[];
}

export interface DayRoster {
  date: string;
  day: WarDay;
  offenseSquadCount: 2 | 3;
  defenseSquadCount: 2 | 3;
  spotsPerOffenseSquad: number;
  spotsPerDefenseSquad: number;
  offense: Squad[];
  defense: Squad[];
  updatedAt: string;
}

/** Past week's signup sheet, keyed by that weekend's Saturday ISO date. */
export interface RegistrationWeekArchive {
  saturday: string;
  sunday: string;
  registrations: Registration[];
  archivedAt: string;
}

export interface AppData {
  /** Saturday ISO of the active (editable current) signup week. */
  weekKey: string;
  registrations: Registration[];
  registrationArchives: Record<string, RegistrationWeekArchive>;
  rosters: Record<string, DayRoster>;
}

export interface OccupationsConfig {
  occupations: string[];
}
