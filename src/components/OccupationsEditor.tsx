"use client";

import { useState } from "react";
import { withBasePath } from "@/lib/paths";

interface Props {
  occupations: string[];
  onChange: (occupations: string[]) => void;
  readOnly?: boolean;
}

export default function OccupationsEditor({
  occupations,
  onChange,
  readOnly = false,
}: Props) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: string[]) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/occupations"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ occupations: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onChange(data.occupations);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  function add() {
    if (readOnly) return;
    const value = draft.trim();
    if (!value) return;
    if (occupations.includes(value)) {
      setError("该流派已存在");
      return;
    }
    setDraft("");
    void save([...occupations, value]);
  }

  function remove(name: string) {
    if (readOnly) return;
    void save(occupations.filter((o) => o !== name));
  }

  return (
    <section className="panel config-panel">
      <button
        type="button"
        className="config-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>流派配置</span>
        <span className="muted">
          {occupations.length} 项 · {readOnly ? "ReadOnly" : open ? "收起" : "展开"}
        </span>
      </button>

      {open && (
        <div className="config-body">
          <p className="hint">
            {readOnly
              ? "仅管理员可增删流派选项。"
              : "在此增删报名表与出战名单中的流派选项。"}
          </p>
          {error && <p className="error-banner">{error}</p>}
          {!readOnly && (
            <div className="occ-add">
              <input
                value={draft}
                placeholder="新流派名称，例如 0"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") add();
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || !draft.trim()}
                onClick={add}
              >
                添加
              </button>
            </div>
          )}
          <ul className="occ-list">
            {occupations.map((o) => (
              <li key={o}>
                <span>{o}</span>
                {!readOnly && (
                  <button
                    type="button"
                    className="btn-icon"
                    title="移除"
                    disabled={saving}
                    onClick={() => remove(o)}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
