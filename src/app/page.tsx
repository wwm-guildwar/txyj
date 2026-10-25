"use client";

import { useCallback, useEffect, useState } from "react";
import AdminLogin from "@/components/AdminLogin";
import DataBackup from "@/components/DataBackup";
import GlossaryBoard from "@/components/GlossaryBoard";
import OccupationsEditor from "@/components/OccupationsEditor";
import RegistrationTable from "@/components/RegistrationTable";
import RosterBoard from "@/components/RosterBoard";
import { withBasePath } from "@/lib/paths";
import { formatWeekendWarClock, getWarWeekend } from "@/lib/week";
import type { Registration } from "@/lib/types";

type Tab = "register" | "roster" | "glossary";

function isTab(value: string | null): value is Tab {
  return value === "register" || value === "roster" || value === "glossary";
}

function selectTabInUrl(next: Tab) {
  const url = new URL(window.location.href);
  if (next === "register") {
    url.searchParams.delete("tab");
  } else {
    url.searchParams.set("tab", next);
  }
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export default function HomePage() {
  const [tab, setTab] = useState<Tab>("register");
  const [occupations, setOccupations] = useState<string[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [rosterRefreshKey, setRosterRefreshKey] = useState(0);
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [adminRequired, setAdminRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const canEditProtected = !adminRequired || authenticated;

  const loadAll = useCallback(async () => {
    try {
      const [occRes, regRes, authRes] = await Promise.all([
        fetch(withBasePath("/api/occupations")),
        fetch(withBasePath("/api/registrations")),
        fetch(withBasePath("/api/auth/session"), { credentials: "include" }),
      ]);
      const occData = await occRes.json();
      const regData = await regRes.json();
      const authData = await authRes.json();
      setOccupations(occData.occupations ?? []);
      setRegistrations(regData.registrations ?? []);
      setAdminRequired(Boolean(authData.adminRequired));
      setAuthenticated(Boolean(authData.authenticated));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("tab");
    if (isTab(fromUrl)) setTab(fromUrl);
  }, []);

  function handleTabChange(next: Tab) {
    setTab(next);
    selectTabInUrl(next);
  }

  function handleRegistrationsChange(
    next: Registration[] | ((prev: Registration[]) => Registration[]),
  ) {
    setRegistrations((prev) =>
      typeof next === "function" ? next(prev) : next,
    );
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div
          className="hero-photo"
          aria-hidden
          style={{
            backgroundImage: `url("${withBasePath("/head-banner.jpg")}")`,
          }}
        />
        <div className="hero-mist" aria-hidden />
        <AdminLogin
          adminRequired={adminRequired}
          authenticated={authenticated}
          onAuthChange={setAuthenticated}
        />
        <div className="hero-inner">
          <p className="brand">WWM</p>
          <h1 className="hero-title">天下一家百业战 · 指挥台</h1>
          <p className="hero-sub">
            报名 · 排阵 · {formatWeekendWarClock(getWarWeekend().saturday, getWarWeekend().sunday)}
          </p>
        </div>
      </header>

      <nav className="tabs" aria-label="主要功能">
        <button
          type="button"
          className={tab === "register" ? "tab active" : "tab"}
          onClick={() => handleTabChange("register")}
        >
          约战报名
        </button>
        <button
          type="button"
          className={tab === "roster" ? "tab active" : "tab"}
          onClick={() => handleTabChange("roster")}
        >
          出战名单
        </button>
        <button
          type="button"
          className={tab === "glossary" ? "tab active" : "tab"}
          onClick={() => handleTabChange("glossary")}
        >
          流派资料
        </button>
      </nav>

      <main className="main">
        {!loaded ? (
          <p className="muted">加载中…</p>
        ) : (
          <>
            <div hidden={tab !== "register"}>
              <RegistrationTable
                occupations={occupations}
                registrations={registrations}
                onRegistrationsChange={handleRegistrationsChange}
                onPersisted={() => setRosterRefreshKey((k) => k + 1)}
                refreshKey={dataRefreshKey}
              />
              <div style={{ marginTop: "1.25rem" }}>
                <OccupationsEditor
                  occupations={occupations}
                  onChange={setOccupations}
                  readOnly={!canEditProtected}
                />
              </div>
            </div>
            <div hidden={tab !== "roster"}>
              <RosterBoard
                registrations={registrations}
                occupations={occupations}
                refreshKey={rosterRefreshKey + dataRefreshKey}
                readOnly={!canEditProtected}
                active={tab === "roster"}
              />
            </div>
            <div hidden={tab !== "glossary"}>
              <GlossaryBoard readOnly={!canEditProtected} />
            </div>
            <div style={{ marginTop: "1.25rem" }}>
              <DataBackup
                onImported={() => {
                  setDataRefreshKey((k) => k + 1);
                  setRosterRefreshKey((k) => k + 1);
                  void loadAll();
                }}
              />
            </div>
          </>
        )}
      </main>

      <footer className="footer">
        <span>
          约战改动会同步到出战名单 · 周日 22:00 UK 自动换周归档
        </span>
      </footer>
    </div>
  );
}
