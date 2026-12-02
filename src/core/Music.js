import { MUSIC } from './constants.js';

/**
 * Background music, generated live with WebAudio (nothing to download).
 *
 *  - Two moods: a calm lobby (pad + soft echoing arpeggio) and a driving run (bass, kick, hats, clap).
 *    Switching crossfades by fading the run layers in/out.
 *  - Tempo and the hi-hat layer follow the player's speed via setIntensity().
 *  - Chord loop Dm - Bb - F - C, scheduled with a short look-ahead so timing stays tight.
 *
 * To use your own track instead, set MUSIC.file in constants.js (see README).
 */
const CHORDS = [
  [50, 53, 57, 62],   // Dm
  [46, 50, 53, 58],   // Bb
  [53, 57, 60, 65],   // F
  [48, 52, 55, 60],   // C
];
const BASS = [38, 34, 41, 36];
// Aurora Realm: brighter, dreamier loop  Fmaj - G - Em - Am
const CHORDS_AURORA = [
  [53, 57, 60, 65],
  [55, 59, 62, 67],
  [52, 55, 59, 64],
  [57, 60, 64, 69],
];
const BASS_AURORA = [41, 43, 40, 45];
// Ancient Kingdom: a heroic, treasure-hunt loop  Am - G - F - E (the E major gives it that old-world drama)
const CHORDS_KINGDOM = [
  [57, 60, 64, 69],
  [55, 59, 62, 67],
  [53, 57, 60, 65],
  [52, 56, 59, 64],
];
const BASS_KINGDOM = [45, 43, 41, 40];
const CHORD_SETS = [CHORDS, CHORDS_AURORA, CHORDS_KINGDOM];
const BASS_SETS = [BASS, BASS_AURORA, BASS_KINGDOM];
const ARP = [0, 1, 2, 3, 2, 1, 2, 1, 0, 2, 3, 2, 1, 2, 3, 1];
const BASS_STEPS = new Set([0, 3, 6, 8, 11, 14]);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  constructor(sfx) {
    this.sfx = sfx;
    this.enabled = true;
    this.mode = 'lobby';        // lobby | run
    this.world = 0;             // 0 jungle score, 1 Aurora Realm score, 2 Ancient Kingdom score
    this.runMix = 0;            // 0..1, smoothed
    this.intensity = 0;         // 0..1 from game speed
    this.ducked = false;
    this.started = false;
    this.step = 0;
    this.nextTime = 0;
    this.timer = 0;
    this.audio = null;          // used only when MUSIC.file is set
  }

  get bpm() { return 82 + this.runMix * 34 + this.intensity * 14 + (this.world ? 8 : 0) + (this.world === 2 ? 6 : 0); }

  _target() { return this.enabled ? MUSIC.volume * (this.ducked ? 0.5 : 1) : 0; }

  /** Call after the first user gesture (browsers block audio before that). */
  start() {
    if (this.started) return;
    if (MUSIC.file) { this._startFile(); return; }
    if (!this.sfx.ctx && !this.sfx.unlock()) return;
    if (!this._init()) return;
    this.started = true;
    const ctx = this.sfx.ctx;
    this.nextTime = ctx.currentTime + 0.1;
    this.bus.gain.setTargetAtTime(this._target(), ctx.currentTime, 0.9);   // gentle fade-in
    this.timer = setInterval(() => this._tick(), 25);
  }

  _init() {
    const ctx = this.sfx.ctx;
    if (!ctx) return false;
    if (this.bus) return true;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 16000;
    this.bus.connect(this.filter);
    this.filter.connect(ctx.destination);

    // echo for the arpeggio
    this.delay = ctx.createDelay(1);
    this.feedback = ctx.createGain(); this.feedback.gain.value = 0.34;
    const wet = ctx.createGain(); wet.gain.value = 0.32;
    this.delay.connect(this.feedback); this.feedback.connect(this.delay);
    this.delay.connect(wet); wet.connect(this.bus);
    this.arpBus = ctx.createGain();
    this.arpBus.connect(this.bus); this.arpBus.connect(this.delay);

    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 1100;
    this.padFilter.connect(this.bus);

    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  _startFile() {
    this.started = true;
    this.audio = new Audio(`${import.meta.env.BASE_URL}${MUSIC.file}`);
    this.audio.loop = true;
    this.audio.volume = this._target();
    if (this.enabled) this.audio.play().catch(() => { this.started = false; });
  }

  /* ----------------------------- controls ----------------------------- */

  setMode(mode) { this.mode = mode; }
  setWorld(w) { this.world = w; if (this.padFilter) this.padFilter.frequency.setTargetAtTime(w === 2 ? 1500 : w ? 1900 : 1100, this.sfx.ctx.currentTime, 0.4); }
  setIntensity(v) { this.intensity = v < 0 ? 0 : v > 1 ? 1 : v; }

  setEnabled(on) {
    this.enabled = on;
    if (!this.started) { if (on) this.start(); return; }
    this._applyVolume();
    if (this.audio) { if (on) this.audio.play().catch(() => {}); else this.audio.pause(); }
  }

  /** Muffle + lower the music (used while the game is paused). */
  setDuck(on) {
    this.ducked = on;
    this._applyVolume();
    if (this.filter) this.filter.frequency.setTargetAtTime(on ? 600 : 16000, this.sfx.ctx.currentTime, 0.12);
  }

  _applyVolume() {
    if (this.audio) this.audio.volume = this._target();
    if (this.bus) this.bus.gain.setTargetAtTime(this._target(), this.sfx.ctx.currentTime, 0.25);
  }

  suspend() { if (this.audio) this.audio.pause(); else if (this.sfx.ctx?.state === 'running') this.sfx.ctx.suspend(); }
  resume() { if (this.audio) { if (this.enabled && this.started) this.audio.play().catch(() => {}); } else if (this.started && this.sfx.ctx?.state === 'suspended') this.sfx.ctx.resume(); }

  /* ----------------------------- scheduler ----------------------------- */

  _tick() {
    const ctx = this.sfx.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.enabled) { this.nextTime = ctx.currentTime + 0.1; return; }
    this.runMix += ((this.mode === 'run' ? 1 : 0) - this.runMix) * 0.05;
    if (this.nextTime < ctx.currentTime - 0.4) this.nextTime = ctx.currentTime + 0.05; // recover after a stall
    while (this.nextTime < ctx.currentTime + 0.15) {
      this._schedule(this.step, this.nextTime);
      this.nextTime += 60 / this.bpm / 4;
      this.step++;
    }
  }

  _schedule(step, t) {
    const s = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const chord = CHORD_SETS[this.world][bar];
    const bassNote = BASS_SETS[this.world][bar];
    const mix = this.runMix, it = this.intensity;
    const spb = 60 / this.bpm;

    if (s === 0) {
      this.delay.delayTime.setTargetAtTime(spb * 0.75, t, 0.05);
      this._pad(chord, t, spb * 4);
    }

    // arpeggio: 8ths in the lobby, 16ths when running
    if (mix > 0.5 || s % 2 === 0) {
      const idx = ARP[s];
      const vol = (mix > 0.5 ? 0.045 : 0.05) * (s % 4 === 0 ? 1.3 : 1);
      this._osc('triangle', mtof(chord[idx] + 12), t, 0.28, vol, this.arpBus);
    }

    // bass: slow in the lobby, syncopated when running
    if (mix > 0.15) {
      if (BASS_STEPS.has(s)) {
        this._osc('triangle', mtof(bassNote), t, 0.22, 0.17 * mix, this.bus);
        this._osc('sine', mtof(bassNote), t, 0.22, 0.12 * mix, this.bus);
      }
    } else if (s === 0 || s === 8) {
      this._osc('sine', mtof(bassNote), t, spb * 1.8, 0.1, this.bus, 0.08);
    }

    // Aurora Realm: a shimmering bell on top of the arpeggio
    if (this.world && s % 8 === 0) this._osc('sine', mtof(chord[(s / 8 + bar) % 3] + 24), t, 1.4, 0.03, this.arpBus, 0.01);

    if (mix > 0.25) {
      if (s % 4 === 0) this._kick(t, 0.3 * mix);
      if (s % 4 === 2 || (it > 0.5 && s % 2 === 1)) this._hat(t, 0.05 * mix);
      if (mix > 0.4 && (s === 4 || s === 12)) this._clap(t, 0.07 * mix);
    }
  }

  /* ----------------------------- voices ----------------------------- */

  _osc(type, freq, t, dur, vol, dest, attack = 0.006, detune = 0) {
    const ctx = this.sfx.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  _pad(chord, t, dur) {
    for (let i = 0; i < 3; i++) {
      const f = mtof(chord[i] + 12);
      this._osc('sawtooth', f, t, dur * 1.1, 0.016, this.padFilter, 0.7, -7);
      this._osc('sawtooth', f, t, dur * 1.1, 0.016, this.padFilter, 0.7, 7);
    }
  }

  _kick(t, vol) {
    const ctx = this.sfx.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.14);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(this.bus);
    o.start(t); o.stop(t + 0.25);
  }

  _noiseHit(t, type, freq, dur, vol) {
    const ctx = this.sfx.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.bus);
    src.start(t, Math.random() * 0.3, dur + 0.02);
  }
  _hat(t, vol) { this._noiseHit(t, 'highpass', 7000, 0.045, vol); }
  _clap(t, vol) { this._noiseHit(t, 'bandpass', 1700, 0.12, vol); }
}
