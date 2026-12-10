// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

const LEVEL = 0.6;

/**
 * Everything you hear is synthesized: wind, the rotor thump that swells with
 * airspeed, and the weapons — gun bursts, rocket launch, explosions.
 * Started on the first click, toggled with M.
 */
export class MissionAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private rotorGain: GainNode | null = null;
  private rotorLfoGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    master.gain.linearRampToValueAtTime(this.muted ? 0 : LEVEL, ctx.currentTime + 2);

    // Shared noise buffer for wind and the percussive weapons.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // Wind: looped noise through a bandpass that wanders.
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.11;
    noise.connect(bp);
    bp.connect(windGain);
    windGain.connect(master);

    const wLfo = ctx.createOscillator();
    wLfo.frequency.value = 0.09;
    const wLfoGain = ctx.createGain();
    wLfoGain.gain.value = 240;
    wLfo.connect(wLfoGain);
    wLfoGain.connect(bp.frequency);

    noise.start();
    wLfo.start();

    // Rotor: a low sawtooth chopped at the blade-pass rate. Silent at rest,
    // swelling with airspeed (see setAirspeed).
    const rotorGain = ctx.createGain();
    rotorGain.gain.value = 0;
    rotorGain.connect(master);
    const rotor = ctx.createOscillator();
    rotor.type = 'sawtooth';
    rotor.frequency.value = 48;
    const rLp = ctx.createBiquadFilter();
    rLp.type = 'lowpass';
    rLp.frequency.value = 230;
    rotor.connect(rLp);
    rLp.connect(rotorGain);
    // A square-wave LFO on the gain turns the tone into "thup-thup" chops.
    const rLfo = ctx.createOscillator();
    rLfo.type = 'square';
    rLfo.frequency.value = 4.4;
    const rLfoGain = ctx.createGain();
    rLfoGain.gain.value = 0;
    rLfo.connect(rLfoGain);
    rLfoGain.connect(rotorGain.gain);

    rotor.start();
    rLfo.start();

    this.ctx = ctx;
    this.master = master;
    this.rotorGain = rotorGain;
    this.rotorLfoGain = rLfoGain;
  }

  /** Swell the rotor thump with airspeed, 0..1. Called each frame. */
  setAirspeed(speed01: number): void {
    const ctx = this.ctx;
    const gain = this.rotorGain;
    const lfo = this.rotorLfoGain;
    if (!ctx || !gain || !lfo) return;
    const base = 0.02 + speed01 * 0.16;
    gain.gain.setTargetAtTime(base, ctx.currentTime, 0.5);
    lfo.gain.setTargetAtTime(base * 0.85, ctx.currentTime, 0.5);
  }

  /** One 20mm burst: a clipped noise crack with a low thump under it. */
  gunshot(): void {
    const ctx = this.ctx;
    const master = this.master;
    const buf = this.noiseBuf;
    if (!ctx || !master || !buf) return;
    const at = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.9 + Math.random() * 0.25;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
    src.connect(hp);
    hp.connect(g);
    g.connect(master);
    src.start(at, Math.random());
    src.stop(at + 0.1);

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(150, at);
    thump.frequency.exponentialRampToValueAtTime(55, at + 0.08);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.35, at);
    tg.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
    thump.connect(tg);
    tg.connect(master);
    thump.start(at);
    thump.stop(at + 0.12);
  }

  /** Rocket launch: a noise whoosh sweeping down as it leaves the rail. */
  rocketLaunch(): void {
    const ctx = this.ctx;
    const master = this.master;
    const buf = this.noiseBuf;
    if (!ctx || !master || !buf) return;
    const at = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(1500, at);
    bp.frequency.exponentialRampToValueAtTime(280, at + 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.4, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.8);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(at);
    src.stop(at + 0.85);
  }

  /** Explosion boom, attenuated by distance (0 near .. 1 far). */
  explosion(dist01: number): void {
    const ctx = this.ctx;
    const master = this.master;
    const buf = this.noiseBuf;
    if (!ctx || !master || !buf) return;
    const at = ctx.currentTime;
    const vol = Math.max(0.08, 1 - dist01);

    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(110, at);
    boom.frequency.exponentialRampToValueAtTime(28, at + 0.5);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.9 * vol, at);
    bg.gain.exponentialRampToValueAtTime(0.001, at + 0.7);
    boom.connect(bg);
    bg.connect(master);
    boom.start(at);
    boom.stop(at + 0.75);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, at);
    lp.frequency.exponentialRampToValueAtTime(120, at + 0.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6 * vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
    src.connect(lp);
    lp.connect(g);
    g.connect(master);
    src.start(at, Math.random());
    src.stop(at + 0.55);
  }

  /** Toggle mute; returns the new muted state. */
  toggle(): boolean {
    this.muted = !this.muted;
    const ctx = this.ctx;
    const master = this.master;
    if (ctx && master) {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.linearRampToValueAtTime(this.muted ? 0 : LEVEL, ctx.currentTime + 0.6);
    }
    return this.muted;
  }
}