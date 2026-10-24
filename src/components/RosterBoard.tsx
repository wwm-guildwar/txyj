"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  addSquadSlot,
  assignedNames,
  countAssigned,
  countTotalSpots,
  createEmptyRoster,
  MAX_ROSTER_SIZE,
  MAX_UPPER_TOWER_PER_SQUAD,
  removeSquadSlot,
  resizeRoster,
  touchSlot,
} from "@/lib/roster";
import type { DayRoster, Registration, RosterSlot, WarDay } from "@/lib/types";
import { canPlayOnDay, isSubstituteForDay } from "@/lib/registration";
import {
  dayName,
  formatShortDate,
  formatUkDateLabel,
  formatUpdatedAt,
  formatWeekendRange,
  getDefaultRosterDay,
  getWarWeekend,
  shiftIsoDate,
  shiftWeekend,
  weekendFromSaturday,
  type Weekend,
} from "@/lib/week";
import RosterArchive from "@/components/RosterArchive";
import RosterExportCard from "@/components/RosterExportCard";
import { withBasePath } from "@/lib/paths";

interface Props {
  registrations: Registration[];
  occupations: string[];
  /** Bump when signup data was persisted so roster reloads synced slots. */
  refreshKey?: number;
  readOnly?: boolean;
  /** When true (出战名单 tab visible), apply time-based default week/day. */
  active?: boolean;
}

const SQUAD_COLORS = ["squad-a", "squad-b", "squad-c"];

function isTouchDevice(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}

/** Returns false when sharing is unavailable, blocked, or fails. */
async function shareImageFile(blob: Blob, name: string): Promise<boolean> {
  if (typeof File === "undefined" || !navigator.canShare) return false;
  const file = new File([blob], name, { type: "image/png" });
  if (!navigator.canShare({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file] });
    return true;
  } catch (e) {
    // Treat a user-cancelled share as handled; anything else falls back.
    return e instanceof DOMException && e.name === "AbortError";
  }
}

/** Inline so the capture-only card stays off-screen even before CSS loads. */
const EXPORT_STAGE_STYLE: CSSProperties = {
  position: "fixed",
  top: 0,
  left: "-20000px",
  width: "1080px",
  zIndex: -1,
  pointerEvents: "none",
};
const SPOT_OPTIONS = Array.from({ length: 15 }, (_, i) => i + 1);

export default function RosterBoard({
  registrations,
  occupations,
  refreshKey = 0,
  readOnly = false,
  active = false,
}: Props) {
  const [currentWeekend, setCurrentWeekend] = useState(() => getWarWeekend());
  const [weekend, setWeekend] = useState<Weekend>(() => getWarWeekend());
  const [day, setDay] = useState<WarDay>(() => getDefaultRosterDay());
  const date = day === "saturday" ? weekend.saturday : weekend.sunday;
  const [roster, setRoster] = useState<DayRoster | null>(null);
  const [rosterSaved, setRosterSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [archiveKey, setArchiveKey] = useState(0);
  const [dupOpen, setDupOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(
    null,
  );
  const exportCardRef = useRef<HTMLDivElement>(null);
  const [dupSaturday, setDupSaturday] = useState(weekend.saturday);
  const [dupDay, setDupDay] = useState<WarDay>("sunday");
  const [weekOptions, setWeekOptions] = useState<Weekend[]>([]);

  const isCurrentWeek = weekend.saturday === currentWeekend.saturday;

  /** Signup sheet for the weekend currently shown on the roster (not always「本周」). */
  const [weekRegistrations, setWeekRegistrations] =
    useState<Registration[]>(registrations);

  // On opening 出战名单: this week + Sat, or Sun during Sat 22:00–Sun 22:00 UK
  useEffect(() => {
    if (!active) return;
    const next = getWarWeekend();
    setCurrentWeekend(next);
    setWeekend(next);
    setDay(getDefaultRosterDay());
  }, [active]);

  // Keep "本周" aligned with UK Sunday 22:00 rollover
  useEffect(() => {
    const tick = () => {
      const next = getWarWeekend();
      setCurrentWeekend((prev) => {
        if (prev.saturday === next.saturday) return prev;
        setWeekend((w) => (w.saturday === prev.saturday ? next : w));
        setArchiveKey((k) => k + 1);
        return next;
      });
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [refreshKey]);

  // Load the signup list that belongs to this roster weekend
  useEffect(() => {
    if (isCurrentWeek) {
      setWeekRegistrations(registrations);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          withBasePath(
            `/api/registrations?week=${encodeURIComponent(weekend.saturday)}`,
          ),
        );
        const data = await res.json();
        if (!cancelled) {
          setWeekRegistrations(data.registrations ?? []);
        }
      } catch {
        if (!cancelled) setWeekRegistrations([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [weekend.saturday, isCurrentWeek, registrations, refreshKey]);

  const dupTargetDate =
    dupDay === "saturday" ? dupSaturday : shiftIsoDate(dupSaturday, 1);
  const dupTargetSameAsSource = dupTargetDate === date;

  const eligible = useMemo(() => {
    return weekRegistrations.filter(
      (r) => r.name.trim() && canPlayOnDay(r, day),
    );
  }, [weekRegistrations, day]);

  const loadWeekOptions = useCallback(async () => {
    const map = new Map<string, Weekend>();
    for (let i = -8; i <= 8; i++) {
      const w = shiftWeekend(currentWeekend, i);
      map.set(w.saturday, w);
    }
    map.set(weekend.saturday, weekend);
    try {
      const res = await fetch(withBasePath("/api/rosters/archive"));
      const data = await res.json();
      for (const w of data.weekends ?? []) {
        map.set(w.saturday, {
          saturday: w.saturday,
          sunday: w.sunday,
        });
      }
    } catch {
      /* ignore */
    }
    setWeekOptions(
      [...map.values()].sort((a, b) => b.saturday.localeCompare(a.saturday)),
    );
  }, [currentWeekend, weekend]);

  useEffect(() => {
    if (dupOpen) {
      setDupSaturday(weekend.saturday);
      setDupDay(day === "saturday" ? "sunday" : "saturday");
      void loadWeekOptions();
    }
  }, [dupOpen, weekend.saturday, day, loadWeekOptions]);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
          withBasePath(
            `/api/rosters?date=${encodeURIComponent(date)}&day=${day}`,
          ),
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const loaded = data.roster as DayRoster;
      setRoster(loaded);
      setRosterSaved(!data.unsaved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法加载出战名单");
    } finally {
      setLoading(false);
    }
  }, [date, day]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function persist(
    next: DayRoster,
    resize?: Parameters<typeof resizeRoster>[1],
    replace = false,
  ) {
    if (readOnly) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/rosters"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roster: next, resize, replace }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setRoster(data.roster);
      setRosterSaved(true);
      setArchiveKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  function applyResize(
    patch: Partial<
      Pick<
        DayRoster,
        | "offenseSquadCount"
        | "defenseSquadCount"
        | "spotsPerOffenseSquad"
        | "spotsPerDefenseSquad"
      >
    >,
  ) {
    if (!roster || readOnly) return;
    const local = resizeRoster(roster, patch);
    setRoster(local);
    // replace: true — structural edits must not merge with stored sheet
    // (merge keeps max(slot lengths) and undoes shrinking 默认人数 / 队伍数).
    void persist(local, undefined, true);
  }

  function updateSlot(
    side: "offense" | "defense",
    squadIdx: number,
    slotIdx: number,
    patch: Partial<RosterSlot>,
  ) {
    if (!roster || readOnly) return;
    const next: DayRoster = structuredClone(roster);
    const squad = next[side][squadIdx];
    const prev = squad.slots[slotIdx];
    const now = new Date().toISOString();
    const nextSlot = touchSlot(
      {
        ...prev,
        isUpperTower: Boolean(prev.isUpperTower),
        ...patch,
      },
      now,
    );

    // Cap unique assigned people at 30
    if (nextSlot.name.trim() && nextSlot.name.trim() !== prev.name.trim()) {
      const names = assignedNames(roster);
      names.delete(prev.name.trim());
      if (!names.has(nextSlot.name.trim()) && names.size >= MAX_ROSTER_SIZE) {
        setError(`出战名单最多 ${MAX_ROSTER_SIZE} 人`);
        return;
      }
    }

    // At most 3 people marked 上人墙 per squad (offense or defense)
    if (nextSlot.isUpperTower && !prev.isUpperTower) {
      const upperCount = squad.slots.filter(
        (s, i) => i !== slotIdx && s.isUpperTower,
      ).length;
      if (upperCount >= MAX_UPPER_TOWER_PER_SQUAD) {
        setError(`每队最多 ${MAX_UPPER_TOWER_PER_SQUAD} 人上人墙`);
        return;
      }
    }

    squad.slots[slotIdx] = nextSlot;
    next.updatedAt = now;
    setError(null);
    setRoster(next);
    void persist(next);
  }

  function clearSlot(
    side: "offense" | "defense",
    squadIdx: number,
    slotIdx: number,
  ) {
    // Keep 流派 so the filter stays for the next pick
    updateSlot(side, squadIdx, slotIdx, {
      name: "",
      isCaptain: roster?.[side][squadIdx].slots[slotIdx].isCaptain ?? false,
      isUpperTower: false,
    });
  }

  function changeOccupation(
    side: "offense" | "defense",
    squadIdx: number,
    slotIdx: number,
    occupation: string,
  ) {
    if (!roster) return;
    const slot = roster[side][squadIdx].slots[slotIdx];
    const person = eligible.find((r) => r.name === slot.name);
    const mismatch =
      Boolean(slot.name) &&
      Boolean(occupation) &&
      Boolean(person?.occupation.trim()) &&
      person!.occupation.trim() !== occupation;
    updateSlot(side, squadIdx, slotIdx, {
      occupation,
      ...(mismatch ? { name: "", isUpperTower: false } : {}),
    });
  }

  function handleAddSlot(side: "offense" | "defense", squadIdx: number) {
    if (!roster || readOnly) return;
    const next = addSquadSlot(roster, side, squadIdx);
    if (!next) {
      setError("每队最多 15 个席位");
      return;
    }
    setError(null);
    setRoster(next);
    void persist(next, undefined, true);
  }

  function handleRemoveSlot(
    side: "offense" | "defense",
    squadIdx: number,
    slotIdx: number,
  ) {
    if (!roster || readOnly) return;
    const slot = roster[side][squadIdx]?.slots[slotIdx];
    if (slot?.name.trim()) {
      if (!confirm(`删除席位「${slot.name}」？该位置会从名单中移除。`)) return;
    } else if (roster[side][squadIdx].slots.length <= 1) {
      setError("每队至少保留 1 个席位");
      return;
    }
    const next = removeSquadSlot(roster, side, squadIdx, slotIdx);
    if (!next) {
      setError("每队至少保留 1 个席位");
      return;
    }
    setError(null);
    setRoster(next);
    void persist(next, undefined, true);
    setArchiveKey((k) => k + 1);
  }

  async function duplicateTo(toDate: string, toDay: WarDay) {
    if (!roster || readOnly) return;
    const fromLabel = `${dayName(day)} ${formatShortDate(date)}`;
    const toLabel = `${dayName(toDay)} ${formatShortDate(toDate)}`;
    const ok = confirm(
      `确定将「${fromLabel}」的出战名单复制到「${toLabel}」？\n\n只会保留目标周约战报名里「同名且当天可到 / 替补」的人；名字对不上或流派不一致的席位会清空。\n目标日现有名单会被覆盖，此操作不可撤销。`,
    );
    if (!ok) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saveRes = await fetch(withBasePath("/api/rosters"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roster }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) throw new Error(saveData.error);

      const res = await fetch(withBasePath("/api/rosters/duplicate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromDate: date,
          toDate,
          toDay,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setWeekend(
        weekendFromSaturday(
          toDay === "saturday" ? toDate : shiftIsoDate(toDate, -1),
        ),
      );
      setDay(toDay);
      setRoster(data.roster);
      setRosterSaved(true);
      setArchiveKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "复制失败");
    } finally {
      setSaving(false);
    }
  }

  function resetToDefault() {
    if (readOnly) return;
    const label = `${dayName(day)} ${formatShortDate(date)}`;
    setError(null);
    setNotice(null);
    setDupOpen(false);
    setResetConfirmOpen(false);
    const blank = createEmptyRoster(date, day);
    setRoster(blank);
    void persist(blank, undefined, true).then(() => {
      setNotice(`已重置「${label}」为默认空表`);
      setArchiveKey((k) => k + 1);
    });
  }

  function optionsForSlot(
    occupationFilter: string,
    currentName: string,
  ): Registration[] {
    const taken = roster ? assignedNames(roster) : new Set<string>();
    const occFilter = occupationFilter.trim();
    return eligible.filter((r) => {
      if (r.name === currentName) return true;
      if (taken.has(r.name)) return false;
      if (occFilter && r.occupation.trim() !== occFilter) return false;
      return true;
    });
  }

  const filled = roster ? countAssigned(roster) : 0;
  const total = roster ? countTotalSpots(roster) : 0;
  const atCap = filled >= MAX_ROSTER_SIZE;
  const rosterDateLabel = formatUkDateLabel(date, day);
  const updatedLabel =
    roster && rosterSaved ? formatUpdatedAt(roster.updatedAt) : null;

  async function downloadRosterImage() {
    const node = exportCardRef.current;
    if (!node || !roster || exporting) return;

    setExporting(true);
    setExportError(null);
    try {
      await document.fonts.ready;
      const { toBlob } = await import("html-to-image");
      const blob = await toBlob(node, {
        backgroundColor: "#f8f5ee",
        cacheBust: true,
        pixelRatio: 2,
      });
      if (!blob) throw new Error("浏览器未能生成图片");

      const name = `出战名单-${date}-${dayName(day)}.png`;

      // Phones: iOS Safari cannot save data URLs, so use the share sheet and
      // fall back to an on-screen image the user can long-press to save.
      if (isTouchDevice()) {
        if (await shareImageFile(blob, name)) return;
        setPreview({ url: URL.createObjectURL(blob), name });
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = name;
      link.href = url;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setExportError(
        e instanceof Error ? `图片生成失败：${e.message}` : "图片生成失败，请重试。",
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="panel">
      <header className="panel-header roster-header">
        <div>
          <h2 className="panel-title">出战名单</h2>
          <p className="panel-sub">{rosterDateLabel}</p>
          {updatedLabel && (
            <p className="panel-sub roster-updated muted">
              最后更新 {updatedLabel}（UK）
            </p>
          )}
        </div>
        <div className="roster-header-actions">
          <button
            type="button"
            className="btn btn-export"
            disabled={!roster || loading || exporting}
            onClick={() => void downloadRosterImage()}
          >
            {exporting ? "正在生成…" : "下载名单图片"}
          </button>
          <div
            className={`counter-badge${atCap ? " at-cap" : ""}`}
            aria-live="polite"
          >
            <span className="counter-num">{filled}</span>
            <span className="counter-label">/ {total} 人</span>
          </div>
        </div>
      </header>

      <div className="toolbar">
        <div className="week-nav">
          <button
            type="button"
            className="btn btn-week"
            onClick={() => setWeekend((w) => shiftWeekend(w, -1))}
          >
            ← 上周
          </button>
          <div className="week-nav-label">
            <strong>{formatWeekendRange(weekend)}</strong>
            <span className="muted">
              {isCurrentWeek ? "本周对战" : "存档周"}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-week"
            onClick={() => setWeekend((w) => shiftWeekend(w, 1))}
          >
            下周 →
          </button>
          {!isCurrentWeek && (
            <button
              type="button"
              className="btn btn-week"
              onClick={() => {
                setWeekend(currentWeekend);
                setDay(getDefaultRosterDay());
              }}
            >
              回到本周
            </button>
          )}
        </div>

        <div className="day-toggle" role="group" aria-label="选择日期">
          <button
            type="button"
            className={day === "saturday" ? "active" : undefined}
            onClick={() => setDay("saturday")}
          >
            周六 {weekend.saturday.slice(5)}
          </button>
          <button
            type="button"
            className={day === "sunday" ? "active" : undefined}
            onClick={() => setDay("sunday")}
          >
            周日 {weekend.sunday.slice(5)}
          </button>
        </div>

        {roster && !readOnly && (
          <div className="duplicate-row">
            {!dupOpen && !resetConfirmOpen ? (
              <>
                <button
                  type="button"
                  className="btn btn-duplicate"
                  disabled={saving}
                  onClick={() => setDupOpen(true)}
                >
                  复制名单到…
                </button>
                <button
                  type="button"
                  className="btn btn-reset"
                  disabled={saving}
                  title="清空人员并恢复默认队形（进攻 3×5、防守 3×5）"
                  onClick={() => {
                    setDupOpen(false);
                    setResetConfirmOpen(true);
                  }}
                >
                  重置为默认
                </button>
              </>
            ) : resetConfirmOpen ? (
              <div className="reset-confirm">
                <p className="reset-confirm-msg">
                  确定吗？将清空「{dayName(day)} {formatShortDate(date)}」所有已排人员，
                  并恢复默认空表（进攻 3×5、防守 3×5）。此操作不可撤销。
                </p>
                <div className="reset-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-reset"
                    disabled={saving}
                    onClick={() => resetToDefault()}
                  >
                    确定重置
                  </button>
                  <button
                    type="button"
                    className="btn btn-week"
                    disabled={saving}
                    onClick={() => setResetConfirmOpen(false)}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="duplicate-picker">
                <label>
                  目标周末
                  <select
                    value={dupSaturday}
                    onChange={(e) => setDupSaturday(e.target.value)}
                  >
                    {weekOptions.map((w) => (
                      <option key={w.saturday} value={w.saturday}>
                        {formatWeekendRange(w)}
                        {w.saturday === currentWeekend.saturday
                          ? "（本周）"
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  目标日
                  <select
                    value={dupDay}
                    onChange={(e) => setDupDay(e.target.value as WarDay)}
                  >
                    <option value="saturday">
                      周六 {formatShortDate(dupSaturday)}
                    </option>
                    <option value="sunday">
                      周日 {formatShortDate(shiftIsoDate(dupSaturday, 1))}
                    </option>
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn-duplicate"
                  disabled={saving || dupTargetSameAsSource}
                  title={
                    dupTargetSameAsSource
                      ? "不能复制到同一天"
                      : `复制到 ${dayName(dupDay)} ${formatShortDate(dupTargetDate)}`
                  }
                  onClick={() => {
                    void duplicateTo(dupTargetDate, dupDay).then(() =>
                      setDupOpen(false),
                    );
                  }}
                >
                  确认复制
                </button>
                <button
                  type="button"
                  className="btn btn-week"
                  onClick={() => setDupOpen(false)}
                >
                  取消
                </button>
                <span className="muted">
                  {dupTargetSameAsSource
                    ? "请选择与当前不同的日期"
                    : `将覆盖 ${dayName(dupDay)} ${formatShortDate(dupTargetDate)} 的整份名单`}
                </span>
              </div>
            )}
          </div>
        )}

        {roster && (
          <div className={`config-row${readOnly ? " read-only" : ""}`}>
            <label>
              进攻队伍
              <select
                value={roster.offenseSquadCount}
                disabled={readOnly}
                onChange={(e) =>
                  applyResize({
                    offenseSquadCount: Number(e.target.value) as 2 | 3,
                  })
                }
              >
                <option value={2}>2（上塔 / 下塔）</option>
                <option value={3}>3（上 / 中 / 下）</option>
              </select>
            </label>
            <label>
              进攻默认人数
              <select
                title="套用到所有进攻队（会统一各队席位数）"
                value={roster.spotsPerOffenseSquad}
                disabled={readOnly}
                onChange={(e) =>
                  applyResize({
                    spotsPerOffenseSquad: Number(e.target.value),
                  })
                }
              >
                {SPOT_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              防守队伍
              <select
                value={roster.defenseSquadCount}
                disabled={readOnly}
                onChange={(e) =>
                  applyResize({
                    defenseSquadCount: Number(e.target.value) as 2 | 3,
                  })
                }
              >
                <option value={2}>2（上塔 / 下塔）</option>
                <option value={3}>3（上 / 中 / 下）</option>
              </select>
            </label>
            <label>
              防守默认人数
              <select
                title="套用到所有防守队（会统一各队席位数）"
                value={roster.spotsPerDefenseSquad}
                disabled={readOnly}
                onChange={(e) =>
                  applyResize({
                    spotsPerDefenseSquad: Number(e.target.value),
                  })
                }
              >
                {SPOT_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {saving && <span className="muted save-hint">保存中…</span>}
          </div>
        )}
      </div>

      {readOnly && (
        <p className="notice-banner">ReadOnly：管理员登录后可编辑名单与队形。</p>
      )}
      {notice && <p className="notice-banner">{notice}</p>}
      {error && <p className="error-banner">{error}</p>}
      {exportError && <p className="error-banner">{exportError}</p>}

      {preview && (
        <div className="export-preview-backdrop" role="dialog" aria-modal="true">
          <div className="export-preview">
            <p className="export-preview-hint">
              长按图片保存到相册；也可点击「下载图片」存到文件。
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL, not an optimizable asset */}
            <img
              className="export-preview-img"
              src={preview.url}
              alt="出战名单"
            />
            <div className="export-preview-actions">
              <a
                className="btn btn-export"
                href={preview.url}
                download={preview.name}
              >
                下载图片
              </a>
              <button
                type="button"
                className="btn btn-week"
                onClick={() => setPreview(null)}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {roster && (
        <div
          className="roster-export-stage"
          aria-hidden="true"
          style={EXPORT_STAGE_STYLE}
        >
          <div ref={exportCardRef}>
            <RosterExportCard roster={roster} dateLabel={rosterDateLabel} />
          </div>
        </div>
      )}

      {loading || !roster ? (
        <p className="muted">加载中…</p>
      ) : (
        <div className="roster-grid">
          <div className="roster-side">
            <h3 className="side-title offense-title">进攻</h3>
            {roster.offense.map((squad, si) => (
              <SquadBlock
                key={squad.id}
                colorClass={SQUAD_COLORS[si] ?? "squad-c"}
                title={`${squad.label} ${squad.position}`}
                squadIdx={si}
                side="offense"
                slots={squad.slots}
                showCaptain
                occupations={occupations}
                optionsForSlot={optionsForSlot}
                onAssign={(slotIdx, name, occupation) =>
                  updateSlot("offense", si, slotIdx, { name, occupation })
                }
                onOccupation={(slotIdx, occupation) =>
                  changeOccupation("offense", si, slotIdx, occupation)
                }
                onCaptain={(slotIdx, isCaptain) =>
                  updateSlot("offense", si, slotIdx, { isCaptain })
                }
                onUpperTower={(slotIdx, isUpperTower) =>
                  updateSlot("offense", si, slotIdx, { isUpperTower })
                }
                onClear={(slotIdx) => clearSlot("offense", si, slotIdx)}
                onRemoveSlot={(slotIdx) =>
                  handleRemoveSlot("offense", si, slotIdx)
                }
                onAddSlot={() => handleAddSlot("offense", si)}
                rosterFull={atCap}
                warDay={day}
                readOnly={readOnly}
              />
            ))}
          </div>

          <div className="roster-side">
            <h3 className="side-title defense-title">防守</h3>
            {roster.defense.map((squad, si) => (
              <SquadBlock
                key={squad.id}
                colorClass={SQUAD_COLORS[si] ?? "squad-c"}
                title={`${squad.label} ${squad.position}`}
                squadIdx={si}
                side="defense"
                slots={squad.slots}
                showCaptain
                occupations={occupations}
                optionsForSlot={optionsForSlot}
                onAssign={(slotIdx, name, occupation) =>
                  updateSlot("defense", si, slotIdx, { name, occupation })
                }
                onOccupation={(slotIdx, occupation) =>
                  changeOccupation("defense", si, slotIdx, occupation)
                }
                onCaptain={(slotIdx, isCaptain) =>
                  updateSlot("defense", si, slotIdx, { isCaptain })
                }
                onUpperTower={(slotIdx, isUpperTower) =>
                  updateSlot("defense", si, slotIdx, { isUpperTower })
                }
                onClear={(slotIdx) => clearSlot("defense", si, slotIdx)}
                onRemoveSlot={(slotIdx) =>
                  handleRemoveSlot("defense", si, slotIdx)
                }
                onAddSlot={() => handleAddSlot("defense", si)}
                rosterFull={atCap}
                warDay={day}
                readOnly={readOnly}
              />
            ))}
          </div>
        </div>
      )}

      <p className="hint">
        {readOnly
          ? "当前为ReadOnly。"
          : "可用「＋席位 / 删席」调整每队人数。"}
        每个小队最多 {MAX_UPPER_TOWER_PER_SQUAD} 人上人墙。实际出战上限{" "}
        {MAX_ROSTER_SIZE} 人。当前可排：{eligible.length} 人（含替补）
        {!isCurrentWeek && (
          <> · 使用 {formatWeekendRange(weekend)} 的约战报名</>
        )}
      </p>

      <RosterArchive
        activeWeekend={weekend}
        activeDay={day}
        refreshKey={archiveKey + refreshKey}
        onOpen={(w, d) => {
          setWeekend(w);
          setDay(d);
          setNotice(null);
        }}
      />
    </section>
  );
}

interface SquadBlockProps {
  colorClass: string;
  title: string;
  squadIdx: number;
  side: "offense" | "defense";
  slots: RosterSlot[];
  showCaptain: boolean;
  occupations: string[];
  optionsForSlot: (
    occupationFilter: string,
    currentName: string,
  ) => Registration[];
  onAssign: (slotIdx: number, name: string, occupation: string) => void;
  onOccupation: (slotIdx: number, occupation: string) => void;
  onCaptain?: (slotIdx: number, isCaptain: boolean) => void;
  onUpperTower?: (slotIdx: number, isUpperTower: boolean) => void;
  onClear: (slotIdx: number) => void;
  onRemoveSlot: (slotIdx: number) => void;
  onAddSlot: () => void;
  rosterFull: boolean;
  warDay: WarDay;
  readOnly?: boolean;
}

function SquadBlock({
  colorClass,
  title,
  squadIdx,
  side,
  slots,
  showCaptain,
  occupations,
  optionsForSlot,
  onAssign,
  onOccupation,
  onCaptain,
  onUpperTower,
  onClear,
  onRemoveSlot,
  onAddSlot,
  rosterFull,
  warDay,
  readOnly = false,
}: SquadBlockProps) {
  const upperTowerCount = onUpperTower
    ? slots.filter((s) => s.isUpperTower).length
    : 0;
  const canRemove = slots.length > 1;

  return (
    <div className={`squad ${colorClass}`}>
      <div className="squad-label">{title}</div>
      <div className="squad-rows">
        {slots.map((slot, slotIdx) => {
          const opts = optionsForSlot(slot.occupation, slot.name);
          const lockNew = rosterFull && !slot.name;
          const upperFull =
            !slot.isUpperTower && upperTowerCount >= MAX_UPPER_TOWER_PER_SQUAD;
          return (
            <div key={`${side}-${squadIdx}-${slotIdx}`} className="slot-row">
              <select
                className="slot-occ"
                title="选择流派以过滤成员"
                value={slot.occupation}
                disabled={readOnly}
                onChange={(e) => onOccupation(slotIdx, e.target.value)}
              >
                <option value="">全部流派</option>
                {slot.occupation &&
                  !occupations.includes(slot.occupation) && (
                    <option value={slot.occupation}>{slot.occupation}</option>
                  )}
                {occupations.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>

              <SlotNameField
                slot={slot}
                opts={opts}
                lockNew={lockNew}
                warDay={warDay}
                readOnly={readOnly}
                onClear={() => onClear(slotIdx)}
                onAssign={(name) =>
                  onAssign(
                    slotIdx,
                    name,
                    slot.occupation ||
                      opts.find((r) => r.name === name)?.occupation ||
                      "",
                  )
                }
              />

              {showCaptain && (
                <label className="captain-check">
                  <input
                    type="checkbox"
                    checked={slot.isCaptain}
                    disabled={readOnly}
                    onChange={(e) => onCaptain?.(slotIdx, e.target.checked)}
                  />
                  队长
                </label>
              )}

              {onUpperTower && (
                <label
                  className={`captain-check tower-check${slot.isUpperTower ? " on" : ""}`}
                  title={
                    upperFull
                      ? `本队上人墙已满 ${MAX_UPPER_TOWER_PER_SQUAD} 人`
                      : "标记为上人墙"
                  }
                >
                  <input
                    type="checkbox"
                    checked={Boolean(slot.isUpperTower)}
                    disabled={readOnly || upperFull}
                    onChange={(e) => onUpperTower(slotIdx, e.target.checked)}
                  />
                  上人墙
                </label>
              )}

              {slot.name && !readOnly && (
                <button
                  type="button"
                  className="btn-icon"
                  title="清空成员"
                  onClick={() => onClear(slotIdx)}
                >
                  ×
                </button>
              )}

              {!readOnly && (
                <button
                  type="button"
                  className="btn-icon btn-remove-slot"
                  title={
                    canRemove ? "删除此席位" : "每队至少保留 1 个席位"
                  }
                  disabled={!canRemove}
                  onClick={() => onRemoveSlot(slotIdx)}
                >
                  删席
                </button>
              )}
            </div>
          );
        })}
        {!readOnly && (
          <div className="slot-actions">
            <button
              type="button"
              className="btn btn-add-slot"
              onClick={onAddSlot}
              disabled={slots.length >= 15}
            >
              ＋ 席位
            </button>
            <span className="muted slot-count">{slots.length} 席</span>
          </div>
        )}
      </div>
    </div>
  );
}

const OTHER_VALUE = "__other__";

function SlotNameField({
  slot,
  opts,
  lockNew,
  warDay,
  readOnly,
  onClear,
  onAssign,
}: {
  slot: RosterSlot;
  opts: Registration[];
  lockNew: boolean;
  warDay: WarDay;
  readOnly?: boolean;
  onClear: () => void;
  onAssign: (name: string) => void;
}) {
  const listed = opts.some((r) => r.name === slot.name);
  const isOther = Boolean(slot.name) && !listed;
  const [customMode, setCustomMode] = useState(isOther);
  const [draft, setDraft] = useState(isOther ? slot.name : "");

  useEffect(() => {
    const other = Boolean(slot.name) && !opts.some((r) => r.name === slot.name);
    setCustomMode(other);
    if (other) setDraft(slot.name);
    if (!slot.name && !other) setDraft("");
  }, [slot.name, opts]);

  const selectValue = customMode ? OTHER_VALUE : slot.name;

  if (readOnly) {
    const tags: string[] = [];
    if (slot.name) {
      const person = opts.find((r) => r.name === slot.name);
      if (!person) {
        tags.push("手动加入");
      } else {
        if (!person.occupation.trim()) tags.push("未选流派");
        if (isSubstituteForDay(person, warDay)) tags.push("替补");
      }
    }
    return (
      <span className="slot-name-readonly">
        {slot.name || "—"}
        {tags.length ? `（${tags.join("·")}）` : ""}
      </span>
    );
  }

  return (
    <span className="slot-name-wrap">
      <select
        className="slot-name"
        value={selectValue}
        disabled={lockNew && !customMode}
        title={
          lockNew && !slot.name
            ? `已满 ${MAX_ROSTER_SIZE} 人，请先清空其他位置`
            : undefined
        }
        onChange={(e) => {
          const value = e.target.value;
          if (!value) {
            setCustomMode(false);
            setDraft("");
            onClear();
            return;
          }
          if (value === OTHER_VALUE) {
            setCustomMode(true);
            setDraft(listed ? "" : slot.name);
            if (listed) onClear();
            return;
          }
          setCustomMode(false);
          setDraft("");
          onAssign(value);
        }}
      >
        <option value="">
          {lockNew && !slot.name ? "— 已满30人 —" : "— 选择成员 —"}
        </option>
        {opts.map((r) => {
          const tags: string[] = [];
          if (!r.occupation.trim()) tags.push("未选流派");
          if (isSubstituteForDay(r, warDay)) tags.push("替补");
          return (
            <option key={r.id} value={r.name}>
              {r.name}
              {tags.length ? `（${tags.join("·")}）` : ""}
            </option>
          );
        })}
        <option value={OTHER_VALUE}>其他</option>
      </select>

      {customMode && (
        <input
          className="slot-name-custom"
          value={draft}
          placeholder="输入昵称"
          autoFocus
          disabled={lockNew && !draft.trim()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const name = draft.trim();
            if (!name) {
              onClear();
              return;
            }
            onAssign(name);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
      )}
    </span>
  );
}
