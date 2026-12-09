@AGENTS.md

# CLAUDE.md — voxel

Claude Code–specific notes only.

- `THREE.Clock` drives everything; never call `getDelta()` twice per frame.
- Chunk blocks are one shared `InstancedMesh` per chunk; never mutate the shared
  `blockGeo`/`blockMat`/`waterGeo`/`waterMat` in `src/chunk.ts`.
- The scene uses `THREE.NoToneMapping` on purpose — the sky shader colors are
  authored in sRGB-ish values; don't "fix" this by adding tone mapping.
- `npm run typecheck` before committing; the build also runs it.