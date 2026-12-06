// Every sound is made here, at run time, with the Web Audio API: no samples,
// so nothing to license. Short, quiet and warm, not chiptune. Nothing plays
// before the first gesture (the context is made inside one), nothing plays
// while muted or while the page is hidden, and the switch is remembered per
// viewer.

import { readLocal, writeLocal } from './local.ts';

export type Sound =
  /** A stem snapped: choosing a mushroom. */
  | 'snap'
  /** One soft chew. */
  | 'chew'
  | 'swallow'
  /** A small shop bell: surviving. */
  | 'bell'
  /** A dull thud as the stamp lands. */
  | 'thud'
  /** One wheezy harmonium chord: dying. */
  | 'wheeze'
  /** A pencil scratch: a Log line written, a blank filled. */
  | 'scratch';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = readLocal('sound') === 'off';
let hidden = typeof document !== 'undefined' && document.hidden;

const listeners = new Set<() => void>();

export const isMuted = (): boolean => muted;

export const setMuted = (value: boolean): void => {
  muted = value;
  writeLocal('sound', value ? 'off' : 'on');
  if (master !== null && ctx !== null) {
    master.gain.setTargetAtTime(value ? 0 : 1, ctx.currentTime, 0.02);
  }
  for (const listener of listeners) listener();
};

export const onMuteChange = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    if (ctx === null) return;
    if (hidden) void ctx.suspend();
    else void ctx.resume();
  });
}

/**
 * Make the audio context. Call it from inside a user gesture (a tap); until
 * then nothing can play.
 */
export const unlockSound = (): void => {
  if (ctx !== null) {
    if (ctx.state === 'suspended' && !hidden) void ctx.resume();
    return;
  }
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
};

const noiseBuffer = (c: AudioContext, seconds: number): AudioBuffer => {
  const length = Math.max(1, Math.floor(c.sampleRate * seconds));
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  // A fixed LCG, so every sound is the same each time.
  let seed = 0x2f6b;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return buffer;
};

type Env = { at: number; peak: number; attack: number; decay: number };

const envelope = (c: AudioContext, env: Env): GainNode => {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, env.at);
  g.gain.exponentialRampToValueAtTime(env.peak, env.at + env.attack);
  g.gain.exponentialRampToValueAtTime(0.0001, env.at + env.attack + env.decay);
  return g;
};

const noise = (
  c: AudioContext,
  out: AudioNode,
  opts: Env & {
    type: BiquadFilterType;
    freq: number;
    q: number;
    length: number;
  }
): void => {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, opts.length);
  const filter = c.createBiquadFilter();
  filter.type = opts.type;
  filter.frequency.value = opts.freq;
  filter.Q.value = opts.q;
  const g = envelope(c, opts);
  src.connect(filter).connect(g).connect(out);
  src.start(opts.at);
  src.stop(opts.at + opts.length);
};

const tone = (
  c: AudioContext,
  out: AudioNode,
  opts: Env & {
    type: OscillatorType;
    freq: number;
    to?: number;
    detune?: number;
  }
): void => {
  const osc = c.createOscillator();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freq, opts.at);
  if (opts.to !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      opts.to,
      opts.at + opts.attack + opts.decay
    );
  }
  osc.detune.value = opts.detune ?? 0;
  const g = envelope(c, opts);
  osc.connect(g).connect(out);
  osc.start(opts.at);
  osc.stop(opts.at + opts.attack + opts.decay + 0.05);
};

const SOUNDS: Record<
  Sound,
  (c: AudioContext, out: AudioNode, t: number) => void
> = {
  snap: (c, out, t) => {
    noise(c, out, {
      at: t,
      peak: 0.22,
      attack: 0.002,
      decay: 0.05,
      type: 'bandpass',
      freq: 2600,
      q: 1.4,
      length: 0.08,
    });
    noise(c, out, {
      at: t + 0.012,
      peak: 0.08,
      attack: 0.002,
      decay: 0.07,
      type: 'lowpass',
      freq: 900,
      q: 0.7,
      length: 0.1,
    });
  },
  chew: (c, out, t) => {
    noise(c, out, {
      at: t,
      peak: 0.12,
      attack: 0.02,
      decay: 0.14,
      type: 'lowpass',
      freq: 520,
      q: 1.1,
      length: 0.2,
    });
    noise(c, out, {
      at: t + 0.04,
      peak: 0.05,
      attack: 0.01,
      decay: 0.08,
      type: 'bandpass',
      freq: 1500,
      q: 2,
      length: 0.12,
    });
  },
  swallow: (c, out, t) => {
    tone(c, out, {
      at: t,
      peak: 0.1,
      attack: 0.03,
      decay: 0.22,
      type: 'sine',
      freq: 170,
      to: 90,
    });
    noise(c, out, {
      at: t,
      peak: 0.04,
      attack: 0.04,
      decay: 0.2,
      type: 'lowpass',
      freq: 400,
      q: 0.8,
      length: 0.3,
    });
  },
  bell: (c, out, t) => {
    // A small brass bell: a struck partial and two inharmonic ones above.
    for (const [ratio, peak, decay] of [
      [1, 0.09, 1.1],
      [2.76, 0.035, 0.6],
      [5.4, 0.015, 0.3],
    ] as const) {
      tone(c, out, {
        at: t,
        peak,
        attack: 0.004,
        decay,
        type: 'sine',
        freq: 1320 * ratio,
      });
    }
    tone(c, out, {
      at: t + 0.16,
      peak: 0.05,
      attack: 0.004,
      decay: 0.8,
      type: 'sine',
      freq: 1320,
    });
  },
  thud: (c, out, t) => {
    tone(c, out, {
      at: t,
      peak: 0.22,
      attack: 0.003,
      decay: 0.16,
      type: 'sine',
      freq: 120,
      to: 55,
    });
    noise(c, out, {
      at: t,
      peak: 0.1,
      attack: 0.002,
      decay: 0.06,
      type: 'lowpass',
      freq: 700,
      q: 0.7,
      length: 0.08,
    });
  },
  wheeze: (c, out, t) => {
    // A harmonium's minor chord, reeds a little out with each other, with
    // the bellows' breath under it.
    const lowpass = c.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1400;
    lowpass.connect(out);
    for (const [freq, detune] of [
      [146.8, -6],
      [174.6, 5],
      [220, -3],
      [293.7, 7],
    ] as const) {
      tone(c, lowpass, {
        at: t,
        peak: 0.028,
        attack: 0.18,
        decay: 1.2,
        type: 'sawtooth',
        freq,
        detune,
      });
    }
    noise(c, out, {
      at: t,
      peak: 0.03,
      attack: 0.2,
      decay: 1.0,
      type: 'bandpass',
      freq: 800,
      q: 0.6,
      length: 1.3,
    });
  },
  scratch: (c, out, t) => {
    noise(c, out, {
      at: t,
      peak: 0.05,
      attack: 0.01,
      decay: 0.09,
      type: 'highpass',
      freq: 3800,
      q: 0.9,
      length: 0.12,
    });
    noise(c, out, {
      at: t + 0.09,
      peak: 0.035,
      attack: 0.01,
      decay: 0.07,
      type: 'highpass',
      freq: 4200,
      q: 0.9,
      length: 0.1,
    });
  },
};

/** Play one sound, `delay` seconds from now. Silent when it may not play. */
export const play = (sound: Sound, delay = 0): void => {
  if (ctx === null || master === null || muted || hidden) return;
  try {
    SOUNDS[sound](ctx, master, ctx.currentTime + Math.max(0, delay));
  } catch {
    // A sound that fails is no reason to stop the game.
  }
};
