# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Artifacts

### rhythm-game (7Key Rhythm Game - KEYBEAT)
- **Path**: `artifacts/rhythm-game/`
- **URL**: `/` (root)
- **Stack**: React + Vite + Tailwind CSS + Zustand + react-youtube
- **Features**:
  - 7-key layout: S, D, F, Space, J, K, L
  - requestAnimationFrame 60fps note rendering via Canvas
  - Perfect/Great/Miss judgment with ±80ms / ±150ms windows
  - YouTube IFrame API integration (video plays in background)
  - Editor mode: records keypress times as JSON chart data
  - Cyberpunk / dark UI theme
  - Result screen with S/A/B/C/D rank

### api-server
- **Path**: `artifacts/api-server/`
- **URL**: `/api`
- Express 5 backend with health endpoint

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Chart Data Format

```json
[
  { "time": 2.0, "key": 1 },
  { "time": 2.5, "key": 3 }
]
```

`key` is 1-7 (maps to S D F Space J K L), `time` is seconds from video start.

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
