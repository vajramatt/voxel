@AGENTS.md

# CLAUDE.md — voxel

Claude Code–specific notes only.

- `THREE.Clock` drives everything; never call `getDelta()` twice per frame.
- Each chunk is one face-culled `Mesh` with its own `BufferGeometry` (disposed with
  the chunk); never mutate or dispose the shared `blockMat`/`waterGeo`/`waterMat` in
  `src/chunk.ts`.
- Block size is `VOXEL` in `src/constants.ts`. Heights, lines, and flight stay in
  world units; only `chunk.ts` and `Terrain.blockHeightAt` think in blocks.
- The scene uses `THREE.NoToneMapping` on purpose — the sky shader colors are
  authored in sRGB-ish values; don't "fix" this by adding tone mapping.
- The cockpit group is a child of the camera (added to the scene with it); its
  materials set `fog = false` so the interior never fogs out. Cockpit geometry
  lives between z ≈ -0.3 and -1.9 in camera space, in front of the 0.1 near plane.
- The HUD (`src/cockpitHud.ts`) is a 2D canvas overlay, not a texture; it is only
  drawn while pointer-locked, and its projection math assumes the camera FOV in
  `main.ts` (70).
- `npm run typecheck` before committing; the build also runs it.