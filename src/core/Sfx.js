/** Tiny procedural sound + haptics. No audio files to download; all synthesised with WebAudio. */
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.haptics = true;
  }

  /** Must be called from a user gesture at least once (Play button does this). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.32;
        this.master.connect(this.ctx.destination);
      } catch { this.ctx = null; return false; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return true;
  }

  _tone({ f = 440, f2 = null, t = 0.12, type = 'sine', vol = 0.5, delay = 0 }) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t0);
    if (f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + t);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + t + 0.02);
  }

  /** One shared second of white noise: every land / slide / crash reuses it instead of allocating a new buffer. */
  _noiseBuffer() {
    if (!this._noiseBuf) {
      const ctx = this.ctx;
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuf = buf;
    }
    return this._noiseBuf;
  }

  _noise({ t = 0.3, vol = 0.4, freq = 900 }) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const buf = this._noiseBuffer();
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.linearRampToValueAtTime(0.0001, t0 + t);   // linear fade-out, like the old per-sample envelope
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0, Math.random() * Math.max(0, buf.duration - t - 0.01), t);
  }

  vibrate(ms) {
    if (this.haptics && navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* ignore */ } }
  }

  click() { this._tone({ f: 520, f2: 700, t: 0.07, type: 'triangle', vol: 0.25 }); }
  coin(step = 0) {
    const base = 880 * Math.pow(2, Math.min(step, 7) / 12);
    this._tone({ f: base, t: 0.08, type: 'square', vol: 0.13 });
    this._tone({ f: base * 1.5, t: 0.14, type: 'triangle', vol: 0.2, delay: 0.05 });
  }
  jump() { this._tone({ f: 260, f2: 560, t: 0.16, type: 'sine', vol: 0.28 }); }
  land() { this._noise({ t: 0.08, vol: 0.12, freq: 500 }); }
  slide() { this._noise({ t: 0.35, vol: 0.18, freq: 1800 }); }
  lane() { this._tone({ f: 380, f2: 300, t: 0.06, type: 'triangle', vol: 0.1 }); }
  near() { this._tone({ f: 660, f2: 990, t: 0.14, type: 'sawtooth', vol: 0.12 }); }
  powerup() {
    [523, 659, 784, 1047].forEach((f, i) => this._tone({ f, t: 0.16, type: 'triangle', vol: 0.22, delay: i * 0.06 }));
    this.vibrate(15);
  }
  shieldBreak() {
    this._noise({ t: 0.3, vol: 0.3, freq: 3000 });
    this._tone({ f: 700, f2: 120, t: 0.3, type: 'sawtooth', vol: 0.25 });
    this.vibrate([20, 30, 20]);
  }
  milestone() {
    [659, 880, 1319].forEach((f, i) => this._tone({ f, t: 0.18, type: 'sine', vol: 0.25, delay: i * 0.08 }));
  }
  crash() {
    this._noise({ t: 0.6, vol: 0.55, freq: 700 });
    this._tone({ f: 180, f2: 40, t: 0.5, type: 'sawtooth', vol: 0.35 });
    this.vibrate(120);
  }
  // ---- Wild Vines ----
  grab() { this._tone({ f: 330, f2: 540, t: 0.12, type: 'triangle', vol: 0.22 }); this._noise({ t: 0.1, vol: 0.1, freq: 1200 }); this.vibrate(12); }
  sweet() { this._tone({ f: 1320, f2: 1760, t: 0.08, type: 'sine', vol: 0.1 }); }       // the perfect window just opened
  perfect(streak = 1) {
    const base = 660 * Math.pow(1.0595, Math.min(streak, 6) * 2);
    this._tone({ f: base, f2: base * 1.5, t: 0.14, type: 'triangle', vol: 0.2 });
    this._tone({ f: base * 2, t: 0.22, type: 'sine', vol: 0.14, delay: 0.06 });
    this.vibrate(18);
  }
  gem() { [1175, 1568, 2093, 2637].forEach((f, i) => this._tone({ f, t: 0.2, type: 'sine', vol: 0.13, delay: i * 0.05 })); this.vibrate([10, 20, 30]); }
  streak(n = 3) {
    const up = Math.min(n, 12) * 0.03 + 1;
    [523, 659, 784, 1047].forEach((f, i) => this._tone({ f: f * up, t: 0.3, type: 'triangle', vol: 0.18, delay: i * 0.06 }));
    this._tone({ f: 262 * up, t: 0.5, type: 'sine', vol: 0.16 });
    this.vibrate([20, 30, 40]);
  }
  release() { this._noise({ t: 0.25, vol: 0.14, freq: 2200 }); this._tone({ f: 420, f2: 760, t: 0.18, type: 'sine', vol: 0.16 }); }
  // ---- Ancient Kingdom traps ----
  rumble() { this._noise({ t: 0.5, vol: 0.2, freq: 140 }); this._tone({ f: 80, f2: 48, t: 0.5, type: 'sawtooth', vol: 0.12 }); }
  fire() { this._noise({ t: 0.7, vol: 0.24, freq: 1000 }); this._tone({ f: 200, f2: 90, t: 0.5, type: 'sawtooth', vol: 0.12 }); }
  spikes() { this._tone({ f: 1000, f2: 320, t: 0.1, type: 'square', vol: 0.14 }); this._noise({ t: 0.12, vol: 0.14, freq: 2400 }); }
  splash() { this._noise({ t: 0.8, vol: 0.26, freq: 1500 }); this._tone({ f: 140, f2: 70, t: 0.45, type: 'sine', vol: 0.18 }); }

  portal() {
    this._tone({ f: 180, f2: 1400, t: 0.7, type: 'sawtooth', vol: 0.16 });
    [523, 659, 784, 1047, 1319].forEach((f, i) => this._tone({ f, t: 0.55, type: 'sine', vol: 0.2, delay: 0.35 + i * 0.07 }));
    this.vibrate([30, 40, 70]);
  }
  goal() {
    [784, 988, 1175, 1568].forEach((f, i) => this._tone({ f, t: 0.22, type: 'triangle', vol: 0.22, delay: i * 0.09 }));
  }
}
