"use client";

import { useCallback, useEffect, useState } from "react";
import { withBasePath } from "@/lib/paths";
import { weekendFromSaturday, type Weekend } from "@/lib/week";

export interface RegistrationArchiveWeek {
  saturday: string;
  sunday: string;
  rangeLabel: string;
  count: number;
  isCurrent: boolean;
  archivedAt: string | null;
}

interface Props {
  activeWeekend: Weekend;
  refreshKey?: number;
  onOpen: (weekend: Weekend) => void;
}

export default function RegistrationArchive({
  activeWeekend,
  refreshKey = 0,
  onOpen,
}: Props) {
  const [open, setOpen] = useState(false);
  const [weeks, setWeeks] = useState<RegistrationArchiveWeek[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(withBasePath("/api/registrations/archive"));
      const data = await res.json();
      setWeeks(data.weeks ?? []);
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
          {weeks.length
            ? `${weeks.length} 个周末`
            : open
              ? "收起"
              : "往期约战报名"}
          {" · "}
          {open ? "收起" : "展开"}
        </span>
      </button>

      {open && (
        <div className="archive-body">
          <p className="hint">
            每周日 22:00 UK 自动归档本周报名并开启新周。往期可随时打开查阅或继续编辑。
          </p>
          {loading ? (
            <p className="muted">加载存档…</p>
          ) : weeks.length === 0 ? (
            <p className="muted">还没有存档。</p>
          ) : (
            <ul className="archive-list">
              {weeks.map((w) => {
                const isActive = w.saturday === activeWeekend.saturday;
                return (
                  <li
                    key={w.saturday}
                    className={`archive-weekend${isActive ? " active" : ""}`}
                  >
                    <div className="archive-weekend-head">
                      <strong>{w.rangeLabel}</strong>
                      {w.isCurrent && (
                        <span className="archive-badge">本周</span>
                      )}
                      {isActive && !w.isCurrent && (
                        <span className="archive-badge">查看中</span>
                      )}
                    </div>
                    <div className="archive-days">
                      <button
                        type="button"
                        className={`archive-day-btn${isActive ? " active" : ""}`}
                        onClick={() =>
                          onOpen(weekendFromSaturday(w.saturday))
                        }
                      >
                        <span>约战报名</span>
                        <span className="muted">{w.count} 人</span>
                      </button>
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
