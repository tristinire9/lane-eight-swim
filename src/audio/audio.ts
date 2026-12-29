import { LANE_WIDTH, type RaceState, type SimEvent, type SwimmerState } from '../types';

const MUTE_KEY = 'lane-eight.muted';
/** Short sounds playing at once; rivals' sounds are dropped long before the player's. */
const MAX_VOICES = 26;
const MAX_RIVAL_VOICES = 9;

interface Burst {
  /** Peak gain. */
  gain: number;
  attack: number;
  length: number;
  filter: BiquadFilterType;
  from: number;
  to: number;
  q?: number;
  pan?: number;
  delay?: number;
}

/** Every sound in the game, synthesised. Silent until unlock() is called from a user gesture. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Everything heard through the swimmer's ears: goes dull underwater. */
  private world!: BiquadFilterNode;
  private crowd!: GainNode;
  private crowdTone!: BiquadFilterNode;
  private lapping!: GainNode;
  private noise!: AudioBuffer;
  private voices = 0;
  private rivalVoices = 0;
  private cheer = 0;
  private sinceParams = 0;
  private lastRivalWhoosh = 0;
  private paused = false;
  private _muted: boolean;

  constructor() {
    let muted = false;
    try {
      muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      /* storage blocked: start with sound */
    }
    this._muted = muted;
  }

  get muted(): boolean {
    return this._muted;
  }

  setMuted(m: boolean): void {
    this._muted = m;
    try {
      localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      /* not remembered */
    }
    this.setLevel();
  }

  unlock(): void {
    if (!this.ctx) {
      try {
        this.build(new AudioContext());
      } catch {
        return; // no audio device or no WebAudio: play on in silence
      }
    }
    if (this.ctx!.state === 'suspended') void this.ctx!.resume().catch(() => {});
  }

  /** Silence while the game is paused. Not ctx.suspend(): waking the audio device again can take seconds. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.setLevel();
  }

  private setLevel(): void {
    if (this.ctx) this.master.gain.setTargetAtTime(this._muted || this.paused ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  update(state: RaceState | null, events: SimEvent[], dt: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.cheer = Math.max(0, this.cheer - dt * 0.28);
    const player = state?.swimmers.find((s) => s.id === state.playerId) ?? null;
    if (state && player) for (const e of events) this.onEvent(e, state, player);

    // Slow-moving parameters don't need setting every frame.
    this.sinceParams += dt;
    if (this.sinceParams < 0.06) return;
    this.sinceParams = 0;
    const now = ctx.currentTime;
    const racing = state !== null && state.stage !== 'ready';
    let swell = 0;
    if (state && racing) {
      let lead = 0;
      for (const s of state.swimmers) if (s.distance > lead) lead = s.distance;
      const left = state.distance - Math.max(lead * 0.5 + (player?.distance ?? 0) * 0.5, player?.distance ?? 0);
      swell = state.stage === 'done' ? 0.25 : 0.3 + 0.7 * Math.max(0, 1 - left / 14);
    }
    // A hush falls between "take your marks" and the gun.
    const level = state?.stage === 'ready' ? 0.02 : 0.06 + swell * 0.18 + this.cheer * 0.22;
    this.crowd.gain.setTargetAtTime(level, now, state?.stage === 'ready' ? 0.25 : 0.5);
    this.crowdTone.frequency.setTargetAtTime(700 + swell * 700 + this.cheer * 500, now, 0.4);

    const inWater = player !== null && (player.phase === 'swim' || player.phase === 'turn');
    const under = inWater && player.y < -0.42;
    this.world.frequency.setTargetAtTime(under ? 420 : 16000, now, under ? 0.05 : 0.09);
    const rush = inWater ? Math.min(1, player.speed / 2.2) : 0;
    this.lapping.gain.setTargetAtTime(0.012 + rush * (under ? 0.09 : 0.035), now, 0.15);
  }

  private onEvent(e: SimEvent, state: RaceState, player: SwimmerState): void {
    if (e.type === 'marks') return this.whistle();
    if (e.type === 'gun') return this.tone([880, 1760], 0.42, 0.3, 'square');
    const mine = e.id === player.id;
    const who = mine ? player : state.swimmers.find((s) => s.id === e.id);
    if (!who) return;
    // Rivals: quieter with distance, and placed left or right by lane as the player hears them.
    const dx = (who.x - player.x) / LANE_WIDTH;
    const near = mine ? 1 : 0.34 / (1 + Math.hypot(dx * 0.6, (who.z - player.z) * 0.22));
    const pan = mine ? 0 : Math.max(-0.85, Math.min(0.85, -dx * 0.22 * player.heading));
    switch (e.type) {
      case 'falseStart':
        this.tone([660, 990], 0.13, 0.22, 'square');
        this.tone([660, 990], 0.13, 0.22, 'square', 0.2);
        break;
      case 'dive':
        if (mine) this.burst({ gain: 0.12, attack: 0.05, length: 0.3, filter: 'bandpass', from: 500, to: 1500, q: 0.8 }, mine);
        break;
      case 'splash':
        this.splash(e.strength, near, pan, mine);
        break;
      case 'catch':
        if (mine) this.burst({ gain: 0.05, attack: 0.006, length: 0.1, filter: 'bandpass', from: 1900, to: 900, q: 1.1, pan: e.arm === 'left' ? -0.3 : 0.3 }, mine);
        break;
      case 'stroke':
        this.stroke(e.power, e.grade === 'perfect', near, mine ? (e.arm === 'left' ? -0.35 : 0.35) : pan, mine);
        break;
      case 'breath':
        if (mine) this.gasp(e.side === 'left' ? -0.2 : 0.2);
        break;
      case 'choke':
        if (mine) this.choke();
        break;
      case 'rope':
        if (mine) for (let i = 0; i < 3; i++) this.knock(310 - i * 30, 0.12, i * 0.055);
        break;
      case 'turn':
        if (mine) {
          this.knock(92, 0.55, 0, 0.24);
          this.burst({ gain: 0.2, attack: 0.02, length: 0.55, filter: 'lowpass', from: 900, to: 220 }, true);
          this.cheer = Math.max(this.cheer, 0.25);
        } else this.burst({ gain: 0.2 * near, attack: 0.02, length: 0.3, filter: 'lowpass', from: 700, to: 250, pan }, false);
        break;
      case 'finish':
        if (mine) {
          this.knock(150, 0.4, 0, 0.16);
          this.horn();
          this.cheer = e.place === 1 ? 1 : e.place <= 3 ? 0.75 : 0.45;
        } else {
          this.knock(190, 0.3 * near, 0, 0.1);
          if (e.place === 1) this.cheer = Math.max(this.cheer, 0.5);
        }
        break;
    }
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 5;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this._muted ? 0 : 0.8;
    this.master.connect(limiter);
    this.world = ctx.createBiquadFilter();
    this.world.type = 'lowpass';
    this.world.frequency.value = 16000;
    this.world.Q.value = 0.4;
    this.world.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Crowd: two vowel-ish bands of noise, each wandering at its own pace, so it murmurs, not hisses.
    this.crowd = ctx.createGain();
    this.crowd.gain.value = 0;
    this.crowdTone = ctx.createBiquadFilter();
    this.crowdTone.type = 'lowpass';
    this.crowdTone.frequency.value = 700;
    this.crowdTone.connect(this.crowd).connect(this.world);
    for (const [freq, q, rate, detune, pan] of [
      [430, 1.6, 0.71, 0.23, -0.6],
      [640, 2.2, 0.9, 0.37, 0.6],
      [1150, 2.6, 1.07, 0.61, 0.1],
    ]) {
      const src = this.loop(rate);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = freq;
      band.Q.value = q;
      const amp = ctx.createGain();
      amp.gain.value = 0.9;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = detune;
      const depth = ctx.createGain();
      depth.gain.value = 0.35;
      lfo.connect(depth).connect(amp.gain);
      lfo.start();
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      src.connect(band).connect(amp).connect(p).connect(this.crowdTone);
    }

    // Water moving past the swimmer.
    this.lapping = ctx.createGain();
    this.lapping.gain.value = 0;
    const water = ctx.createBiquadFilter();
    water.type = 'lowpass';
    water.frequency.value = 520;
    this.loop(0.5).connect(water).connect(this.lapping).connect(this.master);
  }

  private loop(rate: number): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(0, Math.random() * 2);
    return src;
  }

  /** Books a voice; false when there are too many already. */
  private claim(source: AudioScheduledSourceNode, mine: boolean): boolean {
    if (this.voices >= MAX_VOICES || (!mine && this.rivalVoices >= MAX_RIVAL_VOICES)) return false;
    this.voices++;
    if (!mine) this.rivalVoices++;
    source.onended = () => {
      this.voices--;
      if (!mine) this.rivalVoices--;
      source.disconnect();
    };
    return true;
  }

  /** A shaped, filtered puff of noise: the raw material for water and breath. */
  private burst(b: Burst, mine: boolean): void {
    const ctx = this.ctx!;
    if (b.gain < 0.004) return;
    const src = ctx.createBufferSource();
    if (!this.claim(src, mine)) return;
    src.buffer = this.noise;
    const t = ctx.currentTime + (b.delay ?? 0);
    const filter = ctx.createBiquadFilter();
    filter.type = b.filter;
    filter.Q.value = b.q ?? 0.5;
    filter.frequency.setValueAtTime(b.from, t);
    filter.frequency.exponentialRampToValueAtTime(b.to, t + b.length);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(b.gain, t + b.attack);
    amp.gain.setTargetAtTime(0, t + b.attack, (b.length - b.attack) / 3.5);
    const pan = ctx.createStereoPanner();
    pan.pan.value = b.pan ?? 0;
    src.connect(filter).connect(amp).connect(pan).connect(this.world);
    src.start(t, Math.random() * 2);
    src.stop(t + b.length * 1.3);
  }

  private splash(strength: number, near: number, pan: number, mine: boolean): void {
    const s = Math.max(0, Math.min(1, strength));
    const g = (0.06 + s * 0.42) * near;
    this.burst({ gain: g, attack: 0.008, length: 0.18 + s * 0.55, filter: 'lowpass', from: 2600 + s * 2400, to: 380, pan }, mine);
    // Droplets falling back.
    if (s > 0.35 && (mine || near > 0.15)) {
      this.burst({ gain: g * 0.4, attack: 0.05, length: 0.35 + s * 0.4, filter: 'highpass', from: 2400, to: 4200, pan, delay: 0.09 }, mine);
      if (mine) this.knock(74, s * 0.4, 0, 0.2);
    }
  }

  private stroke(power: number, perfect: boolean, near: number, pan: number, mine: boolean): void {
    const now = this.ctx!.currentTime;
    if (!mine) {
      if (now - this.lastRivalWhoosh < 0.09) return;
      this.lastRivalWhoosh = now;
    }
    const p = Math.max(0, Math.min(1, power));
    this.burst({ gain: (0.05 + p * 0.32) * near, attack: 0.04 + p * 0.05, length: 0.16 + p * 0.3, filter: 'bandpass', from: 380 + p * 160, to: 1100 + p * 900, q: 0.8, pan }, mine);
    if (mine && perfect) this.knock(196, 0.16, 0, 0.12);
  }

  private gasp(pan: number): void {
    this.burst({ gain: 0.26, attack: 0.16, length: 0.3, filter: 'bandpass', from: 950, to: 2500, q: 2.2, pan }, true);
    this.burst({ gain: 0.1, attack: 0.12, length: 0.26, filter: 'bandpass', from: 2600, to: 3900, q: 3, pan }, true);
  }

  private choke(): void {
    const ctx = this.ctx!;
    for (let i = 0; i < 5; i++) {
      const osc = ctx.createOscillator();
      if (!this.claim(osc, true)) break;
      const t = ctx.currentTime + i * 0.075 + Math.random() * 0.03;
      const f = 190 + Math.random() * 160;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.07);
      this.shape(osc, t, 0.008, 0.08, 0.2);
    }
    this.burst({ gain: 0.2, attack: 0.02, length: 0.16, filter: 'bandpass', from: 700, to: 420, q: 1.4, delay: 0.1 }, true);
    this.burst({ gain: 0.24, attack: 0.015, length: 0.2, filter: 'bandpass', from: 850, to: 380, q: 1.4, delay: 0.36 }, true);
  }

  private knock(freq: number, gain: number, delay = 0, length = 0.07): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    if (gain < 0.004 || !this.claim(osc, true)) return;
    const t = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(freq * 1.6, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.03);
    this.shape(osc, t, 0.003, length, gain);
  }

  private tone(freqs: number[], length: number, gain: number, type: OscillatorType, delay = 0): void {
    const ctx = this.ctx!;
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      if (!this.claim(osc, true)) return;
      osc.type = i ? 'sine' : type;
      osc.frequency.value = f;
      const t = ctx.currentTime + delay;
      const amp = ctx.createGain();
      const g = (i ? 0.6 : 0.32) * gain;
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(g, t + 0.004);
      amp.gain.setValueAtTime(g, t + length - 0.03);
      amp.gain.linearRampToValueAtTime(0, t + length);
      osc.connect(amp).connect(this.master);
      osc.start(t);
      osc.stop(t + length + 0.02);
    });
  }

  private whistle(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    if (!this.claim(osc, true)) return;
    osc.type = 'triangle';
    osc.frequency.value = 2750;
    // The pea rattling: a fast wobble in pitch.
    const pea = ctx.createOscillator();
    pea.frequency.value = 38;
    const depth = ctx.createGain();
    depth.gain.value = 130;
    pea.connect(depth).connect(osc.frequency);
    pea.start(t);
    pea.stop(t + 0.7);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.075, t + 0.03);
    amp.gain.setValueAtTime(0.075, t + 0.45);
    amp.gain.linearRampToValueAtTime(0, t + 0.6);
    osc.connect(amp).connect(this.world);
    osc.start(t);
    osc.stop(t + 0.65);
  }

  private horn(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + 0.05;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1500;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.11, t + 0.04);
    amp.gain.setValueAtTime(0.11, t + 0.75);
    amp.gain.linearRampToValueAtTime(0, t + 1.05);
    tone.connect(amp).connect(this.master);
    for (const f of [233, 294, 349, 466.6]) {
      const osc = ctx.createOscillator();
      if (!this.claim(osc, true)) continue;
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(tone);
      osc.start(t);
      osc.stop(t + 1.1);
    }
  }

  private shape(osc: OscillatorNode, t: number, attack: number, length: number, gain: number): void {
    const amp = this.ctx!.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + attack + length);
    osc.connect(amp).connect(this.world);
    osc.start(t);
    osc.stop(t + attack + length + 0.02);
  }
}
