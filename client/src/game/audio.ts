// Som 100% sintetizado e original (WebAudio): nenhum sample, nenhuma
// música de outro jogo. Ambiente = acorde menor lento + dedilhado esparso.

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;

  ensure() {
    try {
      if (this.ctx) {
        if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
        return;
      }
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.startAmbient();
    } catch {
      // Sem som é melhor que jogo travado: segue mudo.
      this.ctx = null;
      this.master = null;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  private noise(dur: number, vol: number, freq: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = 0.9;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
  }

  swing() {
    this.noise(0.14, 0.16, 2600);
    this.tone(880, 0.1, "sine", 0.03, 420);
  }
  hit() {
    this.noise(0.1, 0.22, 900);
    this.tone(210, 0.12, "triangle", 0.16, 90);
  }
  enemyDie() {
    this.tone(520, 0.28, "triangle", 0.14, 130);
    this.noise(0.22, 0.12, 600);
  }
  hurt() {
    this.tone(340, 0.22, "sawtooth", 0.1, 140);
    this.noise(0.16, 0.14, 500);
  }
  jump() {
    this.tone(300, 0.16, "sine", 0.05, 560);
  }
  dash() {
    this.noise(0.22, 0.14, 1800);
  }
  pogo() {
    this.tone(500, 0.14, "sine", 0.1, 900);
  }
  healTick() {
    this.tone(660, 0.3, "sine", 0.06, 990);
  }
  spear() {
    this.noise(0.18, 0.12, 3200);
    this.tone(1200, 0.16, "sine", 0.05, 700);
  }
  coin() {
    this.tone(1320, 0.09, "square", 0.035);
    this.tone(1760, 0.14, "square", 0.03, undefined, 0.06);
  }
  pickup() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, "triangle", 0.09, undefined, i * 0.09));
  }
  bench() {
    [392, 523, 659].forEach((f, i) => this.tone(f, 0.6, "sine", 0.07, undefined, i * 0.12));
  }
  death() {
    this.tone(440, 1.1, "triangle", 0.14, 110);
    this.noise(0.7, 0.1, 300);
  }
  bossSting() {
    [110, 116.5, 220].forEach((f) => this.tone(f, 1.4, "sawtooth", 0.06));
    this.noise(0.8, 0.08, 240);
  }
  bossPhase() {
    [220, 233, 440, 466].forEach((f, i) => this.tone(f, 0.5, "sawtooth", 0.07, undefined, i * 0.08));
  }
  breakWall() {
    this.noise(0.4, 0.25, 350);
    this.tone(90, 0.4, "triangle", 0.18, 50);
  }
  buy() {
    [784, 1046, 1318].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.08, undefined, i * 0.07));
  }

  private startAmbient() {
    if (!this.ctx || !this.master) return;
    // Acorde de fundo bem baixinho (Lá menor com nona), respirando devagar.
    const chord = [110, 164.8, 261.6, 493.9];
    for (const freq of chord) {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.012;
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.05 + Math.random() * 0.05;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 0.007;
      lfo.connect(lfoGain).connect(gain.gain);
      osc.connect(gain).connect(this.master);
      osc.start();
      lfo.start();
    }
    // Dedilhado esparso original em pentatônica menor.
    const notes = [440, 523.25, 587.33, 659.25, 783.99, 880];
    const pluck = () => {
      if (Math.random() < 0.75) {
        const f = notes[Math.floor(Math.random() * notes.length)] ?? 440;
        this.tone(f, 1.6, "sine", 0.028);
        if (Math.random() < 0.3) this.tone(f * 1.5, 1.2, "sine", 0.014, undefined, 0.35);
      }
      window.setTimeout(pluck, 2600 + Math.random() * 3400);
    };
    window.setTimeout(pluck, 1200);
  }
}
