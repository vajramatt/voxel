// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { CHUNK, VIEW } from './constants.ts';
import { buildChunk, type Chunk } from './chunk.ts';
import type { Terrain } from './terrain.ts';

/**
 * Streams chunks in around the camera within a small time budget per frame,
 * and disposes them once they fall beyond the view distance.
 */
export class World {
  private chunks = new Map<string, Chunk>();
  private scene: THREE.Scene;
  private terrain: Terrain;

  constructor(scene: THREE.Scene, terrain: Terrain) {
    this.scene = scene;
    this.terrain = terrain;
  }

  /** Synchronous build used once at startup so the world is already there. */
  preload(px: number, pz: number, radius: number): void {
    const ccx = Math.floor(px / CHUNK);
    const ccz = Math.floor(pz / CHUNK);
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        this.add(ccx + dx, ccz + dz);
      }
    }
  }

  private add(cx: number, cz: number): void {
    const key = cx + ',' + cz;
    if (this.chunks.has(key)) return;
    const chunk = buildChunk(this.terrain, cx, cz);
    this.chunks.set(key, chunk);
    this.scene.add(chunk.group);
  }

  update(px: number, pz: number, budgetMs: number): void {
    const ccx = Math.floor(px / CHUNK);
    const ccz = Math.floor(pz / CHUNK);

    const needed: Array<{ cx: number; cz: number; d: number }> = [];
    for (let dz = -VIEW; dz <= VIEW; dz++) {
      for (let dx = -VIEW; dx <= VIEW; dx++) {
        const cx = ccx + dx;
        const cz = ccz + dz;
        if (this.chunks.has(cx + ',' + cz)) continue;
        needed.push({ cx, cz, d: dx * dx + dz * dz });
      }
    }
    needed.sort((a, b) => a.d - b.d);

    const t0 = performance.now();
    for (const n of needed) {
      if (performance.now() - t0 > budgetMs) break;
      this.add(n.cx, n.cz);
    }

    const lim = VIEW + 2;
    for (const [key, chunk] of this.chunks) {
      const comma = key.indexOf(',');
      const cx = Number(key.slice(0, comma));
      const cz = Number(key.slice(comma + 1));
      if (Math.abs(cx - ccx) > lim || Math.abs(cz - ccz) > lim) {
        chunk.dispose();
        this.scene.remove(chunk.group);
        this.chunks.delete(key);
      }
    }
  }
}