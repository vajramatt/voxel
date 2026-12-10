// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

/**
 * Marine radio chatter. Entirely browser-native: the Web Audio API
 * synthesizes the radio textures (static bursts, the squelch beep that
 * keys the net open and shut, and a quiet hiss bed under every voice)
 * and the Web Speech API supplies the voices. No audio files anywhere.
 *
 * Two layers share one net, and only one voice is ever on the air:
 *  - Ambient fire-support requests every 15-30 seconds when nothing
 *    else is transmitting.
 *  - Reactive callouts — reactions to weapons fire, and battle-damage
 *    assessment when an enemy target dies — which cut ambient chatter
 *    cleanly instead of talking over it.
 */

// --- scheduling ---------------------------------------------------------
const AMBIENT_FIRST_SECONDS = 6; // the first request comes a little sooner
const AMBIENT_MIN_SECONDS = 15;
const AMBIENT_MAX_SECONDS = 30;
const FIRE_CHANCE = 0.3; // chance a Marine reacts to a weapons-fire roll
const FIRE_ROLL_GATE_SECONDS = 0.45; // min spacing between rolls under sustained fire
const FIRE_COOLDOWN_SECONDS = 10; // min spacing between fire reactions
const KILL_COOLDOWN_SECONDS = 6; // min spacing between kill reports
const SPEECH_RATE = 1.15;

// --- levels -------------------------------------------------------------
const BUS_LEVEL = 0.5; // radio submix, kept under the weapons bus
const HISS_LEVEL = 0.03; // static hiss under the voice
const STATIC_PEAK = 0.1;
const SQUELCH_LEVEL = 0.06;

// --- voices ---------------------------------------------------------------
// Only natural-sounding human voices get on the net. macOS bundles a pile of
// novelty voices (Cellos, Organ, Superstar, Bahh, Wobble, Bells, ...) that
// sound like singing or effects, and an earlier build rotated through every
// installed English voice, so the net occasionally handed you a cello. Prefer
// a curated set of proven voices; fall back to anything that is not a known
// novelty voice so the radio still works on machines without the favorites.
const RADIO_VOICES = [
  'Samantha', 'Alex', 'Victoria', 'Daniel', 'Karen', 'Moira', 'Tessa', 'Rishi',
];

const NOVELTY_VOICES = new Set([
  'Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Fred',
  'Good News', 'Jester', 'Junior', 'Kathy', 'Organ', 'Ralph', 'Rocko',
  'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox',
]);

/** Chrome may suffix a voice name with its locale — "Rocko (English (United
 *  States))" — so match on the base name before the parenthesis. */
function voiceBase(name: string): string {
  return name.split(' (')[0].trim();
}

// --- the lines ----------------------------------------------------------
const CAS_LINES: string[] = [
  'Gunfighter-1, Reaper Actual, troops in contact, need a gun run east of the treeline, over!',
  'Air support, Kilo 2-1, taking heavy fire from the ridge, danger close, over!',
  'Chopper-1, Bravo Six, marking target with red smoke, cleared hot, cleared hot!',
  'Devil Dog 3 to Gunship, pinned down at grid {grid}, need immediate rocket strike!',
  'Any aircraft in the area, this is Kilo 1-2, dismounted elements in contact at grid {grid}, request smoke and a gun run, over!',
  'Vulture 2-1, request a show of force north of the waterway, over!',
  'Gunfighter, Gunfighter, this is Kilo 2-3 at grid {grid}, aggressive contacts from the east, need fire support, over!',
];

const FIRE_LINES: string[] = [
  'Rounds on the way, keep it coming!',
  'Good suppressive fire, heads are down!',
  'Rockets away! Watch the splash!',
  'That is the sweetest gun run I have seen all day, thank you!',
  'Keep that pressure on, they are breaking!',
  'Gunship, this is Kilo 2-1, we are holding in position, keep it coming, over!',
];

const KILL_LINES: string[] = [
  'Direct hit! Target neutralized, good effect on target!',
  'Shack! Enemy armor is burning, oorah!',
  'Splash one! Nice shooting, Gunfighter, keep pressing!',
  'Target destroyed! Ground team is advancing, over!',
  'Good kill! That hut was an observation post, we are moving!',
  'Enemy position suppressed, elements are bound and looking up your way, over!',
  'Hit! They are dragging something heavy out of the treeline, keep pressing!',
];

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];

/** A random grid reference, spelled the way it reads over the net. */
function spellGrid(): string {
  const d = (): string => DIGITS[Math.floor(Math.random() * DIGITS.length)];
  return `${d()}-${d()}-${d()}`;
}

function pick(lines: string[]): string {
  return lines[Math.floor(Math.random() * lines.length)];
}

function ambientInterval(): number {
  return AMBIENT_MIN_SECONDS + Math.random() * (AMBIENT_MAX_SECONDS - AMBIENT_MIN_SECONDS);
}

export class RadioChatter {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private hiss: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private muted = false;
  private unlocked = false;

  // Chatter state. `gen` is a transmission token: every transmit mints a
  // new one, and stale utterance callbacks are ignored, so an interrupted
  // or stalled transmission can never close its replacement.
  private speaking = false;
  private gen = 0;
  private watchdog = 0;
  private ambientIn = AMBIENT_FIRST_SECONDS;
  private fireCooldown = 0;
  private killCooldown = 0;
  private rollIn = 0;

  // Speech.
  private hasSpeech = 'speechSynthesis' in window;
  private voices: SpeechSynthesisVoice[] = [];
  private voiceIdx = 0;

  /** Create (or resume) the radio's audio context. Call from a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const bus = ctx.createGain();
      bus.gain.value = this.muted ? 0 : BUS_LEVEL;
      bus.connect(ctx.destination);

      // Shared noise buffer for the static bursts and the hiss bed.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      this.ctx = ctx;
      this.bus = bus;
      this.noiseBuf = buf;
      this.unlocked = true;
      this.loadVoices();
      if (this.hasSpeech) {
        // Some engines populate voices only after this event fires.
        window.speechSynthesis.addEventListener('voiceschanged', () => this.loadVoices());
      }
    }
    this.ctx.resume().catch(() => {});
  }

  /** Toggle radio mute (the M key); returns the new muted state. */
  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) this.hush();
    const ctx = this.ctx;
    const bus = this.bus;
    if (ctx && bus) {
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.linearRampToValueAtTime(this.muted ? 0 : BUS_LEVEL, ctx.currentTime + 0.3);
    }
    return this.muted;
  }

  /** Cut whatever is on the air (mute toggle, or flight ending). */
  hush(): void {
    this.cut();
  }

  /** Advance the scheduler. Call every frame while flying. */
  update(dt: number): void {
    if (!this.unlocked || !this.ctx) return;
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.killCooldown = Math.max(0, this.killCooldown - dt);
    this.rollIn = Math.max(0, this.rollIn - dt);
    if (this.muted || this.speaking) return;
    this.ambientIn -= dt;
    if (this.ambientIn <= 0) {
      this.ambientIn = ambientInterval();
      this.transmit(this.pickCas());
    }
  }

  /** A reaction to weapons fire: gated rolls of FIRE_CHANCE, at most one
   *  per FIRE_COOLDOWN_SECONDS, and it interrupts ambient chatter. */
  reactToFire(): void {
    if (!this.unlocked || this.muted) return;
    if (this.fireCooldown > 0 || this.rollIn > 0) return;
    this.rollIn = FIRE_ROLL_GATE_SECONDS;
    if (Math.random() >= FIRE_CHANCE) return;
    this.fireCooldown = FIRE_COOLDOWN_SECONDS;
    this.ambientIn = ambientInterval(); // ambient waits a full interval after
    this.transmit(pick(FIRE_LINES));
  }

  /** Battle-damage assessment: call out when an enemy target is destroyed. */
  reportKill(): void {
    if (!this.unlocked || this.muted) return;
    if (this.killCooldown > 0) return;
    this.killCooldown = KILL_COOLDOWN_SECONDS;
    this.ambientIn = ambientInterval();
    this.transmit(pick(KILL_LINES));
  }

  // ------------------------------------------------------------- internal

  /** One transmission: squelch open, static, the voice under a hiss bed,
   *  then squelch shut. Never lets two voices share the net. */
  private transmit(text: string): void {
    this.cut();
    const gen = this.gen; // fresh token; cut() already invalidated any stale one
    this.speaking = true;
    this.staticBurst(0.12, STATIC_PEAK);
    this.squelch();
    window.setTimeout(() => {
      if (gen !== this.gen) return;
      this.startHiss();
      this.speak(text, gen);
    }, 140);
  }

  /** Invalidate the current transmission and silence the net. */
  private cut(): void {
    this.gen++;
    window.clearTimeout(this.watchdog);
    if (this.hasSpeech) window.speechSynthesis.cancel();
    this.stopHiss();
    this.speaking = false;
  }

  private speak(text: string, gen: number): void {
    // Safety net: if the utterance never reports back — or the engine
    // stalls — close the transmission anyway after a generous estimate.
    const estimate = text.length / (13 * SPEECH_RATE) + 2.5;
    this.watchdog = window.setTimeout(() => {
      if (gen === this.gen) this.finish(gen);
    }, estimate * 1000);

    if (!this.hasSpeech) return; // sound-only transmissions still play
    // Voices load asynchronously; if the engine has not populated them yet,
    // retry now rather than handing the call to an unknown default voice.
    if (this.voices.length === 0) this.loadVoices();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = SPEECH_RATE;
    u.pitch = 0.9 + Math.random() * 0.25; // slight variation per transmission
    const v = this.pickVoice();
    if (v) u.voice = v;
    u.onend = () => {
      if (gen === this.gen) this.finish(gen);
    };
    u.onerror = () => {
      if (gen === this.gen) this.finish(gen);
    };
    window.speechSynthesis.speak(u);
  }

  /** Close the current transmission: hiss off, squelch shut. */
  private finish(gen: number): void {
    if (gen !== this.gen) return;
    this.gen++;
    window.clearTimeout(this.watchdog);
    this.stopHiss();
    this.speaking = false;
    this.squelch();
    this.staticBurst(0.09, STATIC_PEAK * 0.7);
  }

  private startHiss(): void {
    const ctx = this.ctx;
    const bus = this.bus;
    const buf = this.noiseBuf;
    if (!ctx || !bus || !buf || this.hiss) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(HISS_LEVEL, ctx.currentTime + 0.08);
    src.connect(lp);
    lp.connect(g);
    g.connect(bus);
    src.start();
    this.hiss = { src, gain: g };
  }

  private stopHiss(): void {
    const h = this.hiss;
    const ctx = this.ctx;
    if (!h || !ctx) return;
    this.hiss = null;
    h.gain.gain.cancelScheduledValues(ctx.currentTime);
    h.gain.gain.setValueAtTime(h.gain.gain.value, ctx.currentTime);
    h.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.07);
    h.src.stop(ctx.currentTime + 0.1);
  }

  /** A burst of bandpassed static — the radio keying open or shut. */
  private staticBurst(dur: number, peak: number): void {
    const ctx = this.ctx;
    const bus = this.bus;
    const buf = this.noiseBuf;
    if (!ctx || !bus || !buf) return;
    const at = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600 + Math.random() * 600;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(bus);
    src.start(at, Math.random());
    src.stop(at + dur + 0.05);
  }

  /** The high-pitched squelch beep. */
  private squelch(): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const at = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 1500 + Math.random() * 400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(SQUELCH_LEVEL, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
    osc.connect(g);
    g.connect(bus);
    osc.start(at);
    osc.stop(at + 0.09);
  }

  private pickCas(): string {
    return pick(CAS_LINES).replaceAll('{grid}', spellGrid());
  }

  private loadVoices(): void {
    if (!this.hasSpeech) return;
    const all = window.speechSynthesis.getVoices();
    const english = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
    // Curated favorites first; otherwise strip the novelty voices; otherwise
    // take whatever English exists rather than silence.
    const curated = english.filter((v) => RADIO_VOICES.includes(voiceBase(v.name)));
    if (curated.length > 0) {
      this.voices = curated;
      return;
    }
    const plain = english.filter((v) => !NOVELTY_VOICES.has(voiceBase(v.name)));
    this.voices = plain.length > 0 ? plain : english;
  }

  /** Rotate through the available voices so consecutive calls differ. */
  private pickVoice(): SpeechSynthesisVoice | null {
    if (this.voices.length === 0) return null;
    const v = this.voices[this.voiceIdx % this.voices.length];
    this.voiceIdx++;
    return v;
  }
}