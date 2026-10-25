"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import RegistrationArchive from "@/components/RegistrationArchive";
import { withBasePath } from "@/lib/paths";
import { daySignupStats } from "@/lib/registration";
import type { Availability, Registration } from "@/lib/types";
import {
  formatWarClock,
  formatWeekendRange,
  getWarWeekend,
  shiftWeekend,
  type Weekend,
} from "@/lib/week";

const AVAILABILITY_OPTIONS: { value: Availability; label: string }[] = [
  { value: "saturday", label: "周六" },
  { value: "sunday", label: "周日" },
  { value: "both", label: "周六 & 周日" },
];

function availabilityClass(a: Availability): string {
  if (a === "both") return "pill pill-both";
  if (a === "saturday") return "pill pill-sat";
  return "pill pill-sun";
}

interface Props {
  occupations: string[];
  /** Active (current week) registrations — kept in sync for 出战名单. */
  registrations: Registration[];
  onRegistrationsChange: (
    next:
      | Registration[]
      | ((prev: Registration[]) => Registration[]),
  ) => void;
  /** Fired after a successful write to the server (so 出战名单 can reload). */
  onPersisted?: () => void;
  /** Bump when parent reloads / rollover may have happened. */
  refreshKey?: number;
}

export default function RegistrationTable({
  occupations,
  registrations,
  onRegistrationsChange,
  onPersisted,
  refreshKey = 0,
}: Props) {
  const [currentWeekend, setCurrentWeekend] = useState(() => getWarWeekend());
  const [weekend, setWeekend] = useState<Weekend>(() => getWarWeekend());
  const [rows, setRows] = useState<Registration[]>(registrations);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [archiveKey, setArchiveKey] = useState(0);
  const [loading, setLoading] = useState(false);

  const isCurrentWeek = weekend.saturday === currentWeekend.saturday;

  const satStats = useMemo(() => daySignupStats(rows, "saturday"), [rows]);
  const sunStats = useMemo(() => daySignupStats(rows, "sunday"), [rows]);

  const applyCurrentWeekToParent = useCallback(
    (next: Registration[]) => {
      onRegistrationsChange(next);
    },
    [onRegistrationsChange],
  );

  const loadWeek = useCallback(
    async (target: Weekend, opts?: { syncParent?: boolean }) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          withBasePath(
            `/api/registrations?week=${encodeURIComponent(target.saturday)}`,
          ),
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        if (data.currentWeekend?.saturday) {
          const cw = data.currentWeekend as Weekend;
          setCurrentWeekend(cw);
          // If we were viewing "current" and the week rolled, stay on new current
          if (opts?.syncParent !== false && data.rolled) {
            setWeekend(cw);
            setRows(data.registrations ?? []);
            applyCurrentWeekToParent(data.registrations ?? []);
            setArchiveKey((k) => k + 1);
            onPersisted?.();
            return;
          }
        }

        setRows(data.registrations ?? []);
        if (data.isCurrent) {
          applyCurrentWeekToParent(data.registrations ?? []);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "无法加载报名");
      } finally {
        setLoading(false);
      }
    },
    [applyCurrentWeekToParent, onPersisted],
  );

  useEffect(() => {
    void loadWeek(weekend);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on week / parent refresh
  }, [weekend.saturday, refreshKey]);

  // Live rollover check while the page stays open
  useEffect(() => {
    const tick = () => {
      const next = getWarWeekend();
      setCurrentWeekend((prev) => {
        if (prev.saturday === next.saturday) return prev;
        setWeekend((w) =>
          w.saturday === prev.saturday ? next : w,
        );
        void loadWeek(next, { syncParent: true });
        setArchiveKey((k) => k + 1);
        return next;
      });
    };
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [loadWeek]);

  // Keep local rows aligned when parent updates current week (e.g. initial load)
  useEffect(() => {
    if (!isCurrentWeek) return;
    // Avoid clobbering in-progress edits when parent echoes the same list
    if (registrations === rowsRef.current) return;
    setRows(registrations);
    rowsRef.current = registrations;
  }, [registrations, isCurrentWeek]);

  function setLocalRows(
    next: Registration[] | ((prev: Registration[]) => Registration[]),
  ) {
    const resolved =
      typeof next === "function" ? next(rowsRef.current) : next;
    rowsRef.current = resolved;
    setRows(resolved);
    // Must not call parent setState inside a setState updater (render phase)
    if (isCurrentWeek) applyCurrentWeekToParent(resolved);
  }

  async function addRow() {
    setSavingId("new");
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/registrations"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "",
          availability: "both",
          occupation: "",
          substituteSaturday: false,
          substituteSunday: false,
          notes: "",
          week: weekend.saturday,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setLocalRows((prev) => [...prev, data.registration]);
      setArchiveKey((k) => k + 1);
      onPersisted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "添加失败");
    } finally {
      setSavingId(null);
    }
  }

  async function updateRow(id: string, patch: Partial<Registration>) {
    setSavingId(id);
    setError(null);

    const current = rows.find((r) => r.id === id);
    if (!current) return;
    const payload = { ...current, ...patch, week: weekend.saturday };
    setLocalRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );

    try {
      const res = await fetch(
        withBasePath(
          `/api/registrations/${id}?week=${encodeURIComponent(weekend.saturday)}`,
        ),
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setLocalRows((prev) =>
        prev.map((r) => (r.id === id ? data.registration : r)),
      );
      onPersisted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
      void loadWeek(weekend);
    } finally {
      setSavingId(null);
    }
  }

  async function removeRow(id: string) {
    if (!confirm("确定删除这条报名？")) return;
    setSavingId(id);
    const snapshot = rows;
    setLocalRows((prev) => prev.filter((r) => r.id !== id));
    try {
      const res = await fetch(
        withBasePath(
          `/api/registrations/${id}?week=${encodeURIComponent(weekend.saturday)}`,
        ),
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error);
      }
      setArchiveKey((k) => k + 1);
      onPersisted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
      setLocalRows(snapshot);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <>
      <section className="panel">
        <header className="panel-header">
          <div>
            <h2 className="panel-title">百业战约战报名</h2>
            <p className="panel-sub">
              {isCurrentWeek ? "本周可到场" : "往期存档"} ·{" "}
              {formatWeekendRange(weekend)} · 共 {rows.length} 人
            </p>
          </div>
        </header>

        <div className="week-nav">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setWeekend((w) => shiftWeekend(w, -1))}
          >
            ← 上周
          </button>
          <div className="week-nav-label">
            <strong>{formatWeekendRange(weekend)}</strong>
            {!isCurrentWeek && (
              <span className="muted"> · 存档</span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setWeekend((w) => shiftWeekend(w, 1))}
          >
            下周 →
          </button>
          {!isCurrentWeek && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setWeekend(currentWeekend)}
            >
              回到本周
            </button>
          )}
        </div>

        <div className="day-counters" aria-live="polite">
          <article className="day-stat sat">
            <div className="day-stat-top">
              <span className="day-stat-day">周六</span>
              <span className="day-stat-hint">{formatWarClock(weekend.saturday)}</span>
            </div>
            <div className="day-stat-face">
              <span className="day-stat-value">{satStats.total}</span>
              <span className="day-stat-unit">人</span>
            </div>
            <div className="day-stat-foot">
              <span className="day-stat-chip">
                含替补 <strong>{satStats.substitutes}</strong>
              </span>
            </div>
            {satStats.byOccupation.length > 0 && (
              <ul className="day-stat-occ">
                {satStats.byOccupation.map(({ occupation, count }) => (
                  <li key={occupation}>
                    <span>{occupation}</span>
                    <strong>{count}</strong>
                  </li>
                ))}
              </ul>
            )}
          </article>
          <article className="day-stat sun">
            <div className="day-stat-top">
              <span className="day-stat-day">周日</span>
              <span className="day-stat-hint">{formatWarClock(weekend.sunday)}</span>
            </div>
            <div className="day-stat-face">
              <span className="day-stat-value">{sunStats.total}</span>
              <span className="day-stat-unit">人</span>
            </div>
            <div className="day-stat-foot">
              <span className="day-stat-chip">
                含替补 <strong>{sunStats.substitutes}</strong>
              </span>
            </div>
            {sunStats.byOccupation.length > 0 && (
              <ul className="day-stat-occ">
                {sunStats.byOccupation.map(({ occupation, count }) => (
                  <li key={occupation}>
                    <span>{occupation}</span>
                    <strong>{count}</strong>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </div>

        {error && <p className="error-banner">{error}</p>}
        {loading && <p className="muted">加载中…</p>}

        <div className="table-wrap">
          <table className="sheet">
            <thead>
              <tr>
                <th className="col-idx">#</th>
                <th>游戏ID / 昵称</th>
                <th>本周可到场天数</th>
                <th>预计出战流派</th>
                <th className="col-sub-pair">替补</th>
                <th>备注（心法/职业变动等）</th>
                <th className="col-actions" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {isCurrentWeek
                      ? "还没有人报名 — 点击「添加报名」开始填写"
                      : "该周没有报名存档"}
                  </td>
                </tr>
              )}
              {rows.map((row, i) => (
                <tr key={row.id} className={i % 2 === 1 ? "alt" : undefined}>
                  <td className="col-idx">{i + 1}</td>
                  <td>
                    <input
                      className="cell-input"
                      value={row.name}
                      placeholder="昵称"
                      onChange={(e) =>
                        setLocalRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id
                              ? { ...r, name: e.target.value }
                              : r,
                          ),
                        )
                      }
                      onBlur={(e) => {
                        void updateRow(row.id, {
                          name: e.target.value.trim(),
                        });
                      }}
                    />
                  </td>
                  <td>
                    <select
                      className={availabilityClass(row.availability)}
                      value={row.availability}
                      onChange={(e) =>
                        void updateRow(row.id, {
                          availability: e.target.value as Availability,
                        })
                      }
                    >
                      {AVAILABILITY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="col-occupation">
                    <select
                      className="pill pill-occupation"
                      value={row.occupation}
                      onChange={(e) =>
                        void updateRow(row.id, {
                          occupation: e.target.value,
                        })
                      }
                    >
                      <option value="">— 选择流派 —</option>
                      {!occupations.includes(row.occupation) &&
                        row.occupation && (
                          <option value={row.occupation}>
                            {row.occupation}
                          </option>
                        )}
                      {occupations.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="col-sub-pair">
                    <div className="sub-check-pair">
                      <label
                        className="sub-check"
                        title="标记为周六替补（即使主报名不是周六，也可排进周六出战名单）"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(row.substituteSaturday)}
                          onChange={(e) =>
                            void updateRow(row.id, {
                              substituteSaturday: e.target.checked,
                            })
                          }
                        />
                        <span>周六替补</span>
                      </label>
                      <label
                        className="sub-check"
                        title="标记为周日替补（即使主报名不是周日，也可排进周日出战名单）"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(row.substituteSunday)}
                          onChange={(e) =>
                            void updateRow(row.id, {
                              substituteSunday: e.target.checked,
                            })
                          }
                        />
                        <span>周日替补</span>
                      </label>
                    </div>
                  </td>
                  <td>
                    <input
                      className="cell-input"
                      value={row.notes}
                      placeholder=""
                      onChange={(e) =>
                        setLocalRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id
                              ? { ...r, notes: e.target.value }
                              : r,
                          ),
                        )
                      }
                      onBlur={(e) => {
                        void updateRow(row.id, { notes: e.target.value });
                      }}
                    />
                  </td>
                  <td className="col-actions">
                    <button
                      type="button"
                      className="btn-icon"
                      title="删除"
                      disabled={savingId === row.id}
                      onClick={() => void removeRow(row.id)}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="add-signup-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void addRow()}
            disabled={savingId === "new" || loading}
          >
            + 添加报名
          </button>
        </div>
      </section>

      <RegistrationArchive
        activeWeekend={weekend}
        refreshKey={archiveKey + refreshKey}
        onOpen={setWeekend}
      />
    </>
  );
}
