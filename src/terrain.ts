// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { SEA, SNOW_LINE, ROCK_LINE, WORLD_H } from './constants.ts';
import { mulberry32 } from './noise.ts';

export type Biome = 'water' | 'jungle' | 'plains' | 'highlands' | 'peaks';

export interface Spawn {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Layered simplex noise fields that shape the world:
 * rolling elevation, a mountain mask with ridged peaks, fine detail, and moisture
 * that decides where the jungle grows.
 */
export class Terrain {
  readonly seed: number;

  private nBase: (x: number, y: number) => number;
  private nMask: (x: number, y: number) => number;
  private nRidge: (x: number, y: number) => number;
  private nDetail: (x: number, y: number) => number;
  private nMoist: (x: number, y: number) => number;

  constructor(seed: number) {
    this.seed = seed;
    const rand = mulberry32(seed);
    this.nBase = createNoise2D(rand);
    this.nMask = createNoise2D(rand);
    this.nRidge = createNoise2D(rand);
    this.nDetail = createNoise2D(rand);
    this.nMoist = createNoise2D(rand);
  }

  private fbm(n: (x: number, y: number) => number, x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * n(x * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }

  private ridged(n: (x: number, y: number) => number, x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const v = 1 - Math.abs(n(x * freq, z * freq));
      sum += amp * v * v;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  /** Moisture at a world position, roughly -1..1. Above ~0.12 the jungle takes over. */
  moistureAt(x: number, z: number): number {
    return this.fbm(this.nMoist, x * 0.004, z * 0.004, 3);
  }

  /** Integer terrain height (number of blocks) at a world position. */
  heightAt(x: number, z: number): number {
    const e = this.fbm(this.nBase, x * 0.0035, z * 0.0035, 4);
    const m = this.fbm(this.nMask, x * 0.0021, z * 0.0021, 3);
    const r = this.ridged(this.nRidge, x * 0.006, z * 0.006, 4);
    const d = this.fbm(this.nDetail, x * 0.02, z * 0.02, 2);

    let h = 14 + e * 12;
    const mask = smoothstep(-0.04, 0.38, m);
    h += mask * (r * 84 - 6);
    h += d * 2.2;
    return Math.max(1, Math.min(WORLD_H - 20, Math.round(h)));
  }

  biomeAt(height: number, moisture: number): Biome {
    if (height <= SEA) return 'water';
    if (height >= SNOW_LINE) return 'peaks';
    if (height >= ROCK_LINE) return 'highlands';
    if (moisture > 0.12 && height <= 32) return 'jungle';
    return 'plains';
  }

  /** Full sample used for region names and chunk coloring. */
  sample(x: number, z: number): { height: number; biome: Biome } {
    const height = this.heightAt(x, z);
    return { height, biome: this.biomeAt(height, this.moistureAt(x, z)) };
  }

  /**
   * Find a spawning spot: hovering over or near water, with mountains in view.
   * Also returns a look-at point on the best nearby peak so the first sight
   * of the world is the one worth seeing.
   */
  findSpawn(): Spawn {
    const rand = mulberry32(this.seed ^ 0x5eed);
    let best = { x: 0, z: 0, score: -1e9, px: 160, pz: 0, ph: 0 };
    for (let i = 0; i < 1200; i++) {
      const x = (rand() - 0.5) * 2600;
      const z = (rand() - 0.5) * 2600;
      const h = this.heightAt(x, z);
      const camY = Math.max(h, SEA) + 18;
      // Best peak in a ring of radii, so the show sits on the horizon.
      let ph = 0;
      let px = x + 200;
      let pz = z;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        for (const rad of [170, 250, 330]) {
          const qx = x + Math.cos(a) * rad;
          const qz = z + Math.sin(a) * rad;
          const qh = this.heightAt(qx, qz);
          if (qh > ph) {
            ph = qh;
            px = qx;
            pz = qz;
          }
        }
      }
      // Water is the stage; mountains are the show. A spawn needs both.
      const water = h <= SEA ? 2 : h <= SEA + 2 ? 1 : 0;
      const mountain = ph >= SNOW_LINE ? 3 : ph >= ROCK_LINE ? 2 : ph >= 30 ? 0.8 : 0;
      // The corridor from spawn to peak must stay open — no wall in the face.
      const dx = px - x;
      const dz = pz - z;
      const dist = Math.hypot(dx, dz) || 1;
      let wall = 0;
      for (let d = 50; d < dist - 40; d += 45) {
        const wh = this.heightAt(x + (dx / dist) * d, z + (dz / dist) * d);
        if (wh > wall) wall = wh;
      }
      const open = wall <= camY + 4 ? 2 : wall <= camY + 14 ? 0.5 : -3;
      const score = water + mountain + open + rand() * 0.3;
      if (score > best.score) best = { x, z, score, px, pz, ph };
    }
    const y = Math.max(this.heightAt(best.x, best.z), SEA) + 18;
    return {
      position: new THREE.Vector3(best.x, y, best.z),
      lookAt: new THREE.Vector3(best.px, Math.min(best.ph, 64) * 0.75 + 6, best.pz),
    };
  }
}