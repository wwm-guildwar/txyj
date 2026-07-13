"use client";

import { useCallback, useEffect, useState } from "react";
import { withBasePath } from "@/lib/paths";
import type { WarDay } from "@/lib/types";
import {
  dayName,
  formatShortDate,
  weekendFromSaturday,
  type Weekend,
} from "@/lib/week";

export interface ArchiveWeekend {
  saturday: string;
  sunday: string;
  rangeLabel: string;
  saturdayRoster: {
    date: string;
    day: WarDay;
    label: string;
    filled: number;
    updatedAt: string;
  } | null;
  sundayRoster: {
    date: string;
    day: WarDay;
    label: string;
    filled: number;
    updatedAt: string;
  } | null;
}

interface Props {
  activeWeekend: Weekend;
  activeDay: WarDay;
  refreshKey?: number;
  onOpen: (weekend: Weekend, day: WarDay) => void;
}

export default function RosterArchive({
  activeWeekend,
  activeDay,
  refreshKey = 0,
  onOpen,
}: Props) {
  const [open, setOpen] = useState(false);
  const [weekends, setWeekends] = useState<ArchiveWeekend[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(withBasePath("/api/rosters/archive"));
      const data = await res.json();
      setWeekends(data.weekends ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load, refreshKey]);

  return (
    <section className="archive-panel">
      <button
        type="button"
        className="config-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>历史存档</span>
        <span className="muted">
          {weekends.length
            ? `${weekends.length} 个周末`
            : open
              ? "收起"
              : "往期 / 下期名单"}
          {" · "}
          {open ? "收起" : "展开"}
        </span>
      </button>

      {open && (
        <div className="archive-body">
          <p className="hint">
            所有曾保存的出战名单都会留在这里，可随时打开查阅或继续编辑。
          </p>
          {loading ? (
            <p className="muted">加载存档…</p>
          ) : weekends.length === 0 ? (
            <p className="muted">还没有存档 — 编辑并保存某日名单后会出现在此。</p>
          ) : (
            <ul className="archive-list">
              {weekends.map((w) => {
                const isActive = w.saturday === activeWeekend.saturday;
                return (
                  <li
                    key={w.saturday}
                    className={`archive-weekend${isActive ? " active" : ""}`}
                  >
                    <div className="archive-weekend-head">
                      <strong>{w.rangeLabel}</strong>
                      {isActive && <span className="archive-badge">当前</span>}
                    </div>
                    <div className="archive-days">
                      <ArchiveDayButton
                        label={`周六 ${formatShortDate(w.saturday)}`}
                        entry={w.saturdayRoster}
                        active={isActive && activeDay === "saturday"}
                        onClick={() =>
                          onOpen(weekendFromSaturday(w.saturday), "saturday")
                        }
                      />
                      <ArchiveDayButton
                        label={`周日 ${formatShortDate(w.sunday)}`}
                        entry={w.sundayRoster}
                        active={isActive && activeDay === "sunday"}
                        onClick={() =>
                          onOpen(weekendFromSaturday(w.saturday), "sunday")
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function ArchiveDayButton({
  label,
  entry,
  active,
  onClick,
}: {
  label: string;
  entry: ArchiveWeekend["saturdayRoster"];
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`archive-day-btn${active ? " active" : ""}${entry ? "" : " empty"}`}
      onClick={onClick}
    >
      <span>{label}</span>
      <span className="muted">
        {entry
          ? `${entry.filled} 人已排 · ${dayName(entry.day)}`
          : "尚未建档"}
      </span>
    </button>
  );
}
