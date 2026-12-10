// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

import { TARGET_RADIUS } from './constants.ts';
import type { HudState } from './flight.ts';
import type { Target } from './targets.ts';

const GREEN = (a: number): string => `rgba(141,255,158,${a})`;
const HOSTILE = '#ff7a54'; // rust, brightened so it reads on the glass
const FRIENDLY = '#9ac460'; // olive
const FONT = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const PX_PER_DEG_PITCH = 5.5; // vertical pixels per degree on the pitch ladder
const PX_PER_KT = 4; // vertical pixels per knot on the speed tape
const FT_PER_UNIT = 10; // display feet per world unit
const FT_PER_PX = 3; // display feet per pixel on the altitude tape

/** Weapon state mirrored onto the HUD each frame. */
export interface HudWeapons {
  gun: number;
  gunReloading: boolean;
  rockets: number;
  kills: number;
}

/**
 * A phosphor-green attack-helicopter HUD drawn on a full-screen canvas:
 * heading tape, pitch ladder with bank rotation, speed and altitude tapes,
 * a gun-sight crosshair, a flight-path marker, and a bottom-left target
 * radar scope.
 */
export class CockpitHud {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private fov: number;
  private w = 0;
  private h = 0;

  constructor(canvas: HTMLCanvasElement, fov: number) {
    this.canvas = canvas;
    this.fov = fov;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(s: HudState, w: HudWeapons, contacts: readonly Target[]): void {
    const { ctx, w: width, h } = this;
    ctx.clearRect(0, 0, width, h);

    this.headingTape(s.heading);
    this.ladder(s);
    this.crosshair();
    this.fpm(s);
    this.speedTape(s.speed);
    this.altTape(s.alt, s.climb);
    this.radar(s, contacts);
    this.weaponLine(w);
  }

  /** Top-center heading tape with cardinal labels. */
  private headingTape(heading: number): void {
    const { ctx, w } = this;
    const tapeW = Math.min(w * 0.55, 620);
    const pxPerDeg = tapeW / 110; // shows ~110° of heading
    const y = 40;

    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Ticks at absolute multiples of 5°, whatever the heading happens to be.
    const start = Math.ceil((heading - 55) / 5) * 5;
    for (let deg = start; deg <= heading + 55; deg += 5) {
      const dd = ((deg % 360) + 360) % 360;
      const x = w / 2 + (deg - heading) * pxPerDeg;
      const major = dd % 10 === 0;
      ctx.strokeStyle = GREEN(major ? 0.85 : 0.45);
      ctx.lineWidth = major ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y - (major ? 7 : 4));
      ctx.lineTo(x, y + (major ? 7 : 4));
      ctx.stroke();
      if (major && dd % 30 === 0) {
        const card: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
        ctx.fillStyle = GREEN(0.9);
        ctx.fillText(card[dd] ?? String(dd / 10).padStart(2, '0'), x, y - 16);
      }
    }

    // Current-heading readout in a box above the tape, plus a caret.
    const label = String(Math.round(heading) % 360).padStart(3, '0');
    ctx.fillStyle = 'rgba(4,18,10,0.75)';
    ctx.fillRect(w / 2 - 24, 8, 48, 18);
    ctx.strokeStyle = GREEN(0.85);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(w / 2 - 24, 8, 48, 18);
    ctx.fillStyle = GREEN(0.95);
    ctx.fillText(label, w / 2, 17.5);
    ctx.beginPath();
    ctx.moveTo(w / 2 - 5, y + 10);
    ctx.lineTo(w / 2 + 5, y + 10);
    ctx.lineTo(w / 2, y + 3);
    ctx.closePath();
    ctx.fillStyle = GREEN(0.9);
    ctx.fill();
  }

  /** Pitch ladder and horizon line, rotated with the aircraft bank. */
  private ladder(s: HudState): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    // Right bank lifts the right horizon: the world swings counterclockwise,
    // which is a negative angle on a y-down canvas.
    ctx.rotate((-s.bank * Math.PI) / 180);
    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let deg = -30; deg <= 30; deg += 10) {
      const y = (s.pitchDeg - deg) * PX_PER_DEG_PITCH;
      if (Math.abs(y) > 175) continue;
      if (deg === 0) {
        // Horizon: two long segments with a gap for the crosshair.
        ctx.strokeStyle = GREEN(0.8);
        ctx.lineWidth = 1.6;
        for (const dir of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(dir * 40, 0);
          ctx.lineTo(dir * 185, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(dir * 185, 0);
          ctx.lineTo(dir * 185, -5);
          ctx.stroke();
        }
      } else {
        const len = 52;
        ctx.strokeStyle = GREEN(0.6);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-len, y);
        ctx.lineTo(len, y);
        ctx.stroke();
        // Down-ticks on negative (dive) rungs.
        const tick = deg < 0 ? 6 : -6;
        for (const dir of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(dir * len, y);
          ctx.lineTo(dir * len, y + tick);
          ctx.stroke();
        }
        ctx.fillStyle = GREEN(0.75);
        ctx.fillText(String(Math.abs(deg)), -len - 12, y);
        ctx.fillText(String(Math.abs(deg)), len + 12, y);
      }
    }
    ctx.restore();
  }

  /** Fixed gun-sight crosshair at the center of the glass. */
  private crosshair(): void {
    const { ctx } = this;
    const cx = this.w / 2;
    const cy = this.h / 2;
    ctx.strokeStyle = GREEN(0.9);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.stroke();
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 13, cy + dy * 13);
      ctx.lineTo(cx + dx * 20, cy + dy * 20);
      ctx.stroke();
    }
    ctx.fillStyle = GREEN(0.9);
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
  }

  /** Flight-path marker: where the nose is actually pointed through the air. */
  private fpm(s: HudState): void {
    if (!s.fpm) return;
    const { ctx } = this;
    const focal = this.h / 2 / Math.tan(((this.fov * Math.PI) / 180) / 2);
    const x = this.w / 2 + s.fx * focal;
    const y = this.h / 2 - s.fy * focal;
    if (x < 30 || x > this.w - 30 || y < 60 || y > this.h - 30) return;
    ctx.strokeStyle = GREEN(0.85);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 6, y);
    ctx.lineTo(x - 14, y);
    ctx.moveTo(x + 6, y);
    ctx.lineTo(x + 14, y);
    ctx.moveTo(x, y - 6);
    ctx.lineTo(x, y - 11);
    ctx.stroke();
  }

  /** Left-edge speed tape in knots. */
  private speedTape(speed: number): void {
    const { ctx } = this;
    const kt = speed * 6;
    const x = 30;
    const top = this.h / 2 - 130;
    const bot = this.h / 2 + 130;
    ctx.font = FONT;
    ctx.textBaseline = 'middle';

    ctx.strokeStyle = GREEN(0.5);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x + 58, top);
    ctx.lineTo(x + 58, bot);
    ctx.stroke();

    ctx.textAlign = 'left';
    const lo = Math.floor((kt - 130 / PX_PER_KT) / 20) * 20;
    for (let v = lo; v <= kt + 130 / PX_PER_KT; v += 20) {
      if (v < 0) continue;
      const y = this.h / 2 - (v - kt) * PX_PER_KT;
      if (y < top || y > bot) continue;
      ctx.beginPath();
      ctx.moveTo(x + 48, y);
      ctx.lineTo(x + 58, y);
      ctx.stroke();
      ctx.fillStyle = GREEN(0.7);
      ctx.fillText(String(v), x + 20, y);
    }

    // Current value in a box.
    ctx.fillStyle = 'rgba(4,18,10,0.75)';
    ctx.fillRect(x - 4, this.h / 2 - 10, 56, 20);
    ctx.strokeStyle = GREEN(0.85);
    ctx.strokeRect(x - 4, this.h / 2 - 10, 56, 20);
    ctx.fillStyle = GREEN(0.95);
    ctx.fillText(String(Math.round(kt)), x + 2, this.h / 2 + 1);

    ctx.fillStyle = GREEN(0.55);
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('KTS', x + 14, top - 12);
    ctx.font = FONT;
  }

  /** Right-edge altitude tape in feet, with a climb arrow. */
  private altTape(alt: number, climb: number): void {
    const { ctx, w } = this;
    const ft = alt * FT_PER_UNIT;
    const x = w - 30 - 58;
    const top = this.h / 2 - 130;
    const bot = this.h / 2 + 130;
    ctx.font = FONT;
    ctx.textBaseline = 'middle';

    ctx.strokeStyle = GREEN(0.5);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bot);
    ctx.stroke();

    ctx.textAlign = 'right';
    const span = 130 / FT_PER_PX;
    const lo = Math.floor((ft - span) / 100) * 100;
    for (let v = lo; v <= ft + span; v += 100) {
      if (v < 0) continue;
      const y = this.h / 2 - (v - ft) / FT_PER_PX;
      if (y < top || y > bot) continue;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 10, y);
      ctx.stroke();
      ctx.fillStyle = GREEN(0.7);
      ctx.fillText(String(v), x + 44, y);
    }

    ctx.fillStyle = 'rgba(4,18,10,0.75)';
    ctx.fillRect(x + 2, this.h / 2 - 10, 56, 20);
    ctx.strokeStyle = GREEN(0.85);
    ctx.strokeRect(x + 2, this.h / 2 - 10, 56, 20);
    ctx.fillStyle = GREEN(0.95);
    ctx.fillText(String(Math.round(ft)), x + 54, this.h / 2 + 1);

    // Climb/sink arrow outboard of the tape.
    if (Math.abs(climb) > 0.4) {
      const up = climb > 0;
      const ay = this.h / 2 + (up ? -1 : 1) * 26;
      ctx.fillStyle = GREEN(0.8);
      ctx.beginPath();
      ctx.moveTo(x - 8, ay);
      ctx.lineTo(x - 16, ay + (up ? 10 : -10));
      ctx.lineTo(x, ay + (up ? 10 : -10));
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = GREEN(0.55);
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('FT', x + 16, top - 12);
    ctx.font = FONT;
  }

  /** Bottom-left target radar: heading-up scope, hostiles rust diamonds,
   *  friendly Marines olive circles. */
  private radar(s: HudState, contacts: readonly Target[]): void {
    const { ctx, h } = this;
    const R = 62;
    const cx = R + 30;
    const cy = h - R - 34;

    // Dish, range rings, and cross ticks.
    ctx.strokeStyle = GREEN(0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = GREEN(0.22);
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

    // Slow sweep, for a living display.
    const sweep = ((performance.now() / 1000) * 1.1) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, sweep - 0.55, sweep);
    ctx.closePath();
    ctx.fillStyle = GREEN(0.07);
    ctx.fill();
    ctx.strokeStyle = GREEN(0.4);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweep) * R, cy + Math.sin(sweep) * R);
    ctx.stroke();

    // Heading-up blips: the scope turns with the aircraft, nose up.
    // Flight forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
    const yaw = (-s.heading * Math.PI) / 180;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const scale = R / TARGET_RADIUS;
    for (const t of contacts) {
      if (!t.alive) continue;
      const dx = t.position.x - s.x;
      const dz = t.position.z - s.z;
      if (dx * dx + dz * dz > TARGET_RADIUS * TARGET_RADIUS) continue;
      const along = -dx * sin - dz * cos; // toward the nose
      const right = dx * cos - dz * sin; // toward the right hand
      const px = cx + right * scale;
      const py = cy - along * scale;
      if (t.faction === 'friendly') {
        ctx.fillStyle = FRIENDLY;
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = HOSTILE;
        ctx.beginPath();
        ctx.moveTo(px, py - 3.4);
        ctx.lineTo(px + 3.4, py);
        ctx.lineTo(px, py + 3.4);
        ctx.lineTo(px - 3.4, py);
        ctx.closePath();
        ctx.fill();
      }
    }

    // North bug rides the rim as the aircraft turns.
    ctx.fillStyle = GREEN(0.8);
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + sin * R * 0.84, cy - cos * R * 0.84);

    // Ownship chevron and caption.
    ctx.strokeStyle = GREEN(0.9);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 4);
    ctx.lineTo(cx, cy - 3);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.stroke();
    ctx.fillStyle = GREEN(0.55);
    ctx.fillText(`TGT ${TARGET_RADIUS}`, cx, cy - R - 10);
  }

  /** Bottom-right status line: gun state, rockets, and the kill count. */
  private weaponLine(w: HudWeapons): void {
    const { ctx, w: width, h } = this;
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    const gun = w.gunReloading ? 'RELOAD' : `${Math.round(w.gun)} RND`;
    const line = `20MM ${gun} · RK ${w.rockets} · KILLS ${String(w.kills).padStart(2, '0')}`;
    ctx.fillStyle = GREEN(0.5);
    ctx.fillText(line, width - 30, h - 24);
  }
}