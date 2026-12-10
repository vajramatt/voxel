// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import {
  CHUNK,
  CHUNK_SIZE,
  VOXEL,
  SEA,
  SNOW_LINE,
  ROCK_LINE,
  WORLD_H,
  CLIFF_EXPOSE,
} from './constants.ts';
import { hash2i } from './noise.ts';
import type { Terrain } from './terrain.ts';

export interface Chunk {
  group: THREE.Group;
  dispose(): void;
}

// Shared across every chunk — never disposed or mutated per-chunk.
// Each chunk owns its own BufferGeometry (block faces), which it does dispose.
const blockMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
const waterGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
const waterMat = new THREE.MeshLambertMaterial({
  color: 0x2f6f8f,
  emissive: 0x0a2530,
  transparent: true,
  opacity: 0.78,
});
const WATER_Y = SEA + 0.72;

// World-unit measures converted to block counts.
const toBlocks = (world: number): number => Math.round(world / VOXEL);
const SEA_B = toBlocks(SEA);
const SAND_B = toBlocks(SEA + 2);
const SNOW_B = toBlocks(SNOW_LINE);
const ROCK_B = toBlocks(ROCK_LINE);
const MAX_Y = toBlocks(WORLD_H - 2);
const CLIFF_B = toBlocks(CLIFF_EXPOSE);
const STRATA_B = toBlocks(3); // depth of the dirt layer, and of exposed lake bed
const TREE_MIN_B = toBlocks(SEA + 1);
const TREE_MAX_B = toBlocks(42);
const TRUNK_W = Math.max(1, toBlocks(1)); // trunk thickness in blocks
const LEAF_R = toBlocks(2.5); // canopy reach in blocks

// Tree blocks may spill past the chunk edge; PAD bounds how far.
const PAD = LEAF_R + TRUNK_W + 2;
const SPAN = CHUNK + PAD * 2;
const W = CHUNK + 2; // heights grid, with a one-block border

const tint = new THREE.Color();

// --- face buffers -----------------------------------------------------------
// Scratch arrays reused by every build, grown on demand and sliced at the end.
// Positions are integer block coords (the mesh is scaled by VOXEL).
let cap = 1 << 14; // faces
let posBuf = new Int16Array(cap * 12);
let nrmBuf = new Int8Array(cap * 12);
let colBuf = new Uint16Array(cap * 12);
let faceCount = 0;

function grow(): void {
  cap *= 2;
  const p = new Int16Array(cap * 12);
  p.set(posBuf);
  posBuf = p;
  const n = new Int8Array(cap * 12);
  n.set(nrmBuf);
  nrmBuf = n;
  const c = new Uint16Array(cap * 12);
  c.set(colBuf);
  colBuf = c;
}

// Per direction: normal, then four corners (counter-clockwise seen from outside).
const PX = 0;
const NX = 1;
const PY = 2;
const NY = 3;
const PZ = 4;
const NZ = 5;
const FACE_NORMAL = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const FACE_CORNERS = [
  [1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1],
  [0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0],
  [0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0],
  [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1],
  [0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
  [1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0],
];

function pushFace(dir: number, x: number, y: number, z: number, r: number, g: number, b: number): void {
  if (faceCount === cap) grow();
  const o = faceCount * 12;
  const c = FACE_CORNERS[dir];
  const n = FACE_NORMAL[dir];
  for (let v = 0; v < 12; v += 3) {
    posBuf[o + v] = x + c[v];
    posBuf[o + v + 1] = y + c[v + 1];
    posBuf[o + v + 2] = z + c[v + 2];
    nrmBuf[o + v] = n[0] * 127;
    nrmBuf[o + v + 1] = n[1] * 127;
    nrmBuf[o + v + 2] = n[2] * 127;
    colBuf[o + v] = r;
    colBuf[o + v + 1] = g;
    colBuf[o + v + 2] = b;
  }
  faceCount++;
}

// --- block colors -----------------------------------------------------------
let cr = 0;
let cg = 0;
let cb = 0;

/**
 * Resolve a block's color into cr/cg/cb (16-bit, linear), with a gentle
 * per-block brightness variation so large surfaces breathe.
 */
function setBlockColor(x: number, y: number, z: number, hex: number, seed: number): void {
  const s = (0.9 + 0.18 * hash2i(x + y * 7919, z + y * 104729, seed)) * 65535;
  tint.setHex(hex);
  cr = Math.min(65535, tint.r * s);
  cg = Math.min(65535, tint.g * s);
  cb = Math.min(65535, tint.b * s);
}

function surfaceHex(moisture: number, h: number): number {
  if (h >= SNOW_B) return 0xedf1f4;
  if (h >= ROCK_B) return 0x8b9099;
  if (h <= SAND_B) return 0xd8c489;
  if (moisture > 0.12) return 0x3e7c3b;
  return 0x74a854;
}

const treeKey = (lx: number, y: number, lz: number): number =>
  ((lx + PAD) * SPAN + (lz + PAD)) * MAX_Y + y;

function setTreeBlock(trees: Map<number, number>, lx: number, y: number, lz: number, hex: number): void {
  if (y < 0 || y >= MAX_Y) return;
  const k = treeKey(lx, y, lz);
  if (!trees.has(k)) trees.set(k, hex);
}

/** Height gate for tree roots: above the shoreline, below the treeline. */
function treeGateOK(h: number): boolean {
  return h > TREE_MIN_B && h < TREE_MAX_B;
}

/** Trees per square world unit for a column's moisture, scaled to this
 *  column's footprint. */
function treeDensity(moisture: number): number {
  const jungle = moisture > 0.12;
  return (jungle ? 0.02 : 0.0035 + Math.max(0, moisture) * 0.004) * VOXEL * VOXEL;
}

/**
 * True when a tree would be rooted at this block column: the height gate and
 * the density hash. Shared by chunk builds and the felling query, so the two
 * can never drift apart.
 */
export function treePlaced(terrain: Terrain, x: number, z: number): boolean {
  const h = terrain.blockHeightAt(x, z);
  if (!treeGateOK(h)) return false;
  const moisture = terrain.moistureAt(x * VOXEL, z * VOXEL);
  return hash2i(x, z, terrain.seed ^ 0x9e3779b9) < treeDensity(moisture);
}

/**
 * Fell every standing tree whose root lies within this world radius of
 * (x, z). Returns the roots that were standing, in block coords, so the
 * caller can invalidate their chunks.
 */
export function fellTreesNear(
  terrain: Terrain,
  x: number,
  z: number,
  radius: number,
): Array<{ x: number; z: number }> {
  const felled: Array<{ x: number; z: number }> = [];
  const r2 = radius * radius;
  const b0x = Math.floor((x - radius) / VOXEL);
  const b1x = Math.ceil((x + radius) / VOXEL);
  const b0z = Math.floor((z - radius) / VOXEL);
  const b1z = Math.ceil((z + radius) / VOXEL);
  for (let bz = b0z; bz <= b1z; bz++) {
    for (let bx = b0x; bx <= b1x; bx++) {
      const dx = bx * VOXEL - x;
      const dz = bz * VOXEL - z;
      if (dx * dx + dz * dz > r2) continue;
      if (terrain.isFelled(bx, bz)) continue;
      if (!treePlaced(terrain, bx, bz)) continue;
      terrain.fellTree(bx, bz);
      felled.push({ x: bx, z: bz });
    }
  }
  return felled;
}

/**
 * Maybe grow a tree rooted at this column. Trees keep their world-unit size
 * whatever VOXEL is, so they are sculpted in world units and sampled per block.
 */
function maybeTree(
  terrain: Terrain,
  trees: Map<number, number>,
  x: number,
  z: number,
  lx: number,
  lz: number,
  h: number,
  moisture: number,
): void {
  if (!treeGateOK(h)) return;
  if (terrain.isFelled(x, z)) return;
  if (hash2i(x, z, terrain.seed ^ 0x9e3779b9) >= treeDensity(moisture)) return;

  const trunkH = toBlocks(3 + Math.floor(hash2i(x, z, terrain.seed ^ 0x51ab3f) * 3));
  const jungle = moisture > 0.12;
  const leafHex = jungle ? 0x2e6b33 : 0x4f8c40;
  // Start a little below the surface so a thick trunk never floats on a slope.
  for (let ty = -TRUNK_W; ty < trunkH; ty++) {
    for (let tx = 0; tx < TRUNK_W; tx++) {
      for (let tz = 0; tz < TRUNK_W; tz++) {
        setTreeBlock(trees, lx + tx, h + ty, lz + tz, 0x5a4126);
      }
    }
  }
  // Canopy: an ellipsoid around the block-sized cell on top of the trunk.
  const topY = h + trunkH;
  const cx = lx + TRUNK_W / 2;
  const cz = lz + TRUNK_W / 2;
  const cy = topY + TRUNK_W / 2;
  for (let bx = lx - LEAF_R; bx < lx + TRUNK_W + LEAF_R; bx++) {
    for (let bz = lz - LEAF_R; bz < lz + TRUNK_W + LEAF_R; bz++) {
      for (let by = topY - LEAF_R; by < topY + TRUNK_W + LEAF_R; by++) {
        const dx = (bx + 0.5 - cx) * VOXEL;
        const dy = (by + 0.5 - cy) * VOXEL;
        const dz = (bz + 0.5 - cz) * VOXEL;
        if (dx * dx + dy * dy * 1.6 + dz * dz > 5.2) continue;
        setTreeBlock(trees, bx, by, bz, leafHex);
      }
    }
  }
}

/**
 * Build one chunk as a single mesh of exposed block faces: column tops,
 * cliff sides, and trees. Hidden faces are never emitted, which is what keeps
 * small voxels affordable.
 */
export function buildChunk(terrain: Terrain, cx: number, cz: number): Chunk {
  const ox = cx * CHUNK; // chunk origin in block coords
  const oz = cz * CHUNK;
  const group = new THREE.Group();
  group.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
  const seed = terrain.seed;

  // Heights with a one-block border so neighbor comparisons cross chunk edges.
  const heights = new Int16Array(W * W);
  for (let gz = 0; gz < W; gz++) {
    for (let gx = 0; gx < W; gx++) {
      heights[gz * W + gx] = terrain.blockHeightAt(ox + gx - 1, oz + gz - 1);
    }
  }
  const terrainSolid = (lx: number, y: number, lz: number): boolean =>
    lx >= -1 && lx <= CHUNK && lz >= -1 && lz <= CHUNK && y < heights[(lz + 1) * W + lx + 1];

  // Pass 1: moisture per column, and the trees it grows.
  const moist = new Float32Array(CHUNK * CHUNK);
  const trees = new Map<number, number>();
  let minH = Infinity;
  for (let lz = 0; lz < CHUNK; lz++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const h = heights[(lz + 1) * W + (lx + 1)];
      if (h < minH) minH = h;
      const x = ox + lx;
      const z = oz + lz;
      const m = terrain.moistureAt(x * VOXEL, z * VOXEL);
      moist[lz * CHUNK + lx] = m;
      maybeTree(terrain, trees, x, z, lx, lz, h, m);
    }
  }

  faceCount = 0;

  // Pass 2: terrain columns — the top face plus any side a lower neighbor exposes.
  for (let lz = 0; lz < CHUNK; lz++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const h = heights[(lz + 1) * W + (lx + 1)];
      const hW = heights[(lz + 1) * W + lx];
      const hE = heights[(lz + 1) * W + lx + 2];
      const hN = heights[lz * W + lx + 1];
      const hS = heights[(lz + 2) * W + lx + 1];
      const nb = Math.min(hW, hE, hN, hS);
      const top = h - 1;
      let y0 = h <= SEA_B ? Math.max(nb, h - STRATA_B) : Math.max(nb, top - CLIFF_B);
      y0 = Math.max(0, Math.min(y0, top));

      const x = ox + lx;
      const z = oz + lz;
      const hex = surfaceHex(moist[lz * CHUNK + lx], h);
      for (let y = y0; y <= top; y++) {
        let blockHex = hex;
        if (y < top) {
          if (y >= top - STRATA_B) blockHex = h >= ROCK_B ? 0x7d838c : 0x7d5f3e;
          else blockHex = 0x5f6670;
        }
        setBlockColor(x, y, z, blockHex, seed);
        if (y === top && !(trees.size > 0 && trees.has(treeKey(lx, h, lz)))) {
          pushFace(PY, lx, y, lz, cr, cg, cb);
        }
        if (hE <= y) pushFace(PX, lx, y, lz, cr, cg, cb);
        if (hW <= y) pushFace(NX, lx, y, lz, cr, cg, cb);
        if (hS <= y) pushFace(PZ, lx, y, lz, cr, cg, cb);
        if (hN <= y) pushFace(NZ, lx, y, lz, cr, cg, cb);
      }
    }
  }

  // Pass 3: tree blocks — every face not buried in terrain or another tree block.
  const open = (lx: number, y: number, lz: number): boolean =>
    !terrainSolid(lx, y, lz) && !(y >= 0 && y < MAX_Y && trees.has(treeKey(lx, y, lz)));
  for (const [k, hex] of trees) {
    const y = k % MAX_Y;
    const kxz = (k - y) / MAX_Y;
    const lz = (kxz % SPAN) - PAD;
    const lx = (kxz - (lz + PAD)) / SPAN - PAD;
    if (terrainSolid(lx, y, lz)) continue;
    setBlockColor(ox + lx, y, oz + lz, hex, seed);
    if (open(lx + 1, y, lz)) pushFace(PX, lx, y, lz, cr, cg, cb);
    if (open(lx - 1, y, lz)) pushFace(NX, lx, y, lz, cr, cg, cb);
    if (open(lx, y + 1, lz)) pushFace(PY, lx, y, lz, cr, cg, cb);
    if (open(lx, y - 1, lz)) pushFace(NY, lx, y, lz, cr, cg, cb);
    if (open(lx, y, lz + 1)) pushFace(PZ, lx, y, lz, cr, cg, cb);
    if (open(lx, y, lz - 1)) pushFace(NZ, lx, y, lz, cr, cg, cb);
  }

  const verts = faceCount * 4;
  const index = verts > 65535 ? new Uint32Array(faceCount * 6) : new Uint16Array(faceCount * 6);
  for (let f = 0; f < faceCount; f++) {
    const v = f * 4;
    const i = f * 6;
    index[i] = v;
    index[i + 1] = v + 1;
    index[i + 2] = v + 2;
    index[i + 3] = v;
    index[i + 4] = v + 2;
    index[i + 5] = v + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posBuf.slice(0, verts * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrmBuf.slice(0, verts * 3), 3, true));
  geo.setAttribute('color', new THREE.BufferAttribute(colBuf.slice(0, verts * 3), 3, true));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, blockMat);
  mesh.scale.setScalar(VOXEL);
  group.add(mesh);

  if (minH * VOXEL < WATER_Y) {
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(CHUNK_SIZE / 2, WATER_Y, CHUNK_SIZE / 2);
    group.add(water);
  }

  return {
    group,
    dispose() {
      geo.dispose();
    },
  };
}

/** A slow breath in the water's opacity — the only animation it gets. */
export function updateWater(t: number): void {
  waterMat.opacity = 0.78 + 0.05 * Math.sin(t * 0.6);
}
