# Where Winds Meet — Guild War

Interactive signup sheet and battle roster for weekend guild wars (Saturday & Sunday 19:30 UK).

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
3. **流派资料** — Tips archive from [`glossary/`](glossary/). Per-occupation folders hold PDFs/images and/or a `links.json` for external URLs. See [`glossary/README.md`](glossary/README.md).

## Weekly rollover

At **Sunday 22:00 UK**, both tabs roll to the next war weekend:

- 约战报名 is archived and starts empty for the new week
- 出战名单 “本周” jumps to the next Sat/Sun (past rosters stay under 历史存档)

## Config

Edit occupations in [`config/occupations.json`](config/occupations.json), or use **流派配置** on the registration tab.

Runtime data is stored in [`data/store.json`](data/store.json) on every change (signup + roster). Past signup weeks live in `registrationArchives`; past rosters stay keyed by date under **历史存档**. You can copy one day’s full sheet onto another day (with a replace warning).
