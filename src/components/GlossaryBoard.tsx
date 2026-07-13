"use client";

import { useCallback, useEffect, useState } from "react";
import { withBasePath } from "@/lib/paths";

type GlossaryItem =
  | {
      id: string;
      kind: "file";
      title: string;
      filename: string;
      href: string;
      ext: string;
    }
  | {
      id: string;
      kind: "link";
      title: string;
      href: string;
    };

type GlossaryOccupation = {
  name: string;
  items: GlossaryItem[];
};

export default function GlossaryBoard() {
  const [occupations, setOccupations] = useState<GlossaryOccupation[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openName, setOpenName] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/glossary"));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "加载失败");
      const list = (data.occupations ?? []) as GlossaryOccupation[];
      setOccupations(list);
      setOpenName((prev) => {
        if (prev && list.some((o) => o.name === prev)) return prev;
        return list[0]?.name ?? null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createCategory() {
    const name = newCategory.trim();
    if (!name) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/glossary"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "创建失败");
      setOccupations(data.occupations ?? []);
      setOpenName(data.name ?? name);
      setNewCategory("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败");
    } finally {
      setSaving(false);
    }
  }

  async function addLink() {
    if (!openName || !linkUrl.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/glossary/links"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occupation: openName,
          title: linkTitle.trim(),
          url: linkUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "添加失败");
      setOccupations(data.occupations ?? []);
      setLinkTitle("");
      setLinkUrl("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "添加失败");
    } finally {
      setSaving(false);
    }
  }

  const active = occupations.find((o) => o.name === openName) ?? null;

  return (
    <section className="panel">
      <header className="panel-header">
        <div>
          <h2 className="panel-title">流派资料</h2>
          <p className="panel-sub">
            本地文件放进 glossary/分类名/ 会自动出现 · 也可在此新建分类 / 加外链
          </p>
        </div>
        <button
          type="button"
          className="btn btn-week"
          onClick={() => void load()}
          disabled={loading || saving}
        >
          刷新
        </button>
      </header>

      <div className="glossary-create">
        <label>
          新建分类
          <input
            value={newCategory}
            placeholder="例如：通用、酒酒"
            onChange={(e) => setNewCategory(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void createCategory();
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving || !newCategory.trim()}
          onClick={() => void createCategory()}
        >
          创建
        </button>
      </div>

      {error && <p className="error-banner">{error}</p>}
      {loading ? (
        <p className="muted">加载资料库…</p>
      ) : occupations.length === 0 ? (
        <p className="muted">
          还没有资料。上方输入分类名创建，或在{" "}
          <code className="inline-code">glossary/</code>{" "}
          建文件夹放入 PDF / docx 后点刷新。
        </p>
      ) : (
        <div className="glossary-layout">
          <nav className="glossary-nav" aria-label="流派列表">
            {occupations.map((occ) => (
              <button
                key={occ.name}
                type="button"
                className={
                  openName === occ.name
                    ? "glossary-nav-btn active"
                    : "glossary-nav-btn"
                }
                onClick={() => setOpenName(occ.name)}
              >
                <span>{occ.name}</span>
                <span className="muted">{occ.items.length}</span>
              </button>
            ))}
          </nav>

          <div className="glossary-panel">
            {active && (
              <div key={active.name}>
                <h3 className="glossary-occ-title">{active.name}</h3>
                {active.items.length === 0 ? (
                  <p className="muted">
                    此分类还是空的。把文件放进{" "}
                    <code className="inline-code">
                      glossary/{active.name}/
                    </code>{" "}
                    ，或在下方添加外链。
                  </p>
                ) : (
                  <ul className="glossary-list">
                    {active.items.map((item) => (
                      <li key={item.id}>
                        <a
                          className="glossary-item"
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <span
                            className={`glossary-kind kind-${item.kind}`}
                          >
                            {item.kind === "file"
                              ? item.ext.toUpperCase()
                              : "链接"}
                          </span>
                          <span className="glossary-item-title">
                            {item.title}
                          </span>
                          <span className="glossary-item-action">打开 ↗</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="glossary-add-link">
                  <p className="hint">为此分类添加外链</p>
                  <div className="glossary-add-link-row">
                    <input
                      value={linkTitle}
                      placeholder="标题（可选）"
                      onChange={(e) => setLinkTitle(e.target.value)}
                    />
                    <input
                      value={linkUrl}
                      placeholder="https://…"
                      onChange={(e) => setLinkUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void addLink();
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={saving || !linkUrl.trim()}
                      onClick={() => void addLink()}
                    >
                      添加链接
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
