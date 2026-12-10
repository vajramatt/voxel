// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import {
  GUN_MAG_SIZE,
  GUN_RELOAD_SECONDS,
  GUN_ROUNDS_PER_SEC,
  ROCKET_COOLDOWN,
  ROCKET_SPEED,
} from './constants.ts';
import type { Cockpit } from './cockpit.ts';
import type { MissionAudio } from './audio.ts';
import type { TargetField } from './targets.ts';
import type { Terrain } from './terrain.ts';

/**
 * The weapons: a chin-gun with tracers and rockets with explosions.
 *
 * Aiming is where the camera looks. Each shot marches a ray through the
 * world in short steps, stopping at the first ground contact or target
 * bounding sphere, so tracers land where the reticle sits. Ammo is finite
 * per magazine and regenerates slowly — enough to keep shooting, never
 * enough to spray forever.
 */

interface Tracer {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number; // 0..1 along the path
  speed: number;
  active: boolean;
}

interface Flash {
  mesh: THREE.Mesh;
  t: number;
  active: boolean;
}

interface Rocket {
  mesh: THREE.Group;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}

const TRACER_POOL = 48;
const FLASH_POOL = 24;
const ROCKET_POOL = 8;
const GUN_DAMAGE = 4;
const ROCKET_DAMAGE = 45;
const ROCKET_SPLASH = 9;
const TRACER_SPEED = 800;
const ROCKET_REGEN_SECONDS = 14;
const MAX_ROCKETS = 12;

export class Weapons {
  /** Live ammo state, read by the cockpit MFD and the HUD each frame. */
  gun = GUN_MAG_SIZE;
  gunReloading = false;
  rockets = MAX_ROCKETS;
  /** Camera position, refreshed each frame in update(); used for ranging
   *  the aim ray and attenuating explosion sound. */
  origin = new THREE.Vector3();
  /** Called when a shot strikes the ground, in world units. The caller owns
   *  what the land does about it: rockets carve craters, both kinds fell
   *  trees. Direct target hits leave the ground alone. */
  onImpact?: (at: THREE.Vector3, kind: 'gun' | 'rocket') => void;

  private gunTimer = 0;
  private reloadTimer = 0;
  private rocketCooldown = 0;
  private rocketRegen = 0;
  private tracers: Tracer[] = [];
  private flashes: Flash[] = [];
  private rocketsInFlight: Rocket[] = [];
  private muzzle = new THREE.Vector3();
  private light: THREE.PointLight;

  constructor(
    private scene: THREE.Scene,
    private cockpit: Cockpit,
    private terrain: Terrain,
    private targets: TargetField,
    private audio: MissionAudio,
  ) {
    this.light = new THREE.PointLight(0xffa040, 0, 60, 1.6);
    this.light.visible = false;
    scene.add(this.light);
    this.buildPools();
  }

  private buildPools(): void {
    const tracerGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 4);
    tracerGeo.translate(0, 0.5, 0); // origin at the tail, stretched forward
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    for (let i = 0; i < TRACER_POOL; i++) {
      const mesh = new THREE.Mesh(tracerGeo, tracerMat.clone());
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, speed: 0, active: false });
    }

    const flashGeo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < FLASH_POOL; i++) {
      const mesh = new THREE.Mesh(
        flashGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffb050,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      mesh.visible = false;
      this.scene.add(mesh);
      this.flashes.push({ mesh, t: 0, active: false });
    }

    for (let i = 0; i < ROCKET_POOL; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.7, 6),
        new THREE.MeshBasicMaterial({ color: 0x9aa08a, fog: false }),
      );
      body.rotation.x = Math.PI / 2;
      g.add(body);
      const nose = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.25, 6),
        new THREE.MeshBasicMaterial({ color: 0x55604a, fog: false }),
      );
      nose.rotation.x = -Math.PI / 2;
      nose.position.z = -0.45;
      g.add(nose);
      g.visible = false;
      this.scene.add(g);
      this.rocketsInFlight.push({ mesh: g, vel: new THREE.Vector3(), life: 0, active: false });
    }
  }

  /**
   * Advance weapons. `gunHeld` fires the chin gun continuously; `rocketFire`
   * is a one-shot request (cleared after use). `aim` is the world-space
   * direction the camera is looking.
   */
  update(dt: number, camera: THREE.Camera, aim: THREE.Vector3, gunHeld: boolean, rocketFire: boolean): void {
    camera.getWorldPosition(this.origin);
    this.cockpit.muzzleWorld(this.muzzle);

    // --- Chin gun -------------------------------------------------------
    if (this.gunReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.gunReloading = false;
        this.gun = GUN_MAG_SIZE;
      }
    } else if (gunHeld) {
      this.gunTimer -= dt;
      while (this.gunTimer <= 0 && this.gun > 0) {
        this.gunTimer += 1 / GUN_ROUNDS_PER_SEC;
        this.fireGun(aim);
      }
      if (this.gun <= 0) {
        this.gunReloading = true;
        this.reloadTimer = GUN_RELOAD_SECONDS;
      }
    } else {
      // Settle the accumulator so the first burst after a pause is tight.
      this.gunTimer = 0;
      // Slow trickle regeneration so you are never fully dry.
      this.gun = Math.min(GUN_MAG_SIZE, this.gun + dt * 6);
    }

    // --- Rockets ----------------------------------------------------------
    this.rocketCooldown = Math.max(0, this.rocketCooldown - dt);
    if (rocketFire && this.rockets > 0 && this.rocketCooldown <= 0) {
      this.fireRocket(camera, aim);
    }
    if (this.rockets < MAX_ROCKETS) {
      this.rocketRegen += dt;
      if (this.rocketRegen >= ROCKET_REGEN_SECONDS) {
        this.rocketRegen = 0;
        this.rockets++;
      }
    }

    // --- Move tracers, flashes, rockets -----------------------------------
    for (const tr of this.tracers) {
      if (!tr.active) continue;
      tr.t += (dt * tr.speed) / tr.from.distanceTo(tr.to);
      if (tr.t >= 1) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }
      tr.mesh.position.lerpVectors(tr.from, tr.to, tr.t);
    }
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / 0.35;
      if (k >= 1) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      f.mesh.scale.setScalar(0.4 + k * 2.4);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    }
    for (const r of this.rocketsInFlight) {
      if (!r.active) continue;
      r.life -= dt;
      r.vel.y -= 9 * dt; // gentle gravity so rockets arc like real ones
      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.lookAt(r.mesh.position.clone().add(r.vel));
      r.mesh.rotateY(Math.PI); // model's nose points down -Z
      const p = r.mesh.position;
      const ground = this.terrain.heightAt(p.x, p.z);
      const hitTarget = this.targets.hitTest(p, 0.8);
      if (r.life <= 0 || p.y <= ground || hitTarget) {
        r.active = false;
        r.mesh.visible = false;
        const grounded = p.y <= ground;
        this.explode(p, hitTarget ? ROCKET_DAMAGE : 0);
        if (grounded) this.onImpact?.(p.clone(), 'rocket');
      }
    }

    // Explosion light fades out.
    this.light.intensity = Math.max(0, this.light.intensity - dt * 90);
    if (this.light.intensity <= 0) this.light.visible = false;
  }

  private fireGun(aim: THREE.Vector3): void {
    if (this.gun < 1) return;
    this.gun -= 1;
    this.audio.gunshot();

    const impact = this.marchRay(aim);
    // A miss still draws a tracer, just far out into the sky.
    const end = impact ?? aim.clone().multiplyScalar(320).add(this.origin);
    const tr = this.tracers.find((x) => !x.active);
    if (tr) {
      tr.active = true;
      tr.from.copy(this.muzzle);
      tr.to.copy(end);
      tr.t = 0;
      tr.speed = TRACER_SPEED;
      tr.mesh.visible = true;
      tr.mesh.position.copy(this.muzzle);
      // Stretch the tracer along its path.
      const len = Math.min(this.muzzle.distanceTo(end), 6);
      tr.mesh.scale.set(1, len, 1);
      tr.mesh.lookAt(end);
      tr.mesh.rotateX(Math.PI / 2); // cylinder grows along +Z after lookAt
    }

    if (impact) {
      const t = this.targets.hitTest(impact, 0.6);
      if (t) this.targets.damage(t, GUN_DAMAGE);
      else this.onImpact?.(impact, 'gun');
      this.spawnFlash(impact, 0.5);
    }
  }

  private fireRocket(camera: THREE.Camera, aim: THREE.Vector3): void {
    const r = this.rocketsInFlight.find((x) => !x.active);
    if (!r) return;
    this.rockets--;
    this.rocketCooldown = ROCKET_COOLDOWN;
    this.audio.rocketLaunch();

    camera.getWorldPosition(r.mesh.position);
    r.mesh.position.addScaledVector(aim, 2.5); // leave the stub wing area
    r.mesh.position.y -= 0.5;
    r.vel.copy(aim).multiplyScalar(ROCKET_SPEED);
    r.life = 5;
    r.active = true;
    r.mesh.visible = true;
  }

  /** March the aim ray until it hits the ground or a target; returns the
   *  impact point (cloned), or null if nothing was hit within range. */
  private marchRay(dir: THREE.Vector3): THREE.Vector3 | null {
    const step = 4;
    const p = new THREE.Vector3();
    for (let d = 8; d < 320; d += step) {
      p.copy(dir).multiplyScalar(d);
      // Ray origin is the camera; the caller passes a world-space direction
      // relative to the camera, so add the camera position back in.
      p.add(this.origin);
      if (p.y <= this.terrain.heightAt(p.x, p.z)) return p.clone();
      if (this.targets.hitTest(p, 0.6)) return p.clone();
    }
    return null;
  }

  private spawnFlash(at: THREE.Vector3, scale: number): void {
    const f = this.flashes.find((x) => !x.active);
    if (!f) return;
    f.active = true;
    f.t = 0;
    f.mesh.visible = true;
    f.mesh.position.copy(at);
    f.mesh.scale.setScalar(scale);
    (f.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
  }

  /** Rocket detonation: flash, light, boom, and splash damage. */
  private explode(at: THREE.Vector3, directDamage: number): void {
    this.audio.explosion(Math.min(1, at.distanceTo(this.origin) / 300));
    this.spawnFlash(at, 1.6);
    this.light.position.copy(at);
    this.light.intensity = 26;
    this.light.visible = true;

    // Direct hit first.
    const direct = this.targets.hitTest(at, 1.2);
    if (direct) this.targets.damage(direct, directDamage || ROCKET_DAMAGE);
    // Splash: everything within ROCKET_SPLASH units takes partial damage.
    for (const t of this.targets.targets) {
      if (!t.alive || t === direct) continue;
      if (t.position.distanceTo(at) <= ROCKET_SPLASH) {
        this.targets.damage(t, ROCKET_DAMAGE * 0.5);
      }
    }
  }
}