import type { DayRoster, Registration, RosterSlot, Squad, WarDay } from "./types";
import { canPlayOnDay } from "./registration";

/** Hard cap: battle roster may include at most 30 people assigned. */
export const MAX_ROSTER_SIZE = 30;

const TOWER_POSITIONS_2 = ["上塔", "下塔"];
const TOWER_POSITIONS_3 = ["上塔", "中塔", "下塔"];

/** Max people marked 上塔 within a single squad. */
export const MAX_UPPER_TOWER_PER_SQUAD = 3;

const MIN_SLOTS_PER_SQUAD = 1;
const MAX_SLOTS_PER_SQUAD = 15;

export function emptySlot(): RosterSlot {
  return {
    name: "",
    occupation: "",
    isCaptain: false,
    isUpperTower: false,
    updatedAt: new Date().toISOString(),
  };
}

/** Stamp a seat as freshly edited (for concurrent merge). */
export function touchSlot(slot: RosterSlot, at = new Date().toISOString()): RosterSlot {
  return { ...slot, updatedAt: at };
}

function makeSlots(count: number): RosterSlot[] {
  return Array.from({ length: count }, (_, i) => ({
    ...emptySlot(),
    isCaptain: i === 0,
  }));
}

function clampSpotCount(n: number): number {
  return Math.max(
    MIN_SLOTS_PER_SQUAD,
    Math.min(MAX_SLOTS_PER_SQUAD, Math.floor(n) || MIN_SLOTS_PER_SQUAD),
  );
}

function finalizeSlots(slots: RosterSlot[]): RosterSlot[] {
  let upperCount = 0;
  for (const s of slots) {
    s.isUpperTower = Boolean(s.isUpperTower);
    if (s.isUpperTower) {
      upperCount += 1;
      if (upperCount > MAX_UPPER_TOWER_PER_SQUAD) {
        s.isUpperTower = false;
      }
    }
  }
  if (slots.length > 0 && !slots.some((s) => s.isCaptain)) {
    slots[0].isCaptain = true;
  }
  return slots;
}

/**
 * Build squads. When `forceUniformSpots` is false, each existing squad keeps
 * its own slot count (so 进攻一 can be 7 and 进攻二 8).
 */
function buildSquads(
  side: "offense" | "defense",
  count: 2 | 3,
  defaultSpots: number,
  existing?: Squad[],
  forceUniformSpots = false,
): Squad[] {
  const positions = count === 2 ? TOWER_POSITIONS_2 : TOWER_POSITIONS_3;
  const prefix = side === "offense" ? "进攻" : "防守";
  const spots = clampSpotCount(defaultSpots);

  return positions.map((position, i) => {
    const prev = existing?.[i];
    const targetCount = forceUniformSpots
      ? spots
      : clampSpotCount(prev?.slots.length ?? spots);

    const slots = makeSlots(targetCount).map((slot, j) => {
      const old = prev?.slots[j];
      if (!old) return slot;
      return {
        ...slot,
        ...old,
        isUpperTower: Boolean(old.isUpperTower),
      };
    });

    return {
      id: `${side}-${i + 1}`,
      label: `${prefix}${["一", "二", "三"][i]}`,
      position,
      slots: finalizeSlots(slots),
    };
  });
}

export function buildOffenseSquads(
  count: 2 | 3,
  spots: number,
  existing?: Squad[],
  forceUniformSpots = false,
): Squad[] {
  return buildSquads("offense", count, spots, existing, forceUniformSpots);
}

export function buildDefenseSquads(
  count: 2 | 3,
  spots: number,
  existing?: Squad[],
  forceUniformSpots = false,
): Squad[] {
  return buildSquads("defense", count, spots, existing, forceUniformSpots);
}

/** Default spot hint from current squads (max length on that side). */
export function defaultSpotsFromSquads(squads: Squad[], fallback: number): number {
  if (squads.length === 0) return clampSpotCount(fallback);
  return clampSpotCount(
    Math.max(...squads.map((s) => s.slots.length), fallback),
  );
}

export function createEmptyRoster(
  date: string,
  day: WarDay,
  offenseSquadCount: 2 | 3 = 2,
  defenseSquadCount: 2 | 3 = 3,
  spotsPerOffenseSquad = 8,
  spotsPerDefenseSquad = 5,
): DayRoster {
  const offSpots = clampSpotCount(spotsPerOffenseSquad);
  const defSpots = clampSpotCount(spotsPerDefenseSquad);
  return {
    date,
    day,
    offenseSquadCount,
    defenseSquadCount,
    spotsPerOffenseSquad: offSpots,
    spotsPerDefenseSquad: defSpots,
    offense: buildOffenseSquads(offenseSquadCount, offSpots, undefined, true),
    defense: buildDefenseSquads(defenseSquadCount, defSpots, undefined, true),
    updatedAt: new Date().toISOString(),
  };
}

export function resizeRoster(
  roster: DayRoster,
  patch: Partial<
    Pick<
      DayRoster,
      | "offenseSquadCount"
      | "defenseSquadCount"
      | "spotsPerOffenseSquad"
      | "spotsPerDefenseSquad"
    >
  >,
): DayRoster {
  const offenseSquadCount = patch.offenseSquadCount ?? roster.offenseSquadCount;
  const defenseSquadCount = patch.defenseSquadCount ?? roster.defenseSquadCount;

  const forceOffenseSpots = patch.spotsPerOffenseSquad !== undefined;
  const forceDefenseSpots = patch.spotsPerDefenseSquad !== undefined;

  const spotsPerOffenseSquad = clampSpotCount(
    patch.spotsPerOffenseSquad ?? roster.spotsPerOffenseSquad,
  );
  const spotsPerDefenseSquad = clampSpotCount(
    patch.spotsPerDefenseSquad ?? roster.spotsPerDefenseSquad,
  );

  const offense = buildOffenseSquads(
    offenseSquadCount,
    spotsPerOffenseSquad,
    roster.offense,
    forceOffenseSpots,
  );
  const defense = buildDefenseSquads(
    defenseSquadCount,
    spotsPerDefenseSquad,
    roster.defense,
    forceDefenseSpots,
  );

  return {
    ...roster,
    offenseSquadCount,
    defenseSquadCount,
    // Keep config fields as defaults / max observed after structural edits
    spotsPerOffenseSquad: forceOffenseSpots
      ? spotsPerOffenseSquad
      : defaultSpotsFromSquads(offense, spotsPerOffenseSquad),
    spotsPerDefenseSquad: forceDefenseSpots
      ? spotsPerDefenseSquad
      : defaultSpotsFromSquads(defense, spotsPerDefenseSquad),
    offense,
    defense,
    // Preserve sheet timestamp — callers that mean a real edit (PUT / add-remove
    // seat) stamp updatedAt themselves. GET normalization must not refresh it.
    updatedAt: roster.updatedAt,
  };
}

/** Refresh labels/positions; preserve per-squad slot counts. */
export function enforceRosterCap(roster: DayRoster): DayRoster {
  return resizeRoster(roster, {
    offenseSquadCount: roster.offenseSquadCount,
    defenseSquadCount: roster.defenseSquadCount,
  });
}

export function addSquadSlot(
  roster: DayRoster,
  side: "offense" | "defense",
  squadIdx: number,
): DayRoster | null {
  const next = structuredClone(roster);
  const squad = next[side][squadIdx];
  if (!squad || squad.slots.length >= MAX_SLOTS_PER_SQUAD) return null;
  squad.slots.push(emptySlot());
  if (side === "offense") {
    next.spotsPerOffenseSquad = defaultSpotsFromSquads(
      next.offense,
      next.spotsPerOffenseSquad,
    );
  } else {
    next.spotsPerDefenseSquad = defaultSpotsFromSquads(
      next.defense,
      next.spotsPerDefenseSquad,
    );
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function removeSquadSlot(
  roster: DayRoster,
  side: "offense" | "defense",
  squadIdx: number,
  slotIdx: number,
): DayRoster | null {
  const next = structuredClone(roster);
  const squad = next[side][squadIdx];
  if (!squad || squad.slots.length <= MIN_SLOTS_PER_SQUAD) return null;
  if (slotIdx < 0 || slotIdx >= squad.slots.length) return null;
  squad.slots.splice(slotIdx, 1);
  finalizeSlots(squad.slots);
  if (side === "offense") {
    next.spotsPerOffenseSquad = defaultSpotsFromSquads(
      next.offense,
      next.spotsPerOffenseSquad,
    );
  } else {
    next.spotsPerDefenseSquad = defaultSpotsFromSquads(
      next.defense,
      next.spotsPerDefenseSquad,
    );
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function assignedNames(roster: DayRoster): Set<string> {
  const names = new Set<string>();
  for (const squad of [...roster.offense, ...roster.defense]) {
    for (const slot of squad.slots) {
      if (slot.name.trim()) names.add(slot.name.trim());
    }
  }
  return names;
}

export function countAssigned(roster: DayRoster): number {
  return assignedNames(roster).size;
}

export function countTotalSpots(roster: DayRoster): number {
  return (
    roster.offense.reduce((n, s) => n + s.slots.length, 0) +
    roster.defense.reduce((n, s) => n + s.slots.length, 0)
  );
}

function slotTime(slot: RosterSlot): string {
  return slot.updatedAt ?? "";
}

function pickNewerSlot(a: RosterSlot, b: RosterSlot): RosterSlot {
  const ta = slotTime(a);
  const tb = slotTime(b);
  if (tb > ta) return structuredClone(b);
  if (ta > tb) return structuredClone(a);
  // Same stamp (incl. legacy missing): keep stored/primary `a` so a stale
  // client cannot silently revert another user's seat.
  return structuredClone(a);
}

function mergeSquadSide(primary: Squad[], secondary: Squad[]): Squad[] {
  const len = Math.max(primary.length, secondary.length);
  const out: Squad[] = [];
  for (let i = 0; i < len; i++) {
    const p = primary[i];
    const s = secondary[i];
    if (p && !s) {
      out.push(structuredClone(p));
      continue;
    }
    if (!p && s) {
      out.push(structuredClone(s));
      continue;
    }
    if (!p || !s) continue;

    const slotLen = Math.max(p.slots.length, s.slots.length);
    const slots: RosterSlot[] = [];
    for (let j = 0; j < slotLen; j++) {
      const ps = p.slots[j];
      const ss = s.slots[j];
      if (ps && !ss) slots.push(structuredClone(ps));
      else if (!ps && ss) slots.push(structuredClone(ss));
      else if (ps && ss) slots.push(pickNewerSlot(ps, ss));
    }
    out.push({
      ...structuredClone(p),
      // Prefer secondary label/position only if same id count — keep primary meta
      slots: finalizeSlots(slots),
    });
  }
  return out;
}

/**
 * Merge two versions of the same day's roster so concurrent edits to
 * different seats both survive. Structure (squad/slot counts) follows the
 * sheet with the newer DayRoster.updatedAt; each seat follows newer slot.updatedAt.
 */
export function mergeDayRosters(
  stored: DayRoster,
  incoming: DayRoster,
): DayRoster {
  const storedNewer =
    (stored.updatedAt || "") >= (incoming.updatedAt || "");
  const primary = storedNewer ? stored : incoming;
  const secondary = storedNewer ? incoming : stored;

  const offense = mergeSquadSide(primary.offense, secondary.offense);
  const defense = mergeSquadSide(primary.defense, secondary.defense);

  // Defense never uses 上塔
  for (const squad of defense) {
    for (const slot of squad.slots) {
      slot.isUpperTower = false;
    }
  }

  const offenseSquadCount = Math.min(
    3,
    Math.max(2, offense.length),
  ) as 2 | 3;
  const defenseSquadCount = Math.min(
    3,
    Math.max(2, defense.length),
  ) as 2 | 3;

  const merged: DayRoster = {
    date: incoming.date || stored.date,
    day: incoming.day || stored.day,
    offenseSquadCount,
    defenseSquadCount,
    spotsPerOffenseSquad: defaultSpotsFromSquads(
      offense,
      primary.spotsPerOffenseSquad,
    ),
    spotsPerDefenseSquad: defaultSpotsFromSquads(
      defense,
      primary.spotsPerDefenseSquad,
    ),
    offense,
    defense,
    updatedAt:
      (stored.updatedAt || "") >= (incoming.updatedAt || "")
        ? stored.updatedAt
        : incoming.updatedAt,
  };

  return enforceRosterCap(merged);
}

export type RosterOverlapFilterResult = {
  roster: DayRoster;
  kept: number;
  cleared: number;
};

/**
 * After copying a roster onto another week/day, keep only people who fully
 * overlap the target week's signup for that day (same name + eligible that day).
 * Occupation is refreshed from the target signup; non-matching seats are cleared.
 */
export function filterRosterToWeekSignups(
  roster: DayRoster,
  registrations: Registration[],
): RosterOverlapFilterResult {
  const byName = new Map<string, Registration>();
  for (const r of registrations) {
    const name = r.name.trim();
    if (!name) continue;
    if (!canPlayOnDay(r, roster.day)) continue;
    // First signup wins if duplicate names
    if (!byName.has(name)) byName.set(name, r);
  }

  const next = structuredClone(roster);
  let kept = 0;
  let cleared = 0;

  const scrubSide = (squads: Squad[], allowUpperTower: boolean) => {
    for (const squad of squads) {
      for (const slot of squad.slots) {
        const name = slot.name.trim();
        if (!name) {
          slot.isUpperTower = false;
          continue;
        }
        const reg = byName.get(name);
        if (!reg) {
          clearAssignedSlot(slot);
          cleared += 1;
          continue;
        }
        // Same person must still match occupation when both sides have one set
        const slotOcc = slot.occupation.trim();
        const regOcc = reg.occupation.trim();
        if (slotOcc && regOcc && slotOcc !== regOcc) {
          clearAssignedSlot(slot);
          cleared += 1;
          continue;
        }
        slot.name = reg.name.trim();
        slot.occupation = regOcc || slotOcc;
        if (!allowUpperTower) slot.isUpperTower = false;
        kept += 1;
      }
      // Cap 上塔 after clears
      if (allowUpperTower) {
        let upper = 0;
        for (const s of squad.slots) {
          if (!s.isUpperTower) continue;
          upper += 1;
          if (upper > MAX_UPPER_TOWER_PER_SQUAD) s.isUpperTower = false;
        }
      }
    }
  };

  scrubSide(next.offense, true);
  scrubSide(next.defense, false);
  next.updatedAt = new Date().toISOString();

  return { roster: enforceRosterCap(next), kept, cleared };
}

function clearAssignedSlot(slot: RosterSlot): void {
  slot.name = "";
  slot.occupation = "";
  slot.isUpperTower = false;
  slot.updatedAt = new Date().toISOString();
}
