// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { SEA, WORLD_H } from './constants.ts';
import type { Terrain } from './terrain.ts';

// Gentle, forgiving flight: moderate acceleration, strong drag so the craft
// settles quickly when keys are released, and a soft terrain floor.
const ACCEL = 26;
const VERT_ACCEL = 20;
const DRAG = 2.2;
const MAX_SPEED = 22;
const CEILING = WORLD_H - 14;
const SENS = 0.0021;
const PITCH_LIMIT = 1.25;
const CLEARANCE = 3; // world units kept above ground/water
const BANK_MAX = 0.09; // radians of bank while strafing (~5°)
// Critically damped spring for the collective's altitude hold.
const HOLD_K = 6;
const HOLD_C = 2 * Math.sqrt(HOLD_K);

/** Snapshot of flight state for the cockpit HUD, reused every frame. */
export interface HudState {
  heading: number; // degrees, 0 = north
  pitchDeg: number; // camera pitch in degrees, positive = up
  bank: number; // degrees, positive = right bank
  speed: number; // world units per second
  alt: number; // camera altitude in world units
  climb: number; // vertical velocity, world units per second
  x: number; // camera world position, origin for the radar
  z: number;
  fx: number; // velocity direction in camera space (x / -z)
  fy: number; // velocity direction in camera space (y / -z)
  fpm: boolean; // whether the flight-path marker should draw
  pitchIn: number; // smoothed controls, for the cyclic
  rollIn: number;
  climbIn: number;
  altHold: boolean; // true while the collective is holding altitude
}

/**
 * Flight and weapons input from the seat of an attack helicopter: mouse
 * look under pointer lock, WASD to move, space/shift to rise and sink,
 * left mouse button holds the chin gun, right button fires a rocket.
 * Velocity is smoothed with drag, the craft banks gently into strafes and
 * bobs on the rotor when hovering — and the collective holds altitude on
 * its own, so the ship stays level unless the pilot moves it. It is softly
 * kept above the terrain, so nothing here can crash.
 */
export class Flight {
  private yaw = 0;
  private pitch = -0.05;
  private vel = new THREE.Vector3();
  private keys = new Set<string>();
  private enabled = false;
  private cam: THREE.PerspectiveCamera;
  private dom: HTMLElement;
  private terrain: Terrain;

  private gunHeld = false;
  private rocketFire = false;

  private bank = 0;
  private pitchIn = 0;
  private rollIn = 0;
  private climbIn = 0;
  private bobT = 0;

  // Altitude hold: the reference altitude the collective keeps, or null when
  // the pilot is actively climbing/sinking (or not flying at all).
  private holdAlt: number | null = null;

  private readonly hud: HudState = {
    heading: 0,
    pitchDeg: 0,
    bank: 0,
    speed: 0,
    alt: 0,
    climb: 0,
    x: 0,
    z: 0,
    fx: 0,
    fy: 0,
    fpm: false,
    pitchIn: 0,
    rollIn: 0,
    climbIn: 0,
    altHold: false,
  };
  private readonly tmp = new THREE.Vector3();
  private readonly invQ = new THREE.Quaternion();

  constructor(cam: THREE.PerspectiveCamera, dom: HTMLElement, terrain: Terrain) {
    this.cam = cam;
    this.dom = dom;
    this.terrain = terrain;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled || document.pointerLockElement !== this.dom) return;
    this.yaw -= e.movementX * SENS;
    this.pitch -= e.movementY * SENS;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch));
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled || document.pointerLockElement !== this.dom) return;
    if (e.button === 0) this.gunHeld = true;
    if (e.button === 2) this.rocketFire = true;
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.gunHeld = false;
  };

  setEnabled(v: boolean): void {
    this.enabled = v;
    if (!v) {
      this.gunHeld = false;
      this.rocketFire = false;
      this.holdAlt = null;
    }
  }

  /** True while the left mouse button is held (chin gun firing). */
  get gun(): boolean {
    return this.gunHeld;
  }

  /** One-shot rocket request; clears itself when consumed. */
  consumeRocketFire(): boolean {
    const f = this.rocketFire;
    this.rocketFire = false;
    return f;
  }

  /** Point the camera at a world position (used for the opening shot). */
  lookAt(target: THREE.Vector3): void {
    const p = this.cam.position;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = Math.max(
      -0.5,
      Math.min(0.5, Math.atan2(target.y - p.y, Math.hypot(dx, dz)) * 0.7),
    );
  }

  private held(...codes: string[]): boolean {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  /** 0..1 fraction of top speed, for rotor audio and cockpit vibration. */
  get speed01(): number {
    return Math.min(1, this.vel.length() / MAX_SPEED);
  }

  get hudState(): HudState {
    return this.hud;
  }

  update(dt: number): void {
    let f = 0;
    let s = 0;
    let v = 0;
    if (this.enabled) {
      if (this.held('KeyW', 'ArrowUp')) f += 1;
      if (this.held('KeyS', 'ArrowDown')) f -= 1;
      if (this.held('KeyD', 'ArrowRight')) s += 1;
      if (this.held('KeyA', 'ArrowLeft')) s -= 1;
      if (this.held('Space')) v += 1;
      if (this.held('ShiftLeft', 'ShiftRight')) v -= 1;
    }

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // forward = (-sin, 0, -cos), right = (cos, 0, -sin)
    let ax = -sin * f + cos * s;
    let az = -cos * f - sin * s;
    const len = Math.hypot(ax, az);
    if (len > 0) {
      ax /= len;
      az /= len;
    }
    this.vel.x += ax * ACCEL * dt;
    this.vel.z += az * ACCEL * dt;
    this.vel.y += v * VERT_ACCEL * dt;

    // Collective altitude hold: with no vertical input a critically damped
    // spring eases the ship back to the altitude it was holding. Climbing or
    // sinking with space/shift releases the hold; it re-arms on release.
    if (v === 0) {
      if (this.holdAlt === null) this.holdAlt = this.cam.position.y;
      const err = this.holdAlt - this.cam.position.y;
      this.vel.y += (err * HOLD_K - this.vel.y * HOLD_C) * dt;
    } else {
      this.holdAlt = null;
    }

    this.vel.multiplyScalar(Math.exp(-DRAG * dt));

    const speed = this.vel.length();
    if (speed > MAX_SPEED) this.vel.multiplyScalar(MAX_SPEED / speed);

    const p = this.cam.position;
    p.addScaledVector(this.vel, dt);

    // Soft floor: drift up to stay above terrain and water.
    const ground = Math.max(this.terrain.heightAt(p.x, p.z), SEA) + CLEARANCE;
    if (p.y < ground) {
      p.y += (ground - p.y) * (1 - Math.exp(-7 * dt));
      if (this.vel.y < 0) this.vel.y *= 0.3;
      // Let the hold ride the floor up over rising terrain instead of
      // fighting it every frame.
      if (this.holdAlt !== null) this.holdAlt = Math.max(this.holdAlt, ground);
    }
    if (p.y > CEILING) {
      p.y = CEILING;
      if (this.vel.y > 0) this.vel.y = 0;
      if (this.holdAlt !== null) this.holdAlt = CEILING;
    }

    // Smoothed control inputs drive the sticks, bank, and hover bob.
    const k = 1 - Math.exp(-6 * dt);
    this.pitchIn += (v - this.pitchIn) * k;
    this.rollIn += (s - this.rollIn) * k;
    this.climbIn += (v - this.climbIn) * k;
    this.bank += (s * BANK_MAX - this.bank) * k;

    this.bobT += dt * (1.4 + speed * 0.06);
    const hover = Math.max(0, 1 - speed / 3);
    const bob =
      hover * (Math.sin(this.bobT * 1.7) * 0.05 + Math.sin(this.bobT * 2.9 + 1.3) * 0.025);
    const rock = hover * Math.sin(this.bobT * 0.8) * 0.006;

    this.cam.rotation.set(this.pitch, this.yaw, -this.bank + rock + bob * 0.1);
    // The bob is a visual offset only; never let it accumulate into position.
    this.cam.position.y = p.y + bob;

    this.fillHud(speed);
  }

  private fillHud(speed: number): void {
    const h = this.hud;
    h.heading = (((-this.yaw * 180) / Math.PI) % 360 + 360) % 360;
    h.pitchDeg = (this.pitch * 180) / Math.PI;
    h.bank = (-this.bank * 180) / Math.PI; // positive = right bank
    h.speed = speed;
    h.alt = this.cam.position.y;
    h.climb = this.vel.y;
    h.x = this.cam.position.x;
    h.z = this.cam.position.z;
    h.pitchIn = this.pitchIn;
    h.rollIn = this.rollIn;
    h.climbIn = this.climbIn;
    h.altHold = this.holdAlt !== null;

    // Velocity direction in camera space, for the flight-path marker.
    this.tmp.copy(this.vel);
    this.invQ.copy(this.cam.quaternion).invert();
    this.tmp.applyQuaternion(this.invQ);
    h.fpm = speed > 2 && this.tmp.z < -0.5;
    if (h.fpm) {
      h.fx = this.tmp.x / -this.tmp.z;
      h.fy = this.tmp.y / -this.tmp.z;
    }
  }
}