"use client";

import { useState } from "react";
import { withBasePath } from "@/lib/paths";

interface Props {
  adminRequired: boolean;
  authenticated: boolean;
  onAuthChange: (authenticated: boolean) => void;
}

export default function AdminLogin({
  adminRequired,
  authenticated,
  onAuthChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!adminRequired) return null;

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(withBasePath("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "登录失败");
      setPassword("");
      setOpen(false);
      onAuthChange(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setError(null);
    try {
      await fetch(withBasePath("/api/auth/logout"), {
        method: "POST",
        credentials: "include",
      });
      onAuthChange(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={`admin-widget${authenticated || open ? " admin-widget--panel" : " admin-widget--compact"}`}
      aria-label="管理员登录"
    >
      {authenticated ? (
        <div className="admin-widget-row">
          <span className="admin-status">管理员已登录</span>
          <button
            type="button"
            className="btn btn-week admin-widget-btn"
            disabled={busy}
            onClick={() => void logout()}
          >
            退出
          </button>
        </div>
      ) : (
        <>
          <div className="admin-widget-row">
            <button
              type="button"
              className="btn admin-widget-btn admin-widget-trigger"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={open ? "收起管理员登录" : "打开管理员登录"}
            >
              {open ? "收起" : "⚙"}
            </button>
          </div>
          {open && (
            <form className="admin-login-form admin-widget-form" onSubmit={(e) => void login(e)}>
              {error && <p className="error-banner">{error}</p>}
              <label>
                用户名
                <input
                  value={username}
                  autoComplete="username"
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={busy}
                />
              </label>
              <label>
                密码
                <input
                  type="password"
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                />
              </label>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !username.trim() || !password}
              >
                登录
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
