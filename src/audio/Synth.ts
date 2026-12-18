// Small instrument kit on Web Audio nodes. Works on live and offline contexts; every sound in the
// game, music included, is built from these three voices.

export interface ToneOpts {
  at?: number;
  dur?: number;
  vol?: number;
  type?: OscillatorType;
  /** Glide to this pitch over `dur`. */
  to?: number;
  attack?: number;
  /** Part of `dur` (0 to 1) held at full level before the fade. */
  hold?: number;
  /** Low-pass cutoff, and where it glides to. */
  lp?: number;
  lpTo?: number;
  q?: number;
  /** Detuned copies for width, and how far apart they are in cents. */
  voices?: number;
  spread?: number;
  /** Vibrato depth in cents. */
  vib?: number;
  pan?: number;
  /** FM: modulator pitch as a ratio of f, and its depth in Hz. */
  fm?: [ratio: number, depth: number];
}

export interface NoiseOpts {
  at?: number;
  dur?: number;
  vol?: number;
  filter?: BiquadFilterType;
  f?: number;
  to?: number;
  q?: number;
  attack?: number;
  pan?: number;
}

const noiseData = (() => {
  let data: Float32Array<ArrayBuffer> | null = null;
  return (): Float32Array<ArrayBuffer> => {
    if (data) return data;
    data = new Float32Array(65536);
    let s = 1234567;
    for (let i = 0; i < data.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      data[i] = s / 2147483648;
    }
    return data;
  };
})();

export class Synth {
  private readonly noiseBuf: AudioBuffer;
  private shift = 0;

  constructor(
    readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
  ) {
    this.noiseBuf = ctx.createBuffer(1, noiseData().length, ctx.sampleRate);
    this.noiseBuf.copyToChannel(noiseData(), 0);
  }

  tone(f: number, o: ToneOpts = {}): void {
    const { at = 0, dur = 0.3, vol = 0.2, type = 'triangle', attack = 0.004, hold = 0, voices = 1, spread = 14 } = o;
    const env = this.envelope(at, dur, vol / Math.sqrt(voices), attack, hold, o.pan ?? 0);
    let into: AudioNode = env;
    if (o.lp) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = o.q ?? 0.8;
      lp.frequency.setValueAtTime(o.lp, at);
      if (o.lpTo) lp.frequency.exponentialRampToValueAtTime(o.lpTo, at + dur);
      lp.connect(env);
      into = lp;
    }
    for (let i = 0; i < voices; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(f, at);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, at + dur);
      if (voices > 1) osc.detune.value = (i / (voices - 1) - 0.5) * spread;
      if (o.vib) this.mod(5.4, o.vib, osc.detune, at, dur);
      if (o.fm) this.mod(f * o.fm[0], o.fm[1], osc.frequency, at, dur);
      osc.connect(into);
      osc.start(at);
      osc.stop(at + dur + 0.03);
    }
  }

  noise(o: NoiseOpts = {}): void {
    const { at = 0, dur = 0.1, vol = 0.2, filter = 'bandpass', f = 2000, q = 0.8, attack = 0.002 } = o;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filter;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f, at);
    if (o.to) flt.frequency.exponentialRampToValueAtTime(o.to, at + dur);
    src.connect(flt).connect(this.envelope(at, dur, vol, attack, 0, o.pan ?? 0));
    this.shift = (this.shift + 0.137) % 1; // never the same slice twice in a row
    src.start(at, this.shift);
    src.stop(at + dur + 0.03);
  }

  /** Drum: a pitch that drops fast under a click. */
  thump(from: number, to: number, o: { at?: number; dur?: number; vol?: number } = {}): void {
    const { at = 0, dur = 0.3, vol = 0.6 } = o;
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + Math.min(0.09, dur * 0.4));
    osc.connect(this.envelope(at, dur, vol, 0.002, 0.1, 0));
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  private mod(rate: number, depth: number, param: AudioParam, t: number, dur: number): void {
    const lfo = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    lfo.frequency.value = rate;
    g.gain.value = depth;
    lfo.connect(g).connect(param);
    lfo.start(t);
    lfo.stop(t + dur + 0.03);
  }

  private envelope(t: number, dur: number, vol: number, attack: number, hold: number, pan: number): GainNode {
    const g = this.ctx.createGain();
    const a = Math.min(attack, dur * 0.8);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    if (hold) g.gain.setValueAtTime(vol, t + Math.max(a, dur * hold));
    g.gain.exponentialRampToValueAtTime(vol * 0.001, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(this.out);
    } else g.connect(this.out);
    return g;
  }
}

const rooms = new Map<number, AudioBuffer>();

/** Short bright room for everything. */
export function room(ctx: BaseAudioContext, seconds: number): ConvolverNode {
  const conv = ctx.createConvolver();
  const made = rooms.get(seconds);
  if (made) {
    conv.buffer = made;
    return conv;
  }
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  const n = noiseData();
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < len; i++) {
      low += (n[(i + c * 21911) % n.length] - low) * (0.75 - 0.55 * (i / len)); // highs die first
      d[i] = low * (1 - i / len) ** 3;
    }
  }
  rooms.set(seconds, buf);
  conv.buffer = buf;
  return conv;
}

/** Equal-tempered pitch: 0 is D4. */
export const note = (semi: number): number => 293.665 * 2 ** (semi / 12);
