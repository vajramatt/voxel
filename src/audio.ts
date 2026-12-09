// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

const LEVEL = 0.55;
const CHIME_SCALE = [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25]; // A pentatonic

/**
 * Everything you hear is synthesized: a low drone, filtered wind, and
 * occasional wind-chime notes. Started on the first click, toggled with M.
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    master.gain.linearRampToValueAtTime(this.muted ? 0 : LEVEL, ctx.currentTime + 3);

    // Drone: two detuned sines under a slow lowpass breath.
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.16;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    droneGain.connect(lp);
    lp.connect(master);

    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = 110;
    const g1 = ctx.createGain();
    g1.gain.value = 1;
    o1.connect(g1);
    g1.connect(droneGain);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = 164.81;
    o2.detune.value = 4;
    const g2 = ctx.createGain();
    g2.gain.value = 0.6;
    o2.connect(g2);
    g2.connect(droneGain);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.05;
    lfo.connect(lfoGain);
    lfoGain.connect(droneGain.gain);

    o1.start();
    o2.start();
    lfo.start();

    // Wind: looped noise through a bandpass that wanders.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.1;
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

    this.ctx = ctx;
    this.master = master;
    this.scheduleChime();
  }

  private scheduleChime(): void {
    window.setTimeout(() => {
      this.chime();
      this.scheduleChime();
    }, 9000 + Math.random() * 14000);
  }

  private chime(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const notes = 1 + Math.floor(Math.random() * 3);
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < notes; i++) {
      const f = CHIME_SCALE[Math.floor(Math.random() * CHIME_SCALE.length)];
      this.note(f, t, 0.05);
      this.note(f * 2.003, t, 0.018); // a barely-detuned octave for shimmer
      t += 0.5 + Math.random() * 0.9;
    }
  }

  private note(freq: number, at: number, peak: number): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 5);
    o.connect(g);
    g.connect(master);
    o.start(at);
    o.stop(at + 5.2);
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