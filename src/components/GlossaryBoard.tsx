"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { withBasePath } from "@/lib/paths";

type GlossaryItem =
  | {
      id: string;
      kind: "file";
      title: string;
      filename: string;
      href: string;
      ext: string;
      size?: number;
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

interface Props {
  readOnly?: boolean;
}

function formatSize(bytes?: number): string {
  if (bytes == null || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function GlossaryBoard({ readOnly = false }: Props) {
  const [occupations, setOccupations] = useState<GlossaryOccupation[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openName, setOpenName] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [fileTitle, setFileTitle] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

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
    if (readOnly) return;
    const name = newCategory.trim();
    if (!name) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/glossary"), {
        method: "POST",
        credentials: "include",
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

  async function deleteCategory(name: string) {
    if (readOnly) return;
    const ok = window.confirm(
      `确定删除分类「${name}」及其全部资料？此操作不可撤销。`,
    );
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/glossary"), {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "删除失败");
      const list = (data.occupations ?? []) as GlossaryOccupation[];
      setOccupations(list);
      setOpenName((prev) =>
        prev === name ? (list[0]?.name ?? null) : prev,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setSaving(false);
    }
  }

  async function addLink() {
    if (readOnly || !openName || !linkUrl.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/glossary/links"), {
        method: "POST",
        credentials: "include",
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

  async function uploadFile(file: File) {
    if (readOnly || !openName) return;
    setSaving(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("occupation", openName);
      if (fileTitle.trim()) form.set("title", fileTitle.trim());
      form.set("file", file);
      const res = await fetch(withBasePath("/api/glossary/upload"), {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "上传失败");
      setOccupations(data.occupations ?? []);
      setFileTitle("");
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(item: GlossaryItem) {
    if (readOnly || !openName) return;
    const label = item.kind === "file" ? item.filename : item.title;
    const ok = window.confirm(`确定删除「${label}」？`);
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const endpoint =
        item.kind === "file"
          ? "/api/glossary/file"
          : "/api/glossary/links";
      const res = await fetch(withBasePath(endpoint), {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ occupation: openName, id: item.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "删除失败");
      setOccupations(data.occupations ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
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
            {readOnly
              ? "可查看 / 下载 · 仅管理员可上传、添加链接或删除"
              : "可上传文件、添加外链、新建 / 删除分类"}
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

      {readOnly && (
        <p className="notice-banner">ReadOnly：管理员登录后可上传 / 删除资料。</p>
      )}

      {!readOnly && (
        <div className="glossary-create">
          <label>
            新建分类
            <input
              value={newCategory}
              placeholder="例如：九九、剑奶"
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
      )}

      {error && <p className="error-banner">{error}</p>}
      {loading ? (
        <p className="muted">加载资料库…</p>
      ) : occupations.length === 0 ? (
        <p className="muted">
          {readOnly
            ? "还没有资料。请联系管理员上传。"
            : "还没有资料。上方输入分类名创建，再上传文件或添加外链。"}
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
                <div className="glossary-occ-head">
                  <h3 className="glossary-occ-title">{active.name}</h3>
                  {!readOnly && (
                    <button
                      type="button"
                      className="btn btn-reset"
                      disabled={saving}
                      onClick={() => void deleteCategory(active.name)}
                    >
                      删除分类
                    </button>
                  )}
                </div>

                {active.items.length === 0 ? (
                  <p className="muted">
                    此分类还是空的。
                    {!readOnly && "请上传文件或添加外链。"}
                  </p>
                ) : (
                  <ul className="glossary-list">
                    {active.items.map((item) => (
                      <li key={item.id} className="glossary-list-row">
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
                            {item.kind === "file" && item.size != null && (
                              <span className="muted glossary-item-size">
                                {" "}
                                · {formatSize(item.size)}
                              </span>
                            )}
                          </span>
                          <span className="glossary-item-action">
                            {item.kind === "file" ? "打开 / 下载 ↗" : "打开 ↗"}
                          </span>
                        </a>
                        {!readOnly && (
                          <button
                            type="button"
                            className="btn-icon"
                            title="删除"
                            disabled={saving}
                            onClick={() => void deleteItem(item)}
                          >
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {!readOnly && (
                  <>
                    <div className="glossary-add-link">
                      <p className="hint">上传文件（PDF / 图片 / Word 等，上限 10 MB）</p>
                      <div className="glossary-add-link-row">
                        <input
                          value={fileTitle}
                          placeholder="标题（可选，默认用文件名）"
                          onChange={(e) => setFileTitle(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={saving}
                          onClick={() => fileRef.current?.click()}
                        >
                          选择文件上传
                        </button>
                        <input
                          ref={fileRef}
                          type="file"
                          hidden
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void uploadFile(file);
                          }}
                        />
                      </div>
                    </div>

                    <div className="glossary-add-link">
                      <p className="hint">添加外链</p>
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
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
