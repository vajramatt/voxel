// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import * as THREE from 'three';
import { GUN_MAG_SIZE, GUN_RELOAD_SECONDS, TARGET_RADIUS } from './constants.ts';
import type { Target } from './targets.ts';

/** Per-frame state for the cockpit screens. */
interface ScreenState {
  heading: number;
  alt: number;
  speed: number;
  climb: number;
  gun: number;
  gunReloading: boolean;
  rockets: number;
  x: number; // ownship world position, origin for the tactical scope
  z: number;
  contacts: readonly Target[];
}

/**
 * The AH-64 cockpit, built as real geometry parented to the camera so it is
 * always in view. The camera sits in the seat: the canopy bows frame the
 * horizon, the instrument panel sits low and close, side consoles and cyclic
 * stick flank the view, and the chin gun hangs under the nose.
 *
 * All materials are unlit (MeshBasicMaterial) so the cockpit keeps its
 * phosphor-and-floodlight look and ignores scene fog. Screens are small
 * canvases repainted at ~15 fps rather than shaders — cheap and readable.
 */
export class Cockpit {
  readonly group = new THREE.Group();

  private mfd: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture };
  private rfd: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture };
  private cyclic = new THREE.Group();
  private collective = new THREE.Group();
  private paintTimer = 0;
  private sway = 0;
  // Live annunciator lamps: master caution pulses while the gun reloads,
  // the nav lamp breathes slowly.
  private cautionMat: THREE.MeshBasicMaterial;
  private navMat: THREE.MeshBasicMaterial;

  constructor(camera: THREE.Camera) {
    camera.add(this.group);

    this.mfd = this.makeScreen(256, 192);
    this.rfd = this.makeScreen(256, 192);
    this.cautionMat = this.mat(0x241a08);
    this.navMat = this.mat(0x14210f);

    this.buildFrame();
    this.buildPanel();
    this.buildPedestal();
    this.buildConsoles();
    this.buildChinGun();
  }

  /** Repaint the animated screens and shake the airframe. Called per frame. */
  update(dt: number, time: number, s: ScreenState): void {
    // Rotor shake: tiny high-frequency jitter of the whole cockpit.
    this.sway = Math.sin(time * 31) * 0.0016 + Math.sin(time * 17.3) * 0.0011;
    this.group.position.set(this.sway, this.sway * 0.7, 0);

    // Controls track the flight input, same signals as the HUD.
    this.cyclic.rotation.x = -0.14 + THREE.MathUtils.clamp(-s.climb * 0.5, -0.5, 0.5);
    this.cyclic.rotation.z = 0.08;
    this.collective.rotation.y = THREE.MathUtils.clamp(s.speed * 0.4, 0, 0.4);

    // Annunciators: master caution pulses amber while the gun is reloading.
    this.cautionMat.color.setHex(
      s.gunReloading ? (Math.sin(time * 9) > 0 ? 0xd98f2b : 0x5a3d10) : 0x241a08,
    );
    this.navMat.color.setHex(Math.sin(time * 1.6) > 0 ? 0x3fae54 : 0x16281a);

    this.paintTimer -= dt;
    if (this.paintTimer <= 0) {
      this.paintTimer = 1 / 15;
      this.paintMfd(s);
      this.paintRfd(s);
    }
  }

  /** Chin-gun muzzle in world space — tracer origin. */
  muzzleWorld(target: THREE.Vector3): THREE.Vector3 {
    target.set(0, -0.62, -1.9);
    this.group.updateWorldMatrix(true, false);
    return target.applyMatrix4(this.group.matrixWorld);
  }

  // -------------------------------------------------------------- structure

  private mat(color: number, opts: { transparent?: boolean; opacity?: number } = {}): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ color, fog: false });
    if (opts.transparent) {
      m.transparent = true;
      m.opacity = opts.opacity ?? 1;
    }
    return m;
  }

  /** Canopy bows, nose bowl, door frames, seat rails — everything that
   *  envelopes the seat. Dark olive drab with faint edge highlight strips. */
  private buildFrame(): void {
    const g = this.group;
    const frame = this.mat(0x23281c);
    const edge = this.mat(0x39412c);

    const bow = (pts: THREE.Vector3[], r = 0.045): void => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, r, 6, false), frame);
      g.add(tube);
    };

    // Canopy frame: two rails sweep up from the door sills over the seat and
    // meet at the windscreen header (no center bow — the Apache has none).
    for (const side of [-1, 1]) {
      bow([
        new THREE.Vector3(side * 0.86, -0.42, 0.9),
        new THREE.Vector3(side * 0.84, 0.55, 0.1),
        new THREE.Vector3(side * 0.76, 0.62, -0.8),
        new THREE.Vector3(side * 0.42, 0.62, -0.9),
      ], 0.028);
      // Door frame verticals just outside the field of view edge.
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.5, 0.09), frame);
      post.position.set(side * 0.95, -0.15, 0.2);
      g.add(post);
      // Door skin below the window line.
      const skin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 2.6), this.mat(0x1c2116));
      skin.position.set(side * 0.96, -0.95, -0.2);
      g.add(skin);
    }

    // Windscreen frame: header bar across the top, then two thin side posts
    // down to the nose — no center post, so the gun-sight view stays clean.
    bow([
      new THREE.Vector3(-0.42, 0.62, -0.9),
      new THREE.Vector3(0, 0.63, -0.92),
      new THREE.Vector3(0.42, 0.62, -0.9),
    ], 0.028);
    for (const side of [-1, 1]) {
      bow([
        new THREE.Vector3(side * 0.42, 0.62, -0.9),
        new THREE.Vector3(side * 0.34, 0.3, -1.35),
        new THREE.Vector3(side * 0.26, 0.02, -1.62),
      ], 0.025);
    }

    // Rear bulkhead behind the seat so turning around isn't the void.
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.6, 0.08), this.mat(0x1a1f14));
    back.position.set(0, -0.1, 1.15);
    g.add(back);

    // Floor pan and seat rails.
    const floor = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 2.6), this.mat(0x161a11));
    floor.position.set(0, -1.28, -0.1);
    g.add(floor);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 2.2), edge);
      rail.position.set(side * 0.34, -1.2, 0.3);
      g.add(rail);
    }

    // Nose bowl curving up from the panel to the windscreen base. Kept low
    // and narrow so it reads as the nose below the horizon, not a visor.
    const nose = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.4, 1.1, 20, 1, true, Math.PI * 0.15, Math.PI * 0.7),
      this.mat(0x20261a),
    );
    nose.rotation.z = Math.PI / 2;
    nose.rotation.y = Math.PI / 2;
    nose.position.set(0, -0.72, -1.95);
    nose.material.side = THREE.DoubleSide;
    g.add(nose);

    // Faint canopy glass tint over the windscreen: a barely-there wash so
    // the forward view reads as "through glass" without hiding anything.
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1.15),
      new THREE.MeshBasicMaterial({
        color: 0x9db8a4,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      }),
    );
    glass.position.set(0, 0.3, -1.26);
    glass.rotation.x = 0.88;
    g.add(glass);

    // No glare-shield hood: any slab over the panel either crops the screens
    // from the seat or blocks the horizon. The panel's own top edge, lit with
    // a highlight strip (see buildPanel), carries the silhouette instead.
  }

  /** Instrument panel: MFD left, RFD right, radio stack and annunciator
   *  lamps between, push-buttons and breakers along the lower edge. Every
   *  detail is placed on the tilted face via surf() so it sits flush. */
  private buildPanel(): void {
    const g = this.group;
    const TILT = -0.42;
    // z of the tilted panel face at world height y — details placed on this
    // plane sit flush with the tilted slab.
    const surf = (y: number): number => -1.2726 - 0.447 * (y + 0.52);

    // Panel face, tilted up toward the pilot.
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.62, 0.06), this.mat(0x191d13));
    panel.position.set(0, -0.52, -1.3);
    panel.rotation.x = TILT;
    g.add(panel);

    // Highlight strip along the top edge: with no glare shield, the panel's
    // own silhouette carries the top of the instrument stack.
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.02, 0.02), this.mat(0x39412c));
    strip.position.set(0, -0.225, -1.396);
    strip.rotation.x = TILT;
    g.add(strip);

    // Left MFD, right RFD, each in a raised bezel.
    const screenIn = (screen: { texture: THREE.CanvasTexture }, x: number): void => {
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.024), this.mat(0x11140d));
      bezel.position.set(x, -0.47, surf(-0.47) - 0.006);
      bezel.rotation.x = TILT;
      g.add(bezel);
      const scr = this.screenMesh(screen, 0.4, 0.3);
      scr.position.set(x, -0.47, surf(-0.47) + 0.007);
      scr.rotation.x = TILT;
      g.add(scr);
    };
    screenIn(this.mfd, -0.34);
    screenIn(this.rfd, 0.34);

    // Center stack: radio box with knobs, then the annunciator lamp grid.
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.05), this.mat(0x232a1c));
    radio.position.set(0, -0.35, surf(-0.35) - 0.019);
    radio.rotation.x = TILT;
    g.add(radio);
    for (let i = 0; i < 3; i++) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 8), this.mat(0x4a5438));
      knob.rotation.x = Math.PI / 2 + TILT;
      knob.position.set(-0.08 + i * 0.08, -0.35, surf(-0.35));
      g.add(knob);
    }

    // Annunciator grid: 4 x 2 lamps. Master caution pulses amber while the
    // gun reloads; the nav lamp breathes green (both driven in update()).
    const lampGeo = new THREE.BoxGeometry(0.042, 0.03, 0.018);
    const lampOff = this.mat(0x0c120a);
    const lamps: Array<[number, number, THREE.MeshBasicMaterial]> = [
      [-0.09, -0.5, lampOff], [-0.03, -0.5, this.cautionMat],
      [0.03, -0.5, lampOff], [0.09, -0.5, lampOff],
      [-0.09, -0.55, lampOff], [-0.03, -0.55, lampOff],
      [0.03, -0.55, this.navMat], [0.09, -0.55, lampOff],
    ];
    for (const [x, y, m] of lamps) {
      const lamp = new THREE.Mesh(lampGeo, m);
      lamp.position.set(x, y, surf(y) - 0.003);
      lamp.rotation.x = TILT;
      g.add(lamp);
    }

    // Push-button row along the lower edge: armament and utilities.
    for (let i = 0; i < 8; i++) {
      const btn = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.032, 0.016),
        this.mat(i === 2 || i === 5 ? 0x3a4430 : 0x232a1c),
      );
      btn.position.set(-0.28 + i * 0.105, -0.7, surf(-0.7) + 0.002);
      btn.rotation.x = TILT;
      g.add(btn);
    }

    // Circuit-breaker panel: a row of tiny pull-to-fire switches.
    const brkGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.016, 8);
    for (let i = 0; i < 6; i++) {
      const brk = new THREE.Mesh(brkGeo, this.mat(i % 2 ? 0x4a5438 : 0x2c3324));
      brk.rotation.x = Math.PI / 2 + TILT;
      brk.position.set(-0.6 + i * 0.045, -0.7, surf(-0.7));
      g.add(brk);
    }
  }

  /** Center pedestal between the knees: throttle levers, switch rows, and
   *  the armament panel. It sits mostly below the sight line — its job is to
   *  plug the gap between the panel's lower edge and the floor so the bottom
   *  of the view never opens into the void. */
  private buildPedestal(): void {
    const g = this.group;

    // Pedestal body, floor to just under the panel.
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.75), this.mat(0x1d2216));
    body.position.set(0, -1.06, -0.88);
    g.add(body);

    // Flat top deck. Kept level and low so its back edge stays just under
    // the panel's bottom edge instead of poking into the forward view.
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.72), this.mat(0x232a1c));
    deck.position.set(0, -0.845, -0.88);
    g.add(deck);

    // Twin throttle levers with ball grips.
    for (const side of [-1, 1]) {
      const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.15, 8), this.mat(0x2e3524));
      lever.position.set(side * 0.07, -0.77, -0.72);
      lever.rotation.x = 0.25;
      g.add(lever);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), this.mat(0x11140d));
      ball.position.set(side * 0.07, -0.7, -0.738);
      g.add(ball);
    }

    // Switch row and the gun/rocket armament levers on the deck.
    for (let i = 0; i < 4; i++) {
      const sw = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.03, 6), this.mat(0x4a5438));
      sw.position.set(-0.12 + i * 0.08, -0.82, -0.98);
      sw.rotation.x = 0.4;
      g.add(sw);
    }
    const armLever = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.18, 8), this.mat(0x2e3524));
    armLever.position.set(0.14, -0.76, -0.9);
    armLever.rotation.x = -0.2;
    g.add(armLever);
  }

  /** Side consoles and flight controls. The cyclic and collective are raised
   *  so their grips sit inside the forward field of view (|y|/|z| < tan 35°)
   *  — the pilot sees the controls in the lower corners, not below the frame. */
  private buildConsoles(): void {
    const g = this.group;

    // --- cyclic stick (right): rises from a console, grip at the top ---
    this.cyclic.position.set(0.49, -0.93, -0.61);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.5, 8), this.mat(0x2e3524));
    stick.position.y = 0.25;
    this.cyclic.add(stick);
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), this.mat(0x11140d));
    grip.position.y = 0.52;
    grip.scale.y = 1.25;
    this.cyclic.add(grip);
    const horn = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 6, 12, Math.PI), this.mat(0x11140d));
    horn.position.set(0, 0.45, -0.035);
    this.cyclic.add(horn);
    g.add(this.cyclic);

    // Console the cyclic rises from.
    const consoleR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.26), this.mat(0x1d2216));
    consoleR.position.set(0.49, -1.08, -0.61);
    g.add(consoleR);

    // --- collective lever (left): rises from the left console ---
    this.collective.position.set(-0.58, -0.85, -0.45);
    const gripAt = new THREE.Vector3(-0.04, 0.5, -0.1);
    const lever = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.024, gripAt.length(), 8),
      this.mat(0x2e3524),
    );
    lever.position.copy(gripAt).multiplyScalar(0.5);
    lever.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), gripAt.clone().normalize());
    this.collective.add(lever);
    const cGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.13, 8), this.mat(0x11140d));
    cGrip.position.copy(gripAt);
    cGrip.rotation.x = Math.PI / 2;
    this.collective.add(cGrip);
    g.add(this.collective);

    // Left console: twin throttle levers beside the collective.
    const consoleL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.95), this.mat(0x1d2216));
    consoleL.position.set(-0.7, -1.03, -0.6);
    g.add(consoleL);
    for (const side of [-1, 1]) {
      const thr = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.14, 8), this.mat(0x2e3524));
      thr.position.set(-0.7 + side * 0.06, -0.79, -0.32);
      thr.rotation.z = side * 0.15;
      g.add(thr);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), this.mat(0x11140d));
      knob.position.set(-0.7 + side * 0.071, -0.72, -0.32);
      g.add(knob);
    }
  }

  /** Chin gun under the nose: barrel, muzzle, and a hint of mounting arm. */
  private buildChinGun(): void {
    const g = this.group;
    const steel = this.mat(0x333a2b);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.3), this.mat(0x20261a));
    arm.position.set(0, -0.56, -1.62);
    g.add(arm);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.5, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, -0.62, -1.78);
    g.add(barrel);

    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 10), this.mat(0x11140d));
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, -0.62, -2.0);
    g.add(muzzle);

    // Gun pod housing.
    const pod = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), this.mat(0x252b1e));
    pod.position.set(0, -0.6, -1.62);
    pod.scale.set(1, 0.9, 1.5);
    g.add(pod);
  }

  // -------------------------------------------------------------- screens

  private makeScreen(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter; // crisp phosphor pixels
    return { canvas, ctx, texture };
  }

  private screenMesh(screen: { texture: THREE.CanvasTexture }, w: number, h: number): THREE.Mesh {
    return new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: screen.texture, fog: false }),
    );
  }

  /** Left screen: compact weapon status on the left, tactical scope on the
   *  right — heading-up contacts, same geometry as the HUD radar. */
  private paintMfd(s: ScreenState): void {
    const { ctx } = this.mfd;
    const w = this.mfd.canvas.width;
    const h = this.mfd.canvas.height;
    ctx.fillStyle = '#050a05';
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = 'top';

    // --- left column: gun and rocket status ---
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#57ff7a';
    ctx.fillText('GUN', 10, 8);

    const barW = 88;
    ctx.strokeStyle = '#2c6e3c';
    ctx.strokeRect(10.5, 26.5, barW, 12);
    const frac = THREE.MathUtils.clamp(s.gun / GUN_MAG_SIZE, 0, 1);
    ctx.fillStyle = s.gunReloading ? '#ffb02e' : '#57ff7a';
    ctx.fillRect(12, 28, (barW - 3) * frac, 9);

    ctx.font = '11px monospace';
    if (s.gunReloading) {
      ctx.fillStyle = '#ffb02e';
      ctx.fillText(`RELOAD ${GUN_RELOAD_SECONDS.toFixed(1)}`, 10, 44);
    } else {
      ctx.fillText(`${Math.round(s.gun)} / ${GUN_MAG_SIZE}`, 10, 44);
    }

    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#57ff7a';
    ctx.fillText('ROCKETS', 10, 66);
    for (let i = 0; i < Math.min(s.rockets, 12); i++) {
      ctx.fillRect(10 + (i % 4) * 22, 84 + Math.floor(i / 4) * 14, 18, 9);
    }

    // Divider between status and scope.
    ctx.strokeStyle = '#1d4a28';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(104.5, 8);
    ctx.lineTo(104.5, h - 8);
    ctx.stroke();

    // --- right: tactical scope, heading-up with the aircraft ---
    const R = 66;
    const cx = 178;
    const cy = 92;
    ctx.strokeStyle = '#2c6e3c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#1d4a28';
    ctx.lineWidth = 1;
    for (const rr of [R / 3, (2 * R) / 3]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy);
    ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // Flight forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
    const yaw = (-s.heading * Math.PI) / 180;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const scale = R / TARGET_RADIUS;
    let hostiles = 0;
    let friendlies = 0;
    for (const t of s.contacts) {
      if (!t.alive) continue;
      const dx = t.position.x - s.x;
      const dz = t.position.z - s.z;
      if (dx * dx + dz * dz > TARGET_RADIUS * TARGET_RADIUS) continue;
      if (t.faction === 'friendly') friendlies++;
      else hostiles++;
      const along = -dx * sin - dz * cos; // toward the nose
      const right = dx * cos - dz * sin; // toward the right hand
      const px = cx + right * scale;
      const py = cy - along * scale;
      if (t.faction === 'friendly') {
        ctx.fillStyle = '#9ac460';
        ctx.beginPath();
        ctx.arc(px, py, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#ff7a54';
        ctx.beginPath();
        ctx.moveTo(px, py - 3);
        ctx.lineTo(px + 3, py);
        ctx.lineTo(px, py + 3);
        ctx.lineTo(px - 3, py);
        ctx.closePath();
        ctx.fill();
      }
    }

    // North bug rides the rim as the aircraft turns.
    ctx.fillStyle = '#57ff7a';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx + sin * R * 0.84, cy - cos * R * 0.84 - 5);

    // Ownship chevron.
    ctx.strokeStyle = '#57ff7a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 4);
    ctx.lineTo(cx, cy - 3);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.stroke();

    // Range caption and contact tally.
    ctx.fillStyle = '#57ff7a';
    ctx.fillText(`TGT ${TARGET_RADIUS}`, cx, 8);
    ctx.fillText(`H ${String(hostiles).padStart(2, '0')}  F ${String(friendlies).padStart(2, '0')}`, cx, h - 18);
    ctx.textAlign = 'left';
    this.mfd.texture.needsUpdate = true;
  }

  /** Right screen: flight data — heading, altitude, speed, climb. */
  private paintRfd(s: ScreenState): void {
    const { ctx } = this.rfd;
    const w = this.rfd.canvas.width;
    ctx.fillStyle = '#050a05';
    ctx.fillRect(0, 0, w, this.rfd.canvas.height);
    ctx.font = 'bold 16px monospace';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#57ff7a';

    const row = (label: string, value: string, y: number): void => {
      ctx.fillText(label, 12, y);
      ctx.textAlign = 'right';
      ctx.fillText(value, w - 12, y);
      ctx.textAlign = 'left';
    };
    row('HDG', `${String(Math.round(s.heading) % 360).padStart(3, '0')}`, 12);
    row('ALT', `${Math.round(s.alt)}`, 44);
    row('SPD', `${Math.round(s.speed * 100)}`, 76);
    row('V/S', `${s.climb >= 0 ? '+' : ''}${(s.climb * 10).toFixed(1)}`, 108);

    // Fake tape ticks for texture.
    ctx.strokeStyle = '#1d4a28';
    for (let y = 140; y < this.rfd.canvas.height; y += 10) {
      ctx.beginPath();
      ctx.moveTo(12, y + 0.5);
      ctx.lineTo(28, y + 0.5);
      ctx.stroke();
    }
    this.rfd.texture.needsUpdate = true;
  }
}