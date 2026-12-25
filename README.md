# K-pop'in 🎮🎶

**▶ Play now: https://kpopin.fly.dev** — free, no install, right in your browser.

**Follow K-pop'in:** [YouTube](https://www.youtube.com/@play-kpopin) · [Instagram](https://www.instagram.com/play.kpop.in) · [Facebook](https://www.facebook.com/profile.php?id=61594720058730)

**Devlog:** [Rhythm Game Devlog #1 — Why a busy office worker started making a K-pop rhythm game](docs/devlog/01-why-i-started.md)

**Play K-pop right in your browser.** Paste a YouTube MV link, a chart is generated, and you tap along to the beat — no install, no app store.

<p align="center">
  <img src="docs/screenshots/01-home.svg" width="230" alt="Home">
  <img src="docs/screenshots/02-gameplay.svg" width="230" alt="Gameplay">
  <img src="docs/screenshots/03-playlist.svg" width="230" alt="Playlist">
</p>

---

## What it does

### 🎵 Play from a YouTube link
Drop in any K-pop MV and the game plays on top of it. Notes fall down 5 or 7 lanes, judged on timing — PERFECT / GREAT / MISS — with score, combo and rank.

<p align="center">
  <img src="docs/screenshots/02-gameplay.svg" width="300" alt="Gameplay">
</p>

### 🏆 Rankings and weekly missions
Every chart has its own leaderboard (combo + accuracy), plus a weekly ranking and rotating missions for extra points.

<p align="center">
  <img src="docs/screenshots/04-ranking.svg" width="300" alt="Ranking">
</p>

### ✏️ Chart editor in the browser
Edit notes, adjust timing, switch snap grids, copy sections — then publish the chart for everyone. No desktop tool required.

<p align="center">
  <img src="docs/screenshots/06-editor.svg" width="300" alt="Editor">
</p>

### 📚 Playlist, likes and recommendations
Browse by artist, filter by key mode, favorite songs, and recommend a chart once per day. Weekly picks highlight what people are playing.

<p align="center">
  <img src="docs/screenshots/03-playlist.svg" width="300" alt="Playlist">
  <img src="docs/screenshots/05-making.svg" width="300" alt="Making">
</p>

### 🔐 Beta gate
Browsing and playing are open to everyone. Editing and publishing require an invite code, so the chart pool stays curated.

---

## Tech stack

- **Frontend** — React + TypeScript + Vite + Tailwind CSS (`artifacts/rhythm-game`)
- **Backend** — Express + TypeScript, also serves the built frontend (`artifacts/api-server`)
- **Database** — SQLite (`data/bms.db`), single-instance by design
- **Monorepo** — pnpm workspaces, shared types in `lib/` and `shared/`

```
artifacts/
  rhythm-game/    # Vite SPA (game, editor, playlist, ranking)
  api-server/     # REST API + static hosting
lib/, shared/     # shared code and types
scripts/          # build, backup and ops helpers
data/             # runtime data (git-ignored)
docs/screenshots/ # images used in this README
```

## Getting started

**Requirements:** Node.js 20+, pnpm 9+

```bash
pnpm install

# build the frontend (outputs dist/public)
pnpm --filter @workspace/rhythm-game run build

# build and run the API server (serves the frontend too)
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/api-server run start
```

Open <http://localhost:8080>.

For frontend-only development with hot reload:

```bash
pnpm --filter @workspace/rhythm-game run dev
```

## Configuration

Copy `.env.example` to `.env` (never commit `.env`):

| Variable | Description |
| --- | --- |
| `PORT` | Server port (default `8080`) |
| `HOST` | Bind address. Default `127.0.0.1` (tunnel-only); use `0.0.0.0` to expose on the LAN |
| `DB_PATH` | Path to the SQLite file, e.g. `data/bms.db` |
| `BETA_INVITE_CODE` | Invite code(s) for editing/publishing, comma-separated |
| `BETA_SUBMIT_CODES` | Optional extra list of codes |
| `BETA_FAIL_CLOSED` | `1` = refuse every write when no invite code is configured (fail-closed) |
| `MANAGE_REQUIRE_KEY` | `1` = the manage API also requires the secret key (no keyless access) |
| `TRUST_PROXY` | Proxy trust for client IPs. Default `loopback` (Tailscale Funnel) |

## Data and storage

`data/` is runtime data and is **not** tracked by git:

- `data/bms.db` — charts, plays, likes, recommendations
- `data/pub/autochart/*.json` — published chart JSON
- `data/unreleased_manage.json` — pre-release chart list

Back it up with `node scripts/backup-db.mjs` before moving hosts.

## Deployment notes

- The frontend is served by the API server on **one port** — deploy it as a single service.
- SQLite means **one instance with a persistent disk**. No autoscaling, no ephemeral filesystems.
- Put HTTPS and a domain in front of it (reverse proxy, or a tunnel such as Tailscale Funnel).
- If the public origin changes, invite links and share links must be regenerated.

## License

[MIT](LICENSE) © 2026 jongho shin

## Disclaimer

K-pop'in is an unofficial fan project and is not affiliated with any agency or artist.
Videos are played via the YouTube embed; all rights to the songs and videos belong to their respective owners.
