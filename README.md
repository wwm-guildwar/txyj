# Where Winds Meet — Guild War

Interactive signup sheet and battle roster for weekend guild wars (19:30 UK through 24 Oct 2026, 18:30 UK from 25 Oct 2026, EU one hour ahead, and the matching China time).

## Prerequisites

- [Node.js](https://nodejs.org/) 20+ (LTS recommended)
- npm (comes with Node.js)

## Run on localhost (development)

From the project root:

```bash
npm install
npm run dev
```

Then open **http://localhost:3000** (or **http://127.0.0.1:3000**).

Hot reload is on — edit code and the page updates automatically.

To bind a specific host/port:

```bash
npm run dev -- -H 127.0.0.1 -p 3000
```

Without `MONGODB_URI`, data is stored in local files (`data/store.json`, `config/occupations.json`). Copy [`.env.example`](.env.example) to `.env.local` if you want local MongoDB Atlas too.

## Compile & run production build on localhost

```bash
npm install
npm run build
npm start
```

- `npm run build` — compiles an optimized production bundle  
- `npm start` — serves that build (default **http://localhost:3000**)

Stop the server with `Ctrl+C`.

## Tabs

1. **约战报名** — Shared registration sheet (name, availability, occupation, 替补, notes). Week nav + **历史存档** for past weeks.
2. **出战名单** — One roster per Saturday / Sunday. People are filtered by that day’s availability. Filter by occupation, then pick a name. Assigned players cannot be selected again. Max **30** people assigned (seat count can be higher).
3. **流派资料** — Tips archive. With `MONGODB_URI`, files/links live in Atlas (survive redeploy); admins upload/delete from the UI. Without Mongo, uses local [`glossary/`](glossary/).

## Weekly rollover

At **Sunday 22:00 UK**, both tabs roll to the next war weekend:

- 约战报名 is archived and starts empty for the new week
- 出战名单 “本周” jumps to the next Sat/Sun (past rosters stay under 历史存档)

### Retention (keep 2 weeks)

To stay within MongoDB free-tier size, the app keeps only the **newest 2 war weekends** (current week + 1 archive week). When a third week starts, the oldest week’s 约战报名 archive and matching 出战名单 are **deleted automatically** on the next load/save — you do not need to delete them by hand.

Override with env `DATA_RETENTION_WEEKS` (default `2`). Example: `DATA_RETENTION_WEEKS=3` keeps current + 2 archives.

Before a week is pruned, export **数据备份** if you want a permanent local copy.

## Config & persistence

Edit occupations in [`config/occupations.json`](config/occupations.json), or use **流派配置** on the registration tab.

| Data | Where it lives |
|------|----------------|
| 约战报名 + 历史存档 + 出战名单 | `data/store.json` **or** MongoDB Atlas when `MONGODB_URI` is set |
| 流派配置 names | `config/occupations.json` **or** MongoDB when `MONGODB_URI` is set |
| 流派资料 files / links | [`glossary/`](glossary/) in GitHub (not in the backup DB) |

You can copy one day’s full roster onto another day (with a replace warning).

## MongoDB Atlas (recommended on Render)

Render’s free web service **sleeps after ~15 minutes idle**. The local disk is wiped on sleep/redeploy, so UI edits that only lived in `data/store.json` on the server disappear.

With **MongoDB Atlas** (free tier):

1. Create a free cluster at [https://www.mongodb.com/cloud/atlas](https://www.mongodb.com/cloud/atlas)
2. Database Access → create a user  
3. Network Access → allow `0.0.0.0/0` (or Render’s IPs)  
4. Connect → Drivers → copy the `mongodb+srv://…` URI  
5. In **Render → your service → Environment**, set:
   - `MONGODB_URI` = that connection string  
   - `MONGODB_DB` = `wwm_guild` (optional; this is the default)
6. Redeploy (or save env vars and trigger a deploy)

After that, every UI save writes to Atlas. Refresh and sleep no longer wipe signup/roster/occupation data. The first request with an empty Atlas DB **seeds** from the repo’s `data/store.json` / `config/occupations.json` once.

`render.yaml` already declares `MONGODB_URI` with `sync: false` so you paste the secret in the dashboard.

## 数据备份 (export / import)

备份包含：约战报名（含历史存档）、出战名单、流派配置名列表。不含流派资料里的 PDF / docx / 外链（那些在 [`glossary/`](glossary/)，随 GitHub 部署）。若已配置 `MONGODB_URI`（MongoDB Atlas），报名与出战名单写入云端，Render 休眠 / 重新部署后数据仍在；导出仍可用于手动迁移或本地副本。未配置时仍写本地 [`data/store.json`](data/store.json)，免费实例休眠后可能丢失——部署前后请导出 / 导入。

On the site, open **数据备份** to download/upload that JSON.

## Optional: weekly GitHub snapshot

If you are **not** using Atlas, keep a weekly baseline in git:

1. Live site → **数据备份** → **导出备份**
2. Copy the `store` object into [`data/store.json`](data/store.json)
3. Commit and push:

```bash
git add data/store.json
git commit -m "Weekly data snapshot"
git push
```

With Atlas configured, this weekly git habit is optional (cloud is the source of truth).
