// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { SEA, WORLD_H } from './constants.ts';
import type { Terrain } from './terrain.ts';

const ACCEL = 42;
const DRAG = 1.55;
const MAX_SPEED = 30;
const CEILING = WORLD_H - 14;
const SENS = 0.0022;
const PITCH_LIMIT = 1.35;

/**
 * Calm free flight: mouse look under pointer lock, WASD to move,
 * space/shift to rise and sink. Velocity is smoothed with drag, and the
 * craft is softly kept above the terrain — nothing here can crash.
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

  constructor(cam: THREE.PerspectiveCamera, dom: HTMLElement, terrain: Terrain) {
    this.cam = cam;
    this.dom = dom;
    this.terrain = terrain;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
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

  setEnabled(v: boolean): void {
    this.enabled = v;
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
    this.vel.y += v * ACCEL * 0.75 * dt;
    this.vel.multiplyScalar(Math.exp(-DRAG * dt));

    const speed = this.vel.length();
    if (speed > MAX_SPEED) this.vel.multiplyScalar(MAX_SPEED / speed);

    const p = this.cam.position;
    p.addScaledVector(this.vel, dt);

    // Soft floor: drift up to stay above terrain and water.
    const ground = Math.max(this.terrain.heightAt(p.x, p.z), SEA) + 2.3;
    if (p.y < ground) {
      p.y += (ground - p.y) * (1 - Math.exp(-7 * dt));
      if (this.vel.y < 0) this.vel.y *= 0.3;
    }
    if (p.y > CEILING) {
      p.y = CEILING;
      if (this.vel.y > 0) this.vel.y = 0;
    }

    this.cam.rotation.set(this.pitch, this.yaw, 0);
  }
}