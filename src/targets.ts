// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { SEA, TARGET_RADIUS } from './constants.ts';
import { mulberry32 } from './noise.ts';
import type { Terrain } from './terrain.ts';

/**
 * The ground war. Small squads of friendly Marines and their aggressors,
 * a village of huts, and a couple of vehicles, placed on the terrain as
 * you fly. Targets stream in and out around the camera; friendly and
 * hostile fire never harms the player — this is fire support, not a
 * survival game.
 *
 * Each target carries a bounding sphere for hit tests and a little death
 * animation (tips over and sinks) before it is recycled.
 */

export type Faction = 'friendly' | 'hostile';
export type TargetKind = 'trooper' | 'hut' | 'vehicle';

export interface Target {
  kind: TargetKind;
  faction: Faction;
  group: THREE.Group;
  position: THREE.Vector3;
  radius: number; // bounding sphere, for hit tests
  hp: number;
  maxHp: number;
  alive: boolean;
  dying: number; // counts down while the death animation plays
}

const MAX_TARGETS = 26;

export class TargetField {
  readonly targets: Target[] = [];
  kills = 0;
  /** Set when a target dies; weapons/audio listens. */
  onKill: ((t: Target) => void) | null = null;

  private rand: () => number;
  private respawnTimer = 0;

  constructor(private scene: THREE.Scene, private terrain: Terrain, seed: number) {
    this.rand = mulberry32(seed ^ 0x7a726574);
    // Initial scatter so the world isn't empty on the first flight.
    const start = new THREE.Vector3();
    for (let i = 0; i < 10; i++) {
      const t = this.makeTarget(start);
      if (t) this.targets.push(t);
    }
  }

  /** Stream targets around the camera. Call every frame. */
  update(cameraPos: THREE.Vector3, dt: number): void {
    // Cull far targets.
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      if (t.dying > 0) {
        t.dying -= dt;
        // Tip over and sink into the ground.
        t.group.rotation.z = Math.min(1.4, t.group.rotation.z + dt * 2.2);
        t.group.position.y = t.position.y - (1.2 - Math.max(0, t.dying)) * 1.6;
        if (t.dying <= 0) {
          this.scene.remove(t.group);
          this.targets.splice(i, 1);
        }
        continue;
      }
      const d = t.position.distanceTo(cameraPos);
      if (d > TARGET_RADIUS * 1.35) {
        this.scene.remove(t.group);
        this.targets.splice(i, 1);
      }
    }

    // Replenish.
    this.respawnTimer -= dt;
    if (this.respawnTimer > 0 || this.targets.length >= MAX_TARGETS) return;
    this.respawnTimer = 0.7;
    const t = this.makeTarget(cameraPos);
    if (t) {
      this.targets.push(t);
      this.scene.add(t.group);
    }
  }

  /** Re-seat living targets whose ground moved (e.g. a crater opened under
   *  them). Dying targets keep their sink animation. */
  resnap(x: number, z: number, radius: number): void {
    for (const t of this.targets) {
      if (!t.alive) continue;
      const dx = t.position.x - x;
      const dz = t.position.z - z;
      if (dx * dx + dz * dz > radius * radius) continue;
      t.position.y = this.terrain.heightAt(t.position.x, t.position.z);
      t.group.position.y = t.position.y;
    }
  }

  /** Damage a target. Returns true if this hit killed it. */
  damage(t: Target, amount: number): boolean {
    if (!t.alive) return false;
    t.hp -= amount;
    if (t.hp > 0) return false;
    t.alive = false;
    t.dying = 1.2;
    this.kills++;
    this.onKill?.(t);
    return true;
  }

  /** First living target whose bounding sphere contains the point, else null. */
  hitTest(point: THREE.Vector3, radius: number): Target | null {
    let best: Target | null = null;
    let bestD = Infinity;
    const scratch = new THREE.Vector3();
    for (const t of this.targets) {
      if (!t.alive) continue;
      // Sphere center sits at torso height for troopers, mid-body otherwise.
      scratch.copy(t.position);
      scratch.y += t.radius * 0.6;
      const r = t.radius + radius;
      if (scratch.distanceToSquared(point) <= r * r) {
        const d = scratch.distanceToSquared(point);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
    }
    return best;
  }

  // -------------------------------------------------------------- spawning

  private makeTarget(near: THREE.Vector3): Target | null {
    for (let attempt = 0; attempt < 24; attempt++) {
      // Clustered placement: bias toward a random anchor so squads and
      // villages hold together instead of salt-and-pepper scatter.
      const anchorA = this.rand() * Math.PI * 2;
      const anchorD = 40 + this.rand() * (TARGET_RADIUS - 60);
      const ax = near.x + Math.cos(anchorA) * anchorD;
      const az = near.z + Math.sin(anchorA) * anchorD;

      const kind = this.pickKind();
      const x = ax + (this.rand() - 0.5) * 36;
      const z = az + (this.rand() - 0.5) * 36;
      const h = this.terrain.heightAt(x, z);
      if (h <= SEA + 0.5) continue; // no floating villages

      const group = this.buildMesh(kind);
      if (!group) continue;
      group.position.set(x, h, z);
      group.rotation.y = this.rand() * Math.PI * 2;

      const friendly = this.rand() < 0.45;
      const faction: Faction = friendly ? 'friendly' : 'hostile';
      this.tint(group, faction);

      const radius = kind === 'vehicle' ? 2.4 : kind === 'hut' ? 2.0 : 0.7;
      const hp = kind === 'vehicle' ? 60 : kind === 'hut' ? 40 : 12;
      const t: Target = {
        kind,
        faction,
        group,
        position: new THREE.Vector3(x, h, z),
        radius,
        hp,
        maxHp: hp,
        alive: true,
        dying: 0,
      };
      // Squads: troopers stand near a buddy so it reads as a patrol.
      if (kind === 'trooper' && this.rand() < 0.7) {
        const a = this.rand() * Math.PI * 2;
        const d = 2.5 + this.rand() * 3;
        const bx = x + Math.cos(a) * d;
        const bz = z + Math.sin(a) * d;
        const bh = this.terrain.heightAt(bx, bz);
        if (bh > SEA) {
          const buddy = this.buildMesh('trooper');
          if (buddy) {
            // Local offset from the squad leader; dies with the parent.
            buddy.position.set(bx - x, bh - h, bz - z);
            buddy.rotation.y = this.rand() * Math.PI * 2;
            this.tint(buddy, faction);
            group.add(buddy);
          }
        }
      }
      return t;
    }
    return null;
  }

  private pickKind(): TargetKind {
    const r = this.rand();
    if (r < 0.5) return 'trooper';
    if (r < 0.8) return 'hut';
    return 'vehicle';
  }

  /** Low-poly mesh for each kind, standing on y=0 (placed at ground height). */
  private buildMesh(kind: TargetKind): THREE.Group | null {
    const g = new THREE.Group();
    if (kind === 'trooper') {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.7, 3, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }));
      body.position.y = 0.75;
      g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshLambertMaterial({ color: 0x8a6f52 }));
      head.position.y = 1.5;
      g.add(head);
      const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.9), new THREE.MeshLambertMaterial({ color: 0x2b2b2b }));
      rifle.position.set(0.2, 1.05, -0.3);
      g.add(rifle);
    } else if (kind === 'hut') {
      const walls = new THREE.Mesh(new THREE.BoxGeometry(3, 1.8, 3), new THREE.MeshLambertMaterial({ color: 0xffffff }));
      walls.position.y = 0.9;
      g.add(walls);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.4, 4), new THREE.MeshLambertMaterial({ color: 0x6d5a3a }));
      roof.position.y = 2.5;
      roof.rotation.y = Math.PI / 4;
      g.add(roof);
    } else {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.1, 2), new THREE.MeshLambertMaterial({ color: 0xffffff }));
      hull.position.y = 0.75;
      g.add(hull);
      const turret = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 1.4), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
      turret.position.y = 1.6;
      g.add(turret);
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 6), new THREE.MeshLambertMaterial({ color: 0x2b2b2b }));
      gun.rotation.x = Math.PI / 2;
      gun.position.set(0, 1.7, -1.2);
      g.add(gun);
      for (const side of [-1, 1]) {
        const track = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.5, 0.5), new THREE.MeshLambertMaterial({ color: 0x1f1f1f }));
        track.position.set(0, 0.3, side * 1.05);
        g.add(track);
      }
    }
    return g;
  }

  /** Faction colors: Marines in olive green, aggressors in rust red.
   *  Hut roofs stay thatch; everything else takes the faction color. */
  private tint(group: THREE.Group, faction: Faction): void {
    const color = faction === 'friendly' ? 0x4c6b3c : 0x8a3b2a;
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const m = obj.material as THREE.MeshLambertMaterial;
      // Skip pre-darkened parts (rifles, tracks, gun barrels).
      if (m.color.getHex() === 0x2b2b2b || m.color.getHex() === 0x1f1f1f) return;
      m.color.setHex(color);
    });
  }
}