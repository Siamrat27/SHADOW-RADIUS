# SHADOW-RADIUS

2D top-down endless survival shooter on the web. Survive the horde in the dark, earn EXP, pick upgrades, and climb the leaderboard.

## Controls
- **WASD / Arrow keys** — move (8 directions)
- **Hold left click** — shoot toward the cursor
- **Shift** — dash 1.5 tiles (1.5 s cooldown)
- **E** — Rail Cannon: heavy shot (5× ATK) that pierces every monster (15 s cooldown)
- **Esc / P** — pause
- **1 / 2 / 3** — pick an upgrade on level up

## Stack
- Vite + TypeScript + HTML5 Canvas (no engine)
- Supabase (Postgres RPC functions, tables prefixed `sr_`) for accounts and leaderboard
- Guest mode keeps data in memory only

## Development
```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # outputs dist/
```

## Database setup
Run [`supabase/migrations/001_shadow_radius_init.sql`](supabase/migrations/001_shadow_radius_init.sql) once in the Supabase SQL Editor.
Optional env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` (publishable key).

## Tuning
Monster stats, spawn unlocks and difficulty live in [`src/game/config.ts`](src/game/config.ts); upgrades in [`src/game/upgrades.ts`](src/game/upgrades.ts).
