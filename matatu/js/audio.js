// All sound is synthesised with the Web Audio API: diesel engine, turbo, air-brake hiss,
// a multi-tone air horn, the classic "La Cucaracha" matatu horn, indicator ticks and knocks.
export class GameAudio {
  constructor() { this.ctx = null; this.muted = false; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.7; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // engine: three detuned oscillators through a lowpass, with a clatter of filtered noise
    this.eng = ctx.createGain(); this.eng.gain.value = 0; this.eng.connect(this.master);
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 300; this.lp.Q.value = 1.5; this.lp.connect(this.eng);
    this.oscs = [['sawtooth', 0.5, 1], ['square', 0.35, 0.5], ['sawtooth', 0.22, 2.01]].map(([type, vol, mul]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; g.gain.value = vol; o.connect(g); g.connect(this.lp); o.start();
      return { o, mul };
    });
    const clat = ctx.createBufferSource(); clat.buffer = buf; clat.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.7;
    this.clatter = ctx.createGain(); this.clatter.gain.value = 0;
    clat.connect(bp); bp.connect(this.clatter); this.clatter.connect(this.eng); clat.start();
    this.turbo = ctx.createOscillator(); this.turbo.type = 'sine';
    this.turboGain = ctx.createGain(); this.turboGain.gain.value = 0;
    this.turbo.connect(this.turboGain); this.turboGain.connect(this.master); this.turbo.start();

    // horn: a chord of sawtooths, opened and closed with a gain
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 2600;
    hf.connect(this.hornGain); this.hornGain.connect(this.master);
    for (const f of [311, 370, 466]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = 0.12; o.connect(g); g.connect(hf); o.start(); }
  }

  rain(level) {   // a steady hiss of rain on the roof
    if (!this.ctx) return;
    if (!this.rainGain) {
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
      this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
      src.connect(f); f.connect(this.rainGain); this.rainGain.connect(this.master); src.start();
    }
    this.rainGain.gain.setTargetAtTime(level * 0.16, this.ctx.currentTime, 0.5);
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05); }

  engine(rpm, load) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, f = rpm / 20;   // six-cylinder firing frequency
    for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.04);
    this.lp.frequency.setTargetAtTime(160 + rpm * 0.22 + load * 650, t, 0.06);
    this.eng.gain.setTargetAtTime(0.2 + load * 0.16, t, 0.08);
    this.clatter.gain.setTargetAtTime(0.04 + load * 0.06, t, 0.08);
    this.turbo.frequency.setTargetAtTime(700 + rpm * 1.3, t, 0.2);
    this.turboGain.gain.setTargetAtTime(load * (rpm / 2700) * 0.018, t, 0.25);
  }

  noise(dur, vol, type, freq, attack = 0.01) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  tone(freq, dur, vol, type = 'sine', when = 0, glide = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  hiss(strength = 1) { this.noise(0.5 + 0.6 * strength, 0.22 * strength, 'highpass', 2600, 0.02); }
  door() { this.noise(0.9, 0.18, 'highpass', 1800, 0.05); this.tone(90, 0.25, 0.12, 'triangle', 0.6); }
  horn(on) { if (this.ctx) this.hornGain.gain.setTargetAtTime(on ? 0.35 : 0, this.ctx.currentTime, 0.02); }
  tick(hi) { this.tone(hi ? 2100 : 1500, 0.03, 0.08, 'square'); }
  shift() { this.noise(0.25, 0.08, 'bandpass', 900); }
  thud(v) { this.noise(0.4, Math.min(0.6, 0.12 + v * 0.06), 'lowpass', 260); this.tone(70, 0.3, Math.min(0.5, v * 0.05), 'sine', 0, 40); }
  bump(v) { this.tone(55, 0.22, Math.min(0.5, 0.1 + v * 0.02), 'sine', 0, 35); this.noise(0.2, 0.08 + v * 0.01, 'lowpass', 400); }
  ching() { this.tone(1760, 0.18, 0.12, 'triangle'); this.tone(2637, 0.3, 0.1, 'triangle', 0.07); }
  fine() { this.tone(880, 0.15, 0.15, 'square'); this.tone(660, 0.3, 0.15, 'square', 0.16); }
  beep(dist) { const v = Math.max(0, 0.2 - dist / 300); if (v > 0.01) { this.tone(420, 0.18, v, 'square'); this.tone(420, 0.25, v, 'square', 0.24); } }

  tune() {   // La Cucaracha, the horn every nganya seems to have
    const C = 523.25, F = 698.46, A = 880, E = 659.25, D = 587.33;
    const notes = [[C, 0.12], [C, 0.12], [C, 0.12], [F, 0.36], [A, 0.3], [0, 0.12], [C, 0.12], [C, 0.12], [C, 0.12], [F, 0.36], [A, 0.4], [0, 0.15],
      [F, 0.18], [F, 0.12], [E, 0.18], [E, 0.12], [D, 0.18], [D, 0.12], [C, 0.5]];
    let t = 0;
    for (const [f, d] of notes) {
      if (f) { this.tone(f, d * 0.95, 0.14, 'sawtooth', t); this.tone(f * 1.5, d * 0.95, 0.06, 'square', t); }
      t += d + 0.03;
    }
  }
}
