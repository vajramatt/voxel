# Voxel → Godot rebuild: vision and Project 1 (foundation and terrain)

Date: 2026-12-10 · Status: draft for review

## Intent

Turn the current three.js voxel flight toy into a good-looking, semi-realistic
attack-helicopter game you sit down with for a casual half hour of fun. The
blocky Minecraft look goes; the world becomes a believable modern Eastern
European landscape. It ships as downloadable Mac and Windows apps.

## What a session is like (decided)

- **Free flight with optional work.** Take off, fly anywhere, enjoy the view.
  The radio makes close-air-support calls ("armour moving on the village by the
  river"). Answer them or ignore them. Each call is a short self-contained fight
  that ends with radio confirmation (battle damage assessment).
- **Forgiving danger.** Enemies fire back. Damage shows as smoke and a shaky
  aircraft. Being shot down puts you back at a base after a few seconds. No game
  over, no saves, no unlocks.
- **Day–night and weather** change during a session: dawn mist, rain, wind, dusk.
- **Third-person view** of the helicopter is available as well as the cockpit.

## Goals

- Semi-realistic look ("option D", picked from four style mockups: smooth
  voxel, low-poly, toon, semi-realistic). What D means: strong aerial
  perspective, with distant ridges fading in layers toward a warm, pale haze;
  muted, slightly desaturated earth tones (olive greens, grey-browns, no
  saturated primaries); forest that reads as dense, continuous canopy from
  altitude, not individual trees; a soft overall grade, as if seen through a
  little atmosphere. Military-sim realism in spirit, tuned for beauty rather than
  grimness.
- A fictional country inspired by modern Eastern Europe: rolling plains,
  patchwork farm fields, dirt roads with tree lines, birch and pine forest,
  river valleys and ravines, villages along roads, towns and cities with
  apartment blocks, churches, farm complexes and silos.
- Towns that work at every distance: readable from altitude, detailed enough to
  fly low between buildings, and later, places for street fighting.
- **A new random country every launch.** The seed is shown, so a good map can be
  replayed.

## Non-goals

- A hard flight sim or a campaign. No progression systems.
- Web or browser builds. The three.js version stays as the web version, frozen at
  tag `v0.3-threejs`.
- Multiplayer.
- Caves, overhangs, digging (the reason Voxel Tools was rejected).

## Anti-goals (failure even if it technically works)

- Set in the real Ukraine, or with real place names or real factions. The
  setting is fictional on purpose.
- Stutters or frame drops on the minimum machine. This look only works if it runs
  smoothly.
- A mismatched art mix (realistic terrain with toy-like models).
- Long or fiddly setup before you can fly.

## Constraints

- **Engine:** Godot 4.7.2 stable (installed at `/Applications/Godot.app`, on
  PATH as `godot`). GDScript. Forward+ renderer.
- **Minimum machine:** Apple M5 MacBook Pro. Design for high quality from the
  start: SDFGI, volumetric fog, long view distance, near-native Retina
  resolution, 60 fps sustained through a 20-minute flight. Windows equivalent: a
  solid recent gaming GPU.
- **Platforms:** macOS and Windows desktop exports.
- **Licensing:** the repo is Apache-2.0 (author Matthew Williamson). Prefer CC0
  assets (Poly Haven, ambientCG). Buying a few realistic model packs is
  expected; licences must allow redistribution inside a shipped game.
- **Plugins first:** use existing Godot plugins where they fit.
- **Private repo** (`voxel-godot`). Paid assets may live in it, but large binary
  assets go through Git LFS. Check each pack's licence for shipping inside a
  game build.
- **Testing machines:** development on an M4 Pro (64 GB). Performance sign-off
  on an M5 MacBook Pro from the owner's set of MacBook Pros. Windows checks on
  Connor's Windows machines.

## Approaches considered for terrain (Project 1's key decision)

| | Approach | Trade-off |
|---|---|---|
| **A. Picked** | **Terrain3D** (heightmap, GDExtension) | Built for realistic outdoor landscapes: clipmap LOD and long view, slope/height texturing, built-in foliage instancer, dynamic collision near the player. Craters are height dents plus decals, not true holes. Finite map. Asset library lists 4.5–4.8+; the project's own notes confirm up to 4.6, so 4.7.2 must be verified first. |
| B | Voxel Tools (Zylann) smooth voxels | True 3D craters, infinite streaming. Official build is an engine module (custom Godot build), GDExtension still rough, realistic texturing, roads and towns harder, heavier on memory. Its strengths don't matter on plains. |
| C | Custom heightmap mesher | Full control, weeks of work to reach A's baseline. Dropped. |

Chosen: **A**. The setting is flat to rolling farmland and towns, which is
exactly Terrain3D's target, and craters still read well as dents, scorch and
debris.

## The whole programme (ordered; each gets its own design pass)

1. **Foundation and terrain.** This document.
2. **Sky, day–night and weather.** Sky3D (Tokisan) if it supports 4.7, plus GPU
   particle rain, wind sway in foliage shaders, fog volumes.
3. **Settlements.** Generated road network, village and town layouts, modular
   building kits. Towns you can see and fly through first; street fighting comes
   after step 5.
4. **Helicopter.** Exterior model, third-person camera, damage states.
5. **Port the existing features.** Cockpit, HUD, weapons, radio, audio
   (recorded loops plus a generator for the rotor; OS TTS for radio voices).
6. **Realistic troopers and vehicles.** AI that moves along roads and streets.
7. **Release builds.** Mac and Windows exports, signing, itch.io.

## Project 1: foundation and terrain

### Scope

1. **Freeze the web version first.** In `voxel`, commit all current uncommitted
   v3 work as-is to `main`, tag it `v0.3-threejs`, and push the commit and tag
   (approved by the owner).
2. **New private repo `~/code/voxel-godot`**, set up per `~/code/AGENTS.md`
   (git, `.gitignore`, Git LFS, `AGENTS.md`, `CLAUDE.md`, private GitHub remote,
   Apache-2.0 + NOTICE), and a row in the `~/code/AGENTS.md` project table.
3. **Terrain3D compatibility check on Godot 4.7.2.** Install from the Asset
   Library or GitHub releases. If it fails, stop and report; do not fall back
   silently. Also produce an early Windows export, for Connor to confirm that
   Terrain3D (a native extension) loads on Windows too.
4. **Random country generator** run at launch from a seed:
   - Heightmap: mostly rolling plains, river valleys, ravines (balkas), low hills.
     Nothing alpine.
   - At least one river carved into the terrain, with water.
   - Ground texturing through Terrain3D's control map: field patchwork
     (ploughed, wheat, green, fallow), grass, dirt, forest floor, riverbank mud.
     Realistic CC0 PBR textures.
   - Forest masks feeding Terrain3D's foliage instancer: birch and pine stands,
     tree lines along field edges. Grass near the camera.
   - **Settlement and road layout as data**, generated before fields and forest:
     town and village sites, a road graph between them, and flattened plots.
     Fields, forest and tree lines respect that layout. Project 1 draws it only as
     dirt-road texturing and debug markers. Project 3 fills in buildings without
     rewriting the generator. Density for a 16 km map (builder's call, tune by
     eye): 1–2 towns, 15–25 villages, roughly one every 3–5 km, most along roads
     and rivers.
   - Seed shown on screen, and a way to start with a chosen seed.
5. **Minimal flight** to judge the terrain: port the feel of `src/flight.ts`
   (drag, banking, altitude hold, soft terrain clearance). Cockpit camera only. No
   HUD or weapons yet.
6. **Placeholder sky and lighting** good enough to judge the look: sun,
   atmospheric haze or aerial perspective, SDFGI, volumetric fog on.
7. **Crater test.** A debug key lowers a crater-shaped dent into the heightmap at
   runtime, with a scorch decal. It proves runtime height editing and
   collision updates.
8. **Performance test.** An automated 20-minute flight path (low over forest,
   along the river, high cruise) with a logging harness for frame times, memory
   and generation time. It's a real deliverable so it can be re-run after every
   later project. Plus a manual flight by a person, to judge the feel.
   - **Pass bar:** average ≥ 60 fps, 1% lows ≥ 50 fps, no single frame over
     50 ms after load.
   - **When quality and frame rate conflict, smoothness wins.** Upscaling (FSR 2,
     or MetalFX if Godot offers it) is allowed. SDFGI may be swapped for
     something cheaper if it's the bottleneck. View distance and foliage density
     are the next knobs. The 16 → 8 km fallback is triggered by generation time
     or memory, not frame rate.

### Done when

- Terrain3D runs on Godot 4.7.2 on macOS.
- A fresh, believable Eastern European countryside generates from a random seed,
  and the same seed reproduces the same map.
- Flying low and high looks like option D: hazy distance, dense forest, real
  field textures. No visible tiling or LOD popping.
- The crater test works without a hitch.
- The M5 holds 60 fps through 20 minutes, and memory and generation time are
  recorded.

### Targets to prove (builder may adjust with evidence)

- Map size: **16 × 16 km**. If generation time or memory is bad, fall back to
  8 × 8 km and report the numbers.
- Generation: **under ~20 s** on the M5 with a loading screen. Heavy per-pixel
  work likely belongs in compute shaders (`RenderingDevice`) or a GDExtension,
  not GDScript loops.

### Left to the builder

- Terrain3D vertex spacing, region size, and texture and foliage settings.
- Noise design and river algorithm.
- Which CC0 textures and placeholder tree models to use.
- Project folder layout and scene structure.
- Whether generation runs on GPU compute, in threads, or both.
