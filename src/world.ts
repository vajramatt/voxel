// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { CHUNK, CHUNK_SIZE, VIEW } from './constants.ts';
import { buildChunk, type Chunk } from './chunk.ts';
import type { Terrain } from './terrain.ts';

/**
 * Streams chunks in around the camera within a small time budget per frame,
 * and disposes them once they fall beyond the view distance. Chunks touched
 * by destruction (craters, felled trees) are queued as dirty and rebuilt
 * first, within the same budget.
 */
export class World {
  private chunks = new Map<string, Chunk>();
  private dirty = new Set<string>();
  private scene: THREE.Scene;
  private terrain: Terrain;

  constructor(scene: THREE.Scene, terrain: Terrain) {
    this.scene = scene;
    this.terrain = terrain;
  }

  /** Synchronous build used once at startup so the world is already there. */
  preload(px: number, pz: number, radius: number): void {
    const ccx = Math.floor(px / CHUNK_SIZE);
    const ccz = Math.floor(pz / CHUNK_SIZE);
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

  /** Queue every chunk whose geometry a world-unit circle could change.
   *  The margin covers the one-block height border and block rounding. */
  invalidateCircle(wx: number, wz: number, radius: number): void {
    const m = 1; // world units of slack
    const cx0 = Math.ceil((wx - radius - CHUNK_SIZE - m) / CHUNK_SIZE);
    const cx1 = Math.floor((wx + radius + m) / CHUNK_SIZE);
    const cz0 = Math.ceil((wz - radius - CHUNK_SIZE - m) / CHUNK_SIZE);
    const cz1 = Math.floor((wz + radius + m) / CHUNK_SIZE);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        this.dirty.add(cx + ',' + cz);
      }
    }
  }

  /** Queue the chunk that owns a block column — a felled tree root. A chunk
   *  only ever renders trees rooted inside itself, so the root's chunk is
   *  the only one that changes. */
  invalidateBlock(bx: number, bz: number): void {
    this.dirty.add(Math.floor(bx / CHUNK) + ',' + Math.floor(bz / CHUNK));
  }

  /** Rebuild dirty chunks, nearest first, inside the frame budget. Chunks
   *  that fell out of view are simply dropped: they will stream back in
   *  already carrying the destruction. */
  private flushDirty(budgetMs: number): void {
    const t0 = performance.now();
    for (const key of this.dirty) {
      if (performance.now() - t0 > budgetMs) return;
      this.dirty.delete(key);
      const chunk = this.chunks.get(key);
      if (!chunk) continue;
      chunk.dispose();
      this.scene.remove(chunk.group);
      this.chunks.delete(key);
      const comma = key.indexOf(',');
      const cx = Number(key.slice(0, comma));
      const cz = Number(key.slice(comma + 1));
      this.add(cx, cz);
    }
  }

  update(px: number, pz: number, budgetMs: number): void {
    this.flushDirty(budgetMs);

    const ccx = Math.floor(px / CHUNK_SIZE);
    const ccz = Math.floor(pz / CHUNK_SIZE);

    const needed: Array<{ cx: number; cz: number; d: number }> = [];
    for (let dz = -VIEW; dz <= VIEW; dz++) {
      for (let dx = -VIEW; dx <= VIEW; dx++) {
        const cx = ccx + dx;
        const cz = ccz + dz;
        // Circular radius: the square's corners sit entirely inside the fog.
        const d = dx * dx + dz * dz;
        if (d > VIEW * VIEW || this.chunks.has(cx + ',' + cz)) continue;
        needed.push({ cx, cz, d });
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
      if ((cx - ccx) ** 2 + (cz - ccz) ** 2 > lim * lim) {
        chunk.dispose();
        this.scene.remove(chunk.group);
        this.chunks.delete(key);
      }
    }
  }
}