# AGENTS.md — voxel

> Inherits from ~/code/AGENTS.md — read the root file for shared conventions.

## Before You Start
`git fetch && git status -sb` — pull `--ff-only` if behind and clean; ask if diverged/dirty.

## What This Project Is
A peaceful browser-based voxel flying game from the seat of an attack helicopter.
No goals, no fail states: free flight over procedurally generated mountains,
jungles, lakes, and a golden-hour sky, with a phosphor-green cockpit HUD, a
3D helicopter cockpit, and ambient synthesized sound.

## Stack
- three.js + TypeScript + Vite (matches `mindtempleapp` conventions).
- `simplex-noise` for terrain; WebAudio for sound (no audio assets).

## Key Files
- `src/constants.ts` — world constants (voxel size, chunk size, sea level, view radius, biome lines).
  All in world units except `CHUNK` (blocks). `VOXEL` sets block edge length (0.5).
- `src/terrain.ts` — noise-driven heightfield + biome rules + spawn finder. `heightAt` is world
  units; `blockHeightAt` is block coords/counts.
- `src/chunk.ts` — builds a 32×32-unit chunk as one face-culled mesh (exposed block faces only,
  vertex colors) + water plane.
- `src/world.ts` — streams chunks around the camera with a per-frame time budget.
- `src/sky.ts` — gradient sky dome shader, lights, fog, drifting voxel clouds.
- `src/flight.ts` — pointer-lock mouse-look, WASD + Space/Shift flight, gentle bank into
  strafes, hover bob, soft terrain clamp; exposes `hudState` for the HUD.
- `src/cockpit.ts` — 3D helicopter interior parented to the camera: canopy frame, instrument
  panel with animated canvas screens, cyclic/collective that track the controls, rotor shake.
- `src/cockpitHud.ts` — phosphor-green canvas HUD: heading tape, bank-rotating pitch ladder,
  speed/altitude tapes, crosshair, flight-path marker.
- `src/audio.ts` — procedural drone/wind/chimes plus a rotor thump that swells with airspeed;
  M toggles mute.
- `src/hud.ts` — fades the region name in and out as the biome underneath changes.
- `src/targets.ts` — ground targets: friendly and hostile troopers, huts, vehicles;
  faction tints, hp, damage, death animation; exposes the `onKill` callback.
- `src/weapons.ts` — chin gun (tracers, magazine, reload) and rockets (gravity arc,
  splash); muzzle audio via `audio.ts`.
- `src/radio.ts` — Marine radio chatter: Web Audio static bursts, squelch beeps, and
  a hiss bed under Web Speech voices. Ambient CAS calls every 15–30 s, fire
  reactions, and BDA on enemy kills; only one voice is ever on the net.
- `src/main.ts` — wiring and animation loop.

## Secrets
None. Purely static frontend.

## Current State
v3 in progress: gunship fire-support pass — chin gun and rockets, ground targets
(friendly and aggressor), radar scope, and Marine radio chatter built entirely
from Web Audio + Web Speech (no audio files). Next: destructible terrain (rocket
craters, felled trees) and ground threats (missile batteries, tanks).

## Commands
```bash
npm install
npm run dev        # dev server
npm run build      # production build
npm run preview    # preview production build
npm run typecheck  # tsc --noEmit
```