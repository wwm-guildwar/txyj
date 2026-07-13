"use client";

import { useRef, useState } from "react";
import { withBasePath } from "@/lib/paths";

interface Props {
  onImported: () => void;
}

export default function DataBackup({ onImported }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function exportBackup() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(withBasePath("/api/backup"));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "导出失败");
      }
      const blob = await res.blob();
      const stamp = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `wwm-guild-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage("已下载备份 JSON。部署前 / 换机前请先导出。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file: File) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const text = await file.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error("文件不是有效 JSON");
      }

      const ok = window.confirm(
        "导入将覆盖当前报名、历史存档与出战名单（以及备份里的流派配置）。确定继续？",
      );
      if (!ok) return;

      const res = await fetch(withBasePath("/api/backup"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "导入失败");
      setMessage("导入成功，页面数据已刷新。");
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <section className="panel config-panel">
      <button
        type="button"
        className="config-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>数据备份</span>
        <span className="muted">
          导出 / 导入 · {open ? "收起" : "展开"}
        </span>
      </button>

      {open && (
        <div className="config-body">
          <p className="hint">
            备份包含：约战报名（含历史存档）、出战名单、流派配置名列表。
            不含流派资料里的 PDF / docx / 外链（那些在{" "}
            <code className="inline-code">glossary/</code>，随 GitHub 部署）。
            若已配置 <code className="inline-code">MONGODB_URI</code>
            （MongoDB Atlas），报名与出战名单写入云端，Render
            休眠 / 重新部署后数据仍在；导出仍可用于手动迁移或本地副本。
            未配置时仍写本地{" "}
            <code className="inline-code">data/store.json</code>
            ，免费实例休眠后可能丢失——部署前后请导出 / 导入。
          </p>
          {error && <p className="error-banner">{error}</p>}
          {message && <p className="success-banner">{message}</p>}
          <div className="backup-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void exportBackup()}
            >
              导出备份
            </button>
            <button
              type="button"
              className="btn btn-week"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              导入备份…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
