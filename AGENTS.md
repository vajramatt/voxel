# AGENTS.md — voxel

> Inherits from ~/code/AGENTS.md — read the root file for shared conventions.

## Before You Start
`git fetch && git status -sb` — pull `--ff-only` if behind and clean; ask if diverged/dirty.

## What This Project Is
A peaceful browser-based voxel flying game. No goals, no fail states: free flight
over procedurally generated mountains, jungles, lakes, and a golden-hour sky,
with ambient synthesized sound.

## Stack
- three.js + TypeScript + Vite (matches `mindtempleapp` conventions).
- `simplex-noise` for terrain; WebAudio for sound (no audio assets).

## Key Files
- `src/constants.ts` — world constants (chunk size, sea level, view radius, biome lines).
- `src/terrain.ts` — noise-driven heightfield + biome rules + spawn finder.
- `src/chunk.ts` — builds a 32×32 chunk as an InstancedMesh of exposed blocks + water plane.
- `src/world.ts` — streams chunks around the camera with a per-frame time budget.
- `src/sky.ts` — gradient sky dome shader, lights, fog, drifting voxel clouds.
- `src/flight.ts` — pointer-lock mouse-look, WASD + Space/Shift flight, soft terrain clamp.
- `src/audio.ts` — procedural drone/wind/chimes; M toggles mute.
- `src/main.ts` — wiring and animation loop.

## Secrets
None. Purely static frontend.

## Current State
v1 complete: infinite streaming world, five biomes, calm flight, ambient audio.

## Commands
```bash
npm install
npm run dev        # dev server
npm run build      # production build
npm run preview    # preview production build
npm run typecheck  # tsc --noEmit
```