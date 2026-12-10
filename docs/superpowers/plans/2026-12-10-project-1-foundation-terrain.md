# Project 1: Foundation and Terrain Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new private Godot 4.7.2 project that generates a random, believable Eastern European countryside on Terrain3D from a seed, lets you fly over it with the old game's feel, carves a test crater, and proves 60 fps over a 20-minute logged flight.

**Architecture:** Generation is a pipeline of small pure stages that fill one `CountryData` object. GPU compute shaders do the per-pixel height work at two resolutions: coarse (8 m cells) for planning, full (2 m vertex spacing) for the final terrain. GDScript does the planning work on the coarse grid: rivers, settlement and road layout, land cover. A builder feeds the result into Terrain3D (height, control map, foliage instancer). Flight is a plain node with a pure `step()` so it can be unit-tested headless.

**Tech Stack:** Godot 4.7.2 (Forward+), GDScript, Terrain3D (TokisanGames, GDExtension), GUT (Godot Unit Test) 9.x, GLSL compute shaders via `RenderingDevice`, Git LFS, CC0 textures (ambientCG / Poly Haven).

**Spec:** `docs/superpowers/specs/2026-12-10-godot-rebuild-design.md` (in the `voxel` repo; copy it into `voxel-godot/docs/` in Task 2).

## Global Constraints

- Engine: Godot 4.7.2 stable, `godot` on PATH (`/opt/homebrew/bin/godot`). GDScript only. Forward+ renderer.
- Platforms: macOS and Windows desktop exports. No web export.
- Repo: `~/code/voxel-godot`, **private** GitHub repo, Apache-2.0 + NOTICE naming **Matthew Williamson**. Source header: `# Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0`.
- Large binaries (textures, models, `.exr`, `.png` > 1 MB) via Git LFS.
- Assets: CC0 preferred. Any paid asset licence must allow shipping inside a game build.
- Setting: a **fictional** Eastern European country. No real place names or factions anywhere: code, UI, file names.
- Map: 16 × 16 km target; 8 × 8 km fallback is triggered **only** by generation time or memory.
- Generation: under ~20 s on the M5, behind a loading screen.
- Same seed → identical map. Seed shown on screen; a chosen seed can be entered.
- Performance pass bar (M5 MacBook Pro, 20-minute flight): average ≥ 60 fps, 1% lows ≥ 50 fps, no frame > 50 ms after load. Smoothness beats visual quality; upscaling allowed; SDFGI may be swapped if it's the bottleneck.
- Look: "option D" as described in the spec's Goals section (aerial perspective, muted earth tones, dense canopy).
- Conventional Commits. `~/code/AGENTS.md` conventions apply.

## Review Focus

1. **Seed text that isn't a number** (empty, letters, negative, longer than an int): the game must still start; the same text must give the same map; empty means random. Test in Task 4.
2. **Flying to the edge of the map:** you must never fly off the terrain into void. A soft push back inside a 1 km margin. Test in Task 10.
3. **A crater at the map edge, in the river, or in a village:** no crash, no out-of-bounds writes, edits clipped to the map. Test in Task 12.
4. **No GPU compute device** (e.g. a headless run, an old driver): generation must fail with a readable message on the loading screen, not hang or crash. Test in Task 5.
5. **Rerunning generation in one session** (new seed from the title screen): no leaked GPU resources and no stale terrain or foliage from the last map. Test in Task 11.

---

## File Structure (`~/code/voxel-godot`)

```
project.godot
export_presets.cfg                 # macOS + Windows presets (Task 3)
addons/terrain_3d/                 # Terrain3D (Task 3)
addons/gut/                        # GUT (Task 2)
assets/textures/ground/            # CC0 PBR sets, LFS (Task 9)
assets/foliage/                    # placeholder birch/pine/grass, LFS (Task 9)
src/gen/seed_util.gd               # seed text → int (Task 4)
src/gen/country_data.gd            # CountryData + Settlement + RoadEdge (Task 4)
src/gen/gpu_height.gd              # RenderingDevice wrapper (Task 5)
src/gen/shaders/height_base.glsl   # base height compute shader (Task 5)
src/gen/shaders/height_final.glsl  # carve rivers + flatten plots (Task 9)
src/gen/shaders/control.glsl       # ground classes → Terrain3D control (Task 9)
src/gen/rivers.gd                  # river tracing on coarse grid (Task 6)
src/gen/layout.gd                  # settlements, roads, plots (Task 7)
src/gen/landcover.gd               # ground classes + forest density (Task 8)
src/gen/country_gen.gd             # orchestrates the stages (Task 9)
src/world/terrain_builder.gd       # CountryData → Terrain3D (Task 9)
src/world/crater.gd                # runtime height dent + decal (Task 12)
src/flight/flight.gd               # flight model (Task 10)
src/ui/title.tscn / title.gd       # seed field + Fly (Task 11)
src/ui/loading.tscn / loading.gd   # progress + errors (Task 11)
src/main.tscn / main.gd            # world scene wiring (Task 11)
src/env/world_env.tres             # sky, haze, SDFGI, volumetric fog (Task 11)
src/perf/perf_stats.gd             # frame-time summary (Task 13)
src/perf/perf_flight.gd            # scripted 20-min path + CSV logger (Task 13)
test/unit/…                        # headless GUT tests
test/gpu/…                         # GUT tests that need a GPU (windowed run)
```

Test commands used throughout:
- Headless unit tests: `godot --headless --path . -s addons/gut/gut_cmdln.gd -gdir=res://test/unit -ginclude_subdirs -gexit`
- GPU tests (opens a window): `godot --path . -s addons/gut/gut_cmdln.gd -gdir=res://test/gpu -gexit`

---

### Task 1: Freeze the three.js version

**Files:** the `~/code/voxel` repo (all current uncommitted changes, plus `.gitignore` and `docs/superpowers/`).

- [ ] **Step 1:** In `~/code/voxel`, run `git fetch && git status -sb`. Expected: on `main`, not behind `origin/main`. If behind or diverged, stop and ask.
- [ ] **Step 2:** `npm run typecheck`. Expected: exits 0. If it fails, commit anyway (the owner approved freezing as-is), but put "typecheck failing" in the commit body.
- [ ] **Step 3:** Check `git status` for stray `.env*`, `.dev.vars*`, `*.pem`. Expected: none.
- [ ] **Step 4:** Commit and tag:

```bash
git add -A
git commit -m "feat: v3 gunship pass — weapons, targets, radio, cockpit (frozen three.js version)"
git tag -a v0.3-threejs -m "Final three.js version before the Godot rebuild"
git push origin main --follow-tags
```

Expected: the push succeeds; `git ls-remote --tags origin v0.3-threejs` shows the tag.

---

### Task 2: Scaffold `voxel-godot`

**Files:**
- Create: `~/code/voxel-godot/{project.godot,.gitignore,.gitattributes,AGENTS.md,CLAUDE.md,LICENSE,NOTICE,README.md}`
- Create: `docs/specs/2026-12-10-godot-rebuild-design.md` (copied from `voxel`), `docs/plans/` (copy of this plan)
- Create: `addons/gut/` (GUT 9.x from the Asset Library or GitHub release)
- Create: `test/unit/test_smoke.gd`
- Modify: `~/code/AGENTS.md` (add a Project Summaries row)

**Interfaces:**
- Produces: the two test commands above work.

- [ ] **Step 1:** `mkdir ~/code/voxel-godot && cd ~/code/voxel-godot && git init && git lfs install`. Create `project.godot` with `godot --headless --path . --quit` after writing a minimal `project.godot` (name "Voxel", `config/features=PackedStringArray("4.7", "Forward Plus")`).
- [ ] **Step 2:** `.gitignore`: `.godot/`, `*.import` is **not** ignored (Godot 4 needs it), `export/`, `.env*`, `.dev.vars*`, `.DS_Store`, `/user/`. `.gitattributes`: LFS for `*.png *.jpg *.exr *.glb *.gltf *.bin *.res *.wav *.ogg`.
- [ ] **Step 3:** LICENSE (Apache-2.0 full text), NOTICE (`Voxel\nCopyright 2026 Matthew Williamson`), README (one paragraph). `AGENTS.md` from the `~/code/AGENTS.md` template, filled in: stack, key files (the File Structure above), no secrets, Current State "Project 1 in progress", the two test commands. `CLAUDE.md` = `@AGENTS.md` plus the note "GPU tests need a windowed run; never run them with --headless".
- [ ] **Step 4:** Install GUT into `addons/gut/`, enable it in `project.godot`.
- [ ] **Step 5: Write the failing smoke test** `test/unit/test_smoke.gd`:

```gdscript
extends GutTest
func test_engine_version():
    assert_eq(Engine.get_version_info().major, 4)
    assert_eq(Engine.get_version_info().minor, 7)
func test_fails_first():
    assert_true(false, "delete me once the runner works")
```

- [ ] **Step 6:** Run the headless unit command. Expected: 1 pass, 1 fail. Delete `test_fails_first`, rerun. Expected: all pass, exit 0.
- [ ] **Step 7:** Add the row to `~/code/AGENTS.md`: `| voxel-godot | Godot 4.7 + GDScript + Terrain3D (private) | Semi-realistic helicopter game; Godot rebuild of voxel |`.
- [ ] **Step 8:** Commit, create the private repo, push:

```bash
git add -A && git commit -m "chore: scaffold Godot 4.7 project with GUT"
gh repo create vajramatt/voxel-godot --private --source . --push
```

Expected: `gh repo view vajramatt/voxel-godot --json visibility -q .visibility` prints `PRIVATE`.

---

### Task 3: Terrain3D compatibility gate + Windows export

**Files:**
- Create: `addons/terrain_3d/` (latest Terrain3D release that lists Godot 4.7 support)
- Create: `test/gpu/test_terrain3d_smoke.gd`
- Create: `export_presets.cfg` (presets "macOS" and "Windows Desktop")

**Interfaces:**
- Produces: a confirmed Terrain3D API for 4.7.2. Record the exact version and any API differences from the names used in this plan in `AGENTS.md` → "Terrain3D notes". Later tasks call Terrain3D via: `Terrain3D.data.import_images(images: Array[Image], global_position: Vector3, offset: float, scale: float)`, `Terrain3D.data.get_height(global_position: Vector3) -> float`, `Terrain3D.data.set_height(global_position: Vector3, height: float)`, `Terrain3D.data.update_maps(map_type)`, `Terrain3D.instancer.add_transforms(mesh_id: int, xforms: Array[Transform3D])`, `Terrain3D.collision.mode`. If the installed version names these differently, record the real names and use them.

- [ ] **Step 1:** Install Terrain3D into `addons/terrain_3d/`. Enable it. Open the project once in the editor (`godot --path . -e`), then quit. Expected: no "Can't open dynamic library" or GDExtension errors in the output.
- [ ] **Step 2: Write the failing GPU test** `test/gpu/test_terrain3d_smoke.gd`:

```gdscript
extends GutTest
func test_import_and_sample_height():
    var t := Terrain3D.new()
    t.vertex_spacing = 2.0
    add_child_autofree(t)
    var img := Image.create_empty(1024, 1024, false, Image.FORMAT_RF)
    img.fill(Color(37.5, 0, 0))
    t.data.import_images([img, null, null], Vector3.ZERO, 0.0, 1.0)
    assert_almost_eq(t.data.get_height(Vector3(500, 0, 500)), 37.5, 0.01)
func test_runtime_set_height():
    var t := Terrain3D.new()
    t.vertex_spacing = 2.0
    add_child_autofree(t)
    var img := Image.create_empty(1024, 1024, false, Image.FORMAT_RF)
    img.fill(Color(37.5, 0, 0))
    t.data.import_images([img, null, null], Vector3.ZERO, 0.0, 1.0)
    t.data.set_height(Vector3(600, 0, 600), 10.0)
    t.data.update_maps(Terrain3DRegion.TYPE_HEIGHT)
    assert_almost_eq(t.data.get_height(Vector3(600, 0, 600)), 10.0, 0.01)
```

- [ ] **Step 3:** Run the GPU command. Expected: FAIL only if the API differs. Fix names per Interfaces until it passes.
- [ ] **Step 4: Gate.** If Terrain3D won't load on 4.7.2, or these tests can't pass, **stop the plan** and report to the owner with the error output. Don't switch terrain systems without them.
- [ ] **Step 5:** Install export templates for 4.7.2 (Editor → Manage Export Templates, or download the `.tpz` and extract to `~/Library/Application Support/Godot/export_templates/4.7.2.stable/`). Create both presets; Windows: embed PCK, x86_64. Export a tiny scene with a Terrain3D and a camera: `godot --headless --path . --export-release "Windows Desktop" export/win/voxel.exe`. Expected: the exe plus the Terrain3D `.dll` next to it.
- [ ] **Step 6:** Zip `export/win/` and hand it to Connor with "launch it; tell me if you see grey ground or an error". Record the result in `AGENTS.md`. Don't block later tasks on his answer.
- [ ] **Step 7:** Commit: `feat: add Terrain3D and export presets; verify on Godot 4.7.2`.

---

### Task 4: Seeds and `CountryData`

**Files:**
- Create: `src/gen/seed_util.gd`, `src/gen/country_data.gd`
- Test: `test/unit/test_seed_util.gd`, `test/unit/test_country_data.gd`

**Interfaces:**
- Produces:
  - `class_name SeedUtil` → `static func from_text(text: String) -> int` (empty → random positive int; valid int string → that int's absolute value; anything else → `abs(text.strip_edges().hash())`). `static func to_display(seed: int) -> String` (decimal).
  - `class_name CountryData extends RefCounted` with fields: `seed: int`, `size_m: int`, `coarse_cell_m := 8.0`, `vertex_spacing := 2.0`, `coarse_res: int` (= `size_m / coarse_cell_m`), `full_res: int` (= `size_m / vertex_spacing`), `coarse_height: Image` (FORMAT_RF, metres), `river_mask: Image` (FORMAT_R8, coarse), `plot_mask: Image` (FORMAT_R8, coarse: 255 = flatten), `plot_height: Image` (FORMAT_RF, coarse: target height for flattened cells), `ground: Image` (FORMAT_R8, coarse: ground class id), `forest: Image` (FORMAT_R8, coarse: 0–255 density), `settlements: Array[Settlement]`, `roads: Array[RoadEdge]`, `full_height: Image` (FORMAT_RF, full res), `full_control: Image` (FORMAT_RF, full res; Terrain3D encoding).
  - `func _init(seed: int, size_m: int)`.
  - `func coarse_height_at(x_m: float, z_m: float) -> float`: bilinear on `coarse_height`, clamped to the map.
  - `func to_cell(p: Vector2) -> Vector2i` / `func to_world(c: Vector2i) -> Vector2` (cell centre, metres). The map spans `[0, size_m)` on x and z.
  - `func fingerprint() -> int`: hash of all coarse images' bytes plus settlement positions. Used for determinism tests.
  - `class_name Settlement extends RefCounted`: `pos: Vector2` (metres), `radius_m: float`, `kind: StringName` (`&"town"` or `&"village"`).
  - `class_name RoadEdge extends RefCounted`: `a: int`, `b: int` (settlement indices), `points: PackedVector2Array` (metres, polyline).

- [ ] **Step 1: Write failing tests.** `test_seed_util.gd`: `from_text("1234") == 1234`; `from_text("-77") == 77`; `from_text("birch") == from_text(" birch ")`; `from_text("birch") >= 0`; `from_text("99999999999999999999")` returns an int ≥ 0 without error; `from_text("") > 0`, and two empty calls differ (retry once on collision). `test_country_data.gd`: `CountryData.new(1, 16384)` has `coarse_res == 2048` and `full_res == 8192`; a filled `coarse_height` of 50.0 gives `coarse_height_at(100, 100) == 50.0`; `coarse_height_at(-500, 99999)` returns the clamped edge value; `to_world(to_cell(Vector2(1000, 2000)))` is within 4 m of the input.
- [ ] **Step 2:** Run the headless command. Expected: FAIL (classes missing).
- [ ] **Step 3:** Implement both files per Interfaces.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: seed parsing and CountryData container`.

---

### Task 5: GPU base heightfield

**Files:**
- Create: `src/gen/gpu_height.gd`, `src/gen/shaders/height_base.glsl`
- Test: `test/gpu/test_gpu_height.gd`, `test/unit/test_gpu_height_headless.gd`

**Interfaces:**
- Consumes: `CountryData`.
- Produces: `class_name GpuHeight extends RefCounted`
  - `static func create() -> GpuHeight` returns `null` when `RenderingServer.create_local_rendering_device()` returns `null`.
  - `func base_height(seed: int, size_m: int, res: int) -> Image` (FORMAT_RF, metres). The same `seed` and `size_m` at different `res` samples the same continuous function, so coarse and full agree.
  - `func free_resources() -> void` frees every RID it made.
  - `const ERR_NO_GPU := "This computer's graphics driver doesn't support GPU compute. Voxel needs a Metal (Mac) or Vulkan/D3D12 (Windows) GPU."`

**Terrain character** (the shader's job; pins the look): domain-warped fBm simplex in GLSL, seed as an offset.
- Broad rolling plains: most ground within ±30 m of the map median, elevations around 100–220 m.
- A few low hill bands up to +80 m.
- Ravine (balka) noise: thin, steep-sided cuts 5–20 m deep, following ridged noise.
- No alpine peaks: max − min < 250 m.
- Edges ease toward the median over the outer 1 km, so the map edge reads as more plain under haze.

- [ ] **Step 1: Write failing tests.** GPU: `base_height(7, 16384, 512)` returns an image of 512×512; statistics: at least 90 % of samples within 60 m of the median; max − min < 250; the same call twice is byte-identical; seed 8 differs from seed 7; coarse (512) vs a 2048 sample at the same world points differ by < 0.5 m on average. Headless (`test_gpu_height_headless.gd`): under `--headless`, `GpuHeight.create()` returns `null`, and `ERR_NO_GPU` is a non-empty string.
- [ ] **Step 2:** Run both commands. Expected: FAIL.
- [ ] **Step 3:** Implement the shader (local size 8×8, one invocation per pixel, writes a float storage buffer) and the wrapper (upload params as a uniform buffer: seed, size_m, res; dispatch `ceil(res/8)²`; read back into `Image.create_from_data(res, res, false, FORMAT_RF, bytes)`).
- [ ] **Step 4:** Run both. Expected: PASS. Also log `base_height(…, 8192)` time; expected well under 2 s on the M4 Pro. Put the number in the commit body.
- [ ] **Step 5:** Commit: `feat: GPU base heightfield for rolling plains and balkas`.

---

### Task 6: Rivers

**Files:**
- Create: `src/gen/rivers.gd`
- Test: `test/unit/test_rivers.gd`

**Interfaces:**
- Consumes: `CountryData.coarse_height` (filled), `CountryData.seed`.
- Produces: `class_name Rivers` → `static func trace(data: CountryData) -> void`. Fills `data.river_mask` (255 = channel, with falloff 1–254 for banks, 3–6 cells wide) and lowers `data.coarse_height` along the channel (bed 4–8 m below the banks). Also `static func river_paths(data: CountryData) -> Array[PackedVector2Array]` returns the centrelines it traced, in metres.

**Algorithm (pinned):** pick 1–2 sources on the map edge in the highest third of edge cells (seeded RNG). Walk steepest descent on a priority-flood-filled copy of the height (so pits don't trap it). Stop at any map edge other than the starting one. Smooth the path with a Chaikin pass ×2. Rasterize the mask.

- [ ] **Step 1: Write failing tests** on a synthetic `CountryData` (size 4096, coarse res 512) with a tilted-plane height plus noise: at least one path; each path starts and ends within 2 cells of the map edge; height along each path never rises by more than 0.5 m from one sample to the next; `river_mask` has nonzero pixels only near paths; same seed → same `fingerprint()`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: river tracing with priority-flood descent`.

---

### Task 7: Settlements, roads and plots

**Files:**
- Create: `src/gen/layout.gd`
- Test: `test/unit/test_layout.gd`

**Interfaces:**
- Consumes: `CountryData` after `Rivers.trace`.
- Produces: `class_name Layout` → `static func place(data: CountryData) -> void`. Fills `data.settlements`, `data.roads`, `data.plot_mask`, `data.plot_height`.

**Rules (pinned values scale with area; for 16 km):**
- Towns: 1–2, `radius_m` 600–900. Villages: 15–25, `radius_m` 150–300. Scale counts by `(size_m / 16384)²`, minimum 1 town and 4 villages.
- Sites prefer flat ground (local slope < 4°), within 1.5 km of a river or another site, never in the river channel, never within 1 km of the map edge.
- Spacing between settlement centres: at least 2.5 km (town–anything) and 1.5 km (village–village).
- Roads: minimum spanning tree over sites plus ~20 % extra edges (seeded) to make loops. Each edge is routed as A* over the coarse grid, with cost = distance × (1 + slope penalty) and river cells costing ×20 (a crossing = a ford or bridge later). Simplified to a polyline.
- Plots: inside each settlement radius, `plot_mask` = 255 with a smooth 50 m falloff; `plot_height` = the settlement's median coarse height. Roads get a 6 m flattened strip (mask 200).

- [ ] **Step 1: Write failing tests** (synthetic 16 km data from Task 6 fixtures, or real data from Task 5 in a GPU test): counts within ranges; all spacing rules hold; no settlement centre on a river cell or within 1 km of the edge; the road graph is connected (BFS from settlement 0 reaches all); every road polyline starts within `radius_m` of its endpoints; a 4 km map still yields ≥ 1 town and ≥ 4 villages; same seed → same `fingerprint()`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: settlement sites, road network and flattened plots`.

---

### Task 8: Land cover

**Files:**
- Create: `src/gen/landcover.gd`
- Test: `test/unit/test_landcover.gd`

**Interfaces:**
- Consumes: `CountryData` after `Layout.place`.
- Produces: `class_name Landcover`, with ground class ids (also Terrain3D texture slots, in this order): `GRASS=0, PLOUGHED=1, WHEAT=2, GREEN_CROP=3, FALLOW=4, DIRT_ROAD=5, FOREST_FLOOR=6, MUD=7, YARD=8`. `static func paint(data: CountryData) -> void` fills `data.ground` and `data.forest`.

**Rules:**
- Fields: seeded Voronoi parcels 150–600 m across, elongated ×2–3 along a per-map dominant axis (the strip-field look). Each parcel gets one of PLOUGHED/WHEAT/GREEN_CROP/FALLOW (weights 3/3/2/1). Field parcels cover ~55–70 % of open land.
- Forest: large contiguous stands from low-frequency noise (~20–30 % of the map), biased to ravines, slopes > 6°, and river margins. Windbreak tree lines: 1–2 cells wide along ~40 % of parcel borders. `forest` density 0–255; FOREST_FLOOR where density > 128.
- Roads → DIRT_ROAD. Settlement plots → YARD. River banks (mask 1–254) → MUD.
- Exclusions: `forest == 0` on roads, plots, and river cells.

- [ ] **Step 1: Write failing tests:** coverage fractions within the ranges above on a 16 km map; zero forest on any cell where `river_mask == 255`, `plot_mask >= 200`, or ground is DIRT_ROAD; every road polyline sample cell is DIRT_ROAD; same seed → same `fingerprint()`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: field patchwork, forest stands and tree lines`.

---

### Task 9: Final terrain and Terrain3D builder

**Files:**
- Create: `src/gen/shaders/height_final.glsl`, `src/gen/shaders/control.glsl`, `src/gen/country_gen.gd`, `src/world/terrain_builder.gd`
- Modify: `src/gen/gpu_height.gd` (add `final_height`, `control_map`)
- Create: `assets/textures/ground/` (9 CC0 PBR sets matching the ground classes), `assets/foliage/` (CC0 birch, pine, grass meshes), with each source and licence in `assets/CREDITS.md`
- Test: `test/gpu/test_country_gen.gd`, `test/unit/test_country_gen_headless.gd`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `GpuHeight.final_height(data: CountryData) -> Image`: the base height at full res, minus the river carve (bilinear `river_mask` → bed depth), lerped to `plot_height` by `plot_mask`.
  - `GpuHeight.control_map(data: CountryData) -> Image`: per full-res pixel, base texture = `ground` class, overlay = a neighbouring class with blend from small-scale noise for soft borders. Use Terrain3D's control encoding (record the encode helper's name in `AGENTS.md`).
  - `class_name CountryGen` → `static func generate(seed: int, size_m: int, progress: Callable) -> CountryData` (returns `null` and calls `progress.call(1.0, GpuHeight.ERR_NO_GPU)` when there's no GPU). Stage order: base coarse → `Rivers.trace` → `Layout.place` → `Landcover.paint` → final height → control map. Calls `progress.call(fraction: float, label: String)` after each stage. Frees GPU resources on every exit path.
  - `class_name TerrainBuilder` → `static func apply(terrain: Terrain3D, data: CountryData) -> void`: clears existing regions and instances, sets `vertex_spacing = 2.0`, imports `full_height` + `full_control`, and scatters foliage from `forest` density via `instancer.add_transforms` (birch/pine mix 60/40, jittered, random yaw and scale 0.8–1.25), plus grass near GRASS/FALLOW. Sets dynamic game collision.
  - Water: one large plane at a fixed level isn't right for a river that falls. Use a ribbon mesh along each `Rivers.river_paths` centreline, its height following the carved bed + 1.5 m, with a simple water shader.

- [ ] **Step 1: Write failing GPU tests:** `generate(42, 4096, noop)` returns data with `full_height` 2048² and `full_control` 2048²; generating 42 twice gives identical `fingerprint()` and byte-identical `full_height`; after `TerrainBuilder.apply`, `terrain.data.get_height()` at a settlement centre is within 0.5 m of that settlement's `plot_height`, and at a river path midpoint is ≥ 3 m below the coarse banks 60 m to either side. Headless (`test_country_gen_headless.gd`): under `--headless`, `CountryGen.generate(1, 4096, cb)` returns `null`, and `cb` received `GpuHeight.ERR_NO_GPU` as its label.
- [ ] **Step 2:** Run the GPU and headless commands. Expected: FAIL.
- [ ] **Step 3:** Download the CC0 texture sets (ambientCG/Poly Haven, 2K), set them up as Terrain3D texture assets in slot order, and record them in `assets/CREDITS.md`. Implement shaders, `CountryGen` and `TerrainBuilder`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Run `generate(…, 16384, …)` once, then print each stage's time and peak memory (`OS.get_static_memory_peak_usage()` plus `Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED)`). Put them in the commit body.
- [ ] **Step 6:** Commit: `feat: full-res terrain, control map, foliage and rivers on Terrain3D`.

---

### Task 10: Flight

**Files:**
- Create: `src/flight/flight.gd`
- Test: `test/unit/test_flight.gd`

**Interfaces:**
- Produces: `class_name Flight extends Node3D` (owns a child `Camera3D` named `Cam`, FOV 70).
  - `var ground_height: Callable` (`func(x: float, z: float) -> float`), `var map_size_m: float`, `var water_height: Callable` (river surface or `-INF`).
  - `func step(dt: float, input: Vector3, look_delta: Vector2) -> void`: `input` = (strafe, vertical, forward), each in −1…1; `look_delta` = mouse pixels. Pure apart from the node's own transform and state, so it's testable without input events.
  - `func _unhandled_input` and `_physics_process` translate WASD/Space/Shift/mouse into `step()`.
  - Read-only: `speed: float`, `altitude_agl: float`, `heading_deg: float`, `alt_hold: bool`.

**Behaviour:** port `src/flight.ts` from the `voxel` repo, with the constants rescaled to metres:

| | three.js | Godot (metres) |
|---|---|---|
| ACCEL | 26 | 30 |
| VERT_ACCEL | 20 | 15 |
| DRAG | 2.2 | 0.55 |
| MAX_SPEED | 22 | 75 (≈ 270 km/h) |
| SENS | 0.0021 | 0.0021 |
| PITCH_LIMIT | 1.25 | 1.25 |
| CLEARANCE | 3 | 4 |
| BANK_MAX | 0.09 | 0.12 |
| HOLD_K | 6 | 3 |
| CEILING | WORLD_H − 14 | 1500 m above the map median |

Keep: altitude-hold spring, soft floor easing (rate 7), bank smoothing (rate 6), hover bob (visual only, never added to stored position). **New:** map boundary. Within 1 km of any edge, add an inward acceleration growing linearly to 2 × ACCEL at 200 m from the edge; hard-clamp position at 100 m from the edge.

- [ ] **Step 1: Write failing tests** using a flat `ground_height` of 100 m: from rest, forward input for 10 s reaches speed > 60 and never exceeds 75; releasing input, speed < 5 within 6 s; with no vertical input, altitude drifts < 1 m over 10 s (alt hold); holding descend over flat ground never takes altitude below 100 + 4 − 0.5; ground rising to 300 m under the craft lifts it above 303.5 within 2 s; flying forward toward x = 0 from x = 500 for 30 s never takes x below 100; heading 0 at yaw 0, 90 after turning right a quarter turn.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: port flight model to Godot in metres with map boundary`.

---

### Task 11: Title, loading, main scene and the look

**Files:**
- Create: `src/ui/title.tscn`, `src/ui/title.gd`, `src/ui/loading.tscn`, `src/ui/loading.gd`, `src/main.tscn`, `src/main.gd`, `src/env/world_env.tres`
- Test: `test/gpu/test_main_flow.gd`

**Interfaces:**
- Consumes: `SeedUtil`, `CountryGen`, `TerrainBuilder`, `Flight`.
- Produces:
  - Title: a seed `LineEdit` (placeholder "random"), a **Fly** button, and the size used (16 km default; `--size=8192` on the command line overrides it for testing). Command line `-- --seed=TEXT` skips the title.
  - Loading: progress bar plus a stage label from `CountryGen`'s callback. Generation runs on a `WorkerThreadPool` task, with GPU calls on the thread that owns the local `RenderingDevice`. On `null` data it shows the error text and a **Back** button.
  - Main: `Terrain3D`, `Flight` (spawned 150 m above the largest town, facing the map centre), `WorldEnvironment` from `world_env.tres`, a `DirectionalLight3D` sun at morning angle (≈ 25° elevation). A small bottom-left label: `Seed 123456 · 16 km` (always visible, ~60 % opacity). **N** = back to title (regenerate).
  - `world_env.tres`: physical sky with aerial perspective / depth fog in warm pale haze (≈ `#d9cfbf`), fog density tuned so ridges fade over 4–8 km; SDFGI on; volumetric fog on, low density; SSAO on; tonemap Filmic or AgX with slight desaturation (≈ 0.85) to reach the option D grade; FSR 2 upscaling setting exposed (default off on M5; Task 13 decides).
- **Rerun safety:** going back to the title frees the old `CountryData`, calls `GpuHeight.free_resources()`, and `TerrainBuilder.apply` clears regions and instancer data before import.

- [ ] **Step 1: Write failing GPU tests:** launch main with seed text "birch" and size 4096; after load, the seed label shows `SeedUtil.from_text("birch")`; going back to the title and loading seed "pine" leaves no foliage instance count from "birch" (count equals a fresh "pine" load), and `RenderingServer.get_rendering_info(RENDERING_INFO_VIDEO_MEM_USED)` after the second load is within 10 % of after the first.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the scenes and scripts.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Look check.** `godot --path . -- --seed=birch`, fly 5 minutes: low over forest, along the river, high over a town. Take 4 screenshots to `docs/shots/` (LFS), and compare against the spec's option D description: layered haze, muted earth tones, continuous canopy. Also check for visible texture tiling at low altitude and LOD or foliage popping in a fast pass at 30 m (spec "Done when"). Fix with Terrain3D's detiling/macro variation and instancer fade distances. Tune `world_env.tres` and texture tints until they match. Record what you changed in the commit body.
- [ ] **Step 6:** Commit: `feat: title, loading, main scene and option D environment`.

---

### Task 12: Crater test

**Files:**
- Create: `src/world/crater.gd`, `assets/decals/scorch.png` (CC0)
- Modify: `src/main.gd` (debug key **C** → crater where the camera's centre ray hits the ground)
- Test: `test/unit/test_crater.gd`, `test/gpu/test_crater_apply.gd`

**Interfaces:**
- Produces: `class_name Crater`
  - `static func profile(r: float, radius: float, depth: float) -> float`: height delta at distance `r`. Bowl: `-depth * (1 - (r/radius)²)²` for `r < radius`; a raised lip of `+0.15 * depth` peaking at `r = 1.1 * radius`, gone by `1.35 * radius`; 0 beyond.
  - `static func dent(terrain: Terrain3D, center: Vector3, radius: float = 5.0, depth: float = 2.4) -> void`: edits every vertex within `1.35 * radius` that lies inside the map (clip, don't wrap), calls `update_maps` for height, adds a `Decal` with the scorch texture sized `2.6 * radius`. Collision must follow (dynamic collision regenerates near the player; verify).

- [ ] **Step 1: Write failing tests.** Unit: `profile(0, 5, 2.4) == -2.4`; `profile(5, 5, 2.4) == 0`; `profile(5.5, 5, 2.4) > 0`; `profile(7, 5, 2.4) == 0`. GPU: on a flat 1024 m terrain at 100 m, `dent` at the centre gives `get_height(center) ≈ 97.6`; `dent` at `(1, 0, 1)` (map corner) and at `(-50, 0, 500)` (outside) neither error nor change any height outside the map; a raycast from 10 m above the centre hits the ground at ≈ 97.6 after one physics frame.
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement and wire the **C** key.
- [ ] **Step 4:** Run. Expected: PASS. Then by hand: press C ten times in a row while flying low over a village. Expected: no visible hitch (the frame-time overlay from Task 13 stays under 50 ms, if it's already built; otherwise eyeball it).
- [ ] **Step 5:** Commit: `feat: runtime crater dent with scorch decal`.

---

### Task 13: Performance harness and sign-off

**Files:**
- Create: `src/perf/perf_stats.gd`, `src/perf/perf_flight.gd`
- Modify: `src/main.gd` (`-- --perf` runs the scripted flight; **F3** toggles a frame-time overlay)
- Modify: `AGENTS.md` (Current State, Commands, measured numbers)
- Test: `test/unit/test_perf_stats.gd`

**Interfaces:**
- Produces:
  - `class_name PerfStats` → `static func summarize(frame_ms: PackedFloat32Array, skip_s: float = 10.0) -> Dictionary` with keys `avg_fps`, `p1_low_fps` (fps of the 99th-percentile frame time), `max_ms`, `frames`, `passed` (`avg_fps >= 60 and p1_low_fps >= 50 and max_ms <= 50`). The first `skip_s` seconds are ignored as load.
  - `PerfFlight`: drives `Flight.step()` along a deterministic 20-minute route on seed `"perf"`: 5 min low (60 m AGL) over forest, 5 min following the river at 40 m, 5 min high cruise (600 m), 5 min weaving between town plots at 30 m. Logs each frame's ms, plus memory every second, to `user://perf/<timestamp>.csv`, and writes `<timestamp>.json` with the summary, generation time, peak memory, machine (`OS.get_processor_name()`, `RenderingServer.get_video_adapter_name()`), and map size.

- [ ] **Step 1: Write failing tests:** 1000 frames at 16.0 ms → `avg_fps ≈ 62.5`, `passed == true`; the same with 15 frames at 25 ms → `p1_low_fps == 40`, `passed == false`; one 60 ms frame → `passed == false`; frames inside `skip_s` are excluded (a 200 ms frame at t = 1 s doesn't fail).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement both, plus the overlay.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Dev run (M4 Pro):** export a macOS release build. Run `--perf` for the full 20 minutes. If it doesn't pass, tune in this order: FSR 2 upscaling → SDFGI cascades / swap → volumetric fog resolution → view distance (fog end) → foliage density. Rerun after each change. Also check generation time (target < 20 s) and memory. If either is over, switch the default to 8 km and record why.
- [ ] **Step 6: Sign-off handoff:** zip the macOS build and give it to the owner with: "On an M5 MacBook Pro: run `Voxel.app/Contents/MacOS/Voxel -- --perf`, wait 20 minutes, send me the `.json` from `~/Library/Application Support/Godot/app_userdata/Voxel/perf/`. Then fly it yourself for 5 minutes and tell me how it feels." Export Windows too, for Connor with the same instructions (`%APPDATA%\Godot\app_userdata\Voxel\perf\`).
- [ ] **Step 7:** Update `AGENTS.md` Current State with the measured numbers, the chosen map size, and the quality settings. Commit: `feat: perf harness, scripted 20-minute flight, measured settings`. Push.

**Project 1 is done** when the owner's M5 JSON shows `passed: true`, the owner's own flight feels right, and Connor's Windows build loads.
