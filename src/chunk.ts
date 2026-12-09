// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { CHUNK, SEA, SNOW_LINE, ROCK_LINE, WORLD_H, CLIFF_EXPOSE } from './constants.ts';
import { hash2i } from './noise.ts';
import type { Terrain } from './terrain.ts';

export interface Chunk {
  group: THREE.Group;
  dispose(): void;
}

// Shared across every chunk — geometry and materials are never disposed per-chunk.
const blockGeo = new THREE.BoxGeometry(1, 1, 1);
const blockMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const waterGeo = new THREE.PlaneGeometry(CHUNK, CHUNK);
const waterMat = new THREE.MeshLambertMaterial({
  color: 0x2f6f8f,
  emissive: 0x0a2530,
  transparent: true,
  opacity: 0.78,
});

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

interface Block {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
}

/** Gentle per-block brightness variation so large surfaces breathe. */
function shade(x: number, y: number, z: number, seed: number): number {
  return 0.9 + 0.18 * hash2i(x + y * 7919, z + y * 104729, seed);
}

function pushBlock(blocks: Block[], x: number, y: number, z: number, hex: number, seed: number): void {
  if (y < 0 || y >= WORLD_H - 2) return;
  tint.setHex(hex);
  const s = shade(x, y, z, seed);
  blocks.push({ x, y, z, r: tint.r * s, g: tint.g * s, b: tint.b * s });
}

function surfaceHex(terrain: Terrain, x: number, z: number, h: number): number {
  if (h >= SNOW_LINE) return 0xedf1f4;
  if (h >= ROCK_LINE) return 0x8b9099;
  if (h <= SEA + 2) return 0xd8c489;
  if (terrain.moistureAt(x, z) > 0.12) return 0x3e7c3b;
  return 0x74a854;
}

function maybeTree(terrain: Terrain, x: number, z: number, h: number, blocks: Block[]): void {
  if (h <= SEA + 1 || h >= 42) return;
  const moisture = terrain.moistureAt(x, z);
  const jungle = moisture > 0.12;
  const density = jungle ? 0.02 : 0.0035 + Math.max(0, moisture) * 0.004;
  if (hash2i(x, z, terrain.seed ^ 0x9e3779b9) >= density) return;

  const trunkH = 3 + Math.floor(hash2i(x, z, terrain.seed ^ 0x51ab3f) * 3);
  const leafHex = jungle ? 0x2e6b33 : 0x4f8c40;
  for (let ty = 0; ty < trunkH; ty++) {
    pushBlock(blocks, x, h + ty, z, 0x5a4126, terrain.seed);
  }
  const topY = h + trunkH;
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dy = -1; dy <= 2; dy++) {
        const d2 = dx * dx + dy * dy * 1.6 + dz * dz;
        if (d2 > 5.2) continue;
        pushBlock(blocks, x + dx, topY + dy, z + dz, leafHex, terrain.seed);
      }
    }
  }
}

/**
 * Build one chunk: only exposed blocks are instanced (tops plus cliff sides),
 * so a 32x32 column stays in the low thousands of cubes.
 */
export function buildChunk(terrain: Terrain, cx: number, cz: number): Chunk {
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const group = new THREE.Group();
  group.position.set(ox, 0, oz);
  const seed = terrain.seed;

  // Heights with a one-block border so neighbor comparisons cross chunk edges.
  const W = CHUNK + 2;
  const heights = new Int16Array(W * W);
  for (let gz = 0; gz < W; gz++) {
    for (let gx = 0; gx < W; gx++) {
      heights[gz * W + gx] = terrain.heightAt(ox + gx - 1, oz + gz - 1);
    }
  }

  const blocks: Block[] = [];
  let minH = Infinity;

  for (let lz = 0; lz < CHUNK; lz++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const h = heights[(lz + 1) * W + (lx + 1)];
      if (h < minH) minH = h;
      const x = ox + lx;
      const z = oz + lz;
      const nb = Math.min(
        heights[(lz + 1) * W + lx],
        heights[(lz + 1) * W + lx + 2],
        heights[lz * W + lx + 1],
        heights[(lz + 2) * W + lx + 1],
      );
      const top = h - 1;
      let y0 = h <= SEA ? Math.max(nb, h - 3) : Math.max(nb, top - CLIFF_EXPOSE);
      y0 = Math.max(0, Math.min(y0, top));

      const hex = surfaceHex(terrain, x, z, h);
      for (let y = y0; y <= top; y++) {
        let blockHex = hex;
        if (y < top) {
          if (y >= top - 3) blockHex = h >= ROCK_LINE ? 0x7d838c : 0x7d5f3e;
          else blockHex = 0x5f6670;
        }
        pushBlock(blocks, x, y, z, blockHex, seed);
      }
      maybeTree(terrain, x, z, h, blocks);
    }
  }

  const mesh = new THREE.InstancedMesh(blockGeo, blockMat, blocks.length);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    dummy.position.set(b.x - ox + 0.5, b.y + 0.5, b.z - oz + 0.5);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    tint.setRGB(b.r, b.g, b.b);
    mesh.setColorAt(i, tint);
  }
  mesh.computeBoundingSphere();
  group.add(mesh);

  if (minH < SEA) {
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(CHUNK / 2, SEA + 0.72, CHUNK / 2);
    group.add(water);
  }

  return {
    group,
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
    },
  };
}

/** A slow breath in the water's opacity — the only animation it gets. */
export function updateWater(t: number): void {
  waterMat.opacity = 0.78 + 0.05 * Math.sin(t * 0.6);
}