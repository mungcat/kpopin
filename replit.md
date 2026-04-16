# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Validation**: Zod
- **Build**: esbuild (CJS bundle for API server)

## Artifacts

### rhythm-game (BMS.tube — 5/7Key Rhythm Game)
- **Path**: `artifacts/rhythm-game/`
- **URL**: `/` (root)
- **Stack**: React + Vite + Tailwind CSS + Zustand + react-youtube
- **Features**:
  - 5K mode: D, F, Space, J, K
  - 7K mode: S, D, F, Space, J, K, L
  - keyMode stored in gameStore; GameEngine + NoteCanvas use dynamic key codes/colors
  - requestAnimationFrame 60fps note rendering via Canvas
  - Hold notes with duration field, combo ticks per 1/8 beat, early-release miss
  - Perfect/Great/Miss judgment: ±80ms / ±150ms / ±250ms windows
  - YouTube IFrame API integration (video plays in background)
  - Editor mode: keypress recording as JSON chart data, 5K/7K toggle, hold note recording
  - Cyberpunk / dark UI theme, particle VFX, beat grid
  - Result screen with S/A/B/C/D rank + high score system
  - Community chart sharing: publish to API server, load from community tab
  - Chart library: localStorage save/load, URL share encoding
  - Auto-play mode, YouTube Shorts support, clipboard paste URL
  - Vite dev proxy: `/bms-api/` → `http://localhost:8080/api/`

### api-server
- **Path**: `artifacts/api-server/`
- **Stack**: Express 5
- **Routes**: `GET /api/healthz`, `GET /api/charts`, `POST /api/charts`
- **Storage**: In-memory + JSON file at `artifacts/api-server/data/charts.json`
- Community chart publishing backend for BMS.tube

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Chart Data Format (v2)

```json
{
  "version": 2,
  "startOffset": 0,
  "bpm": 130,
  "keyMode": 7,
  "notes": [
    { "time": 2.0, "key": 1 },
    { "time": 2.5, "key": 3, "duration": 0.5 }
  ]
}
```

`key` is 1–7 for 7K (maps to S D F Space J K L), or 1–5 for 5K (maps to D F Space J K).
`duration` in seconds for hold notes. `time` is seconds from video start.

## Share URL Format

`?v=videoId&chart=BASE64` — base64 encodes `{v, vid, title, artist, bpm, offset, km, notes}`.
`?json=URL` — loads chart from external JSON URL.

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
