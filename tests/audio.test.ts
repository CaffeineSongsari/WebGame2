import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AudioService,
  SFX_NAMES,
  type AudioLike,
  type SfxName,
} from '../src/core/audio/AudioService';

interface ParamEvent {
  type: 'set' | 'linear' | 'exponential';
  value: number;
  time: number;
}

class FakeParam {
  value: number;
  readonly events: ParamEvent[] = [];

  constructor(value = 0) {
    this.value = value;
  }

  setValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ type: 'set', value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ type: 'linear', value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    // Matches the real AudioParam restriction; catches envelopes that ramp to 0.
    if (!(value > 0)) throw new RangeError(`exponentialRampToValueAtTime needs a positive value: ${value}`);
    this.value = value;
    this.events.push({ type: 'exponential', value, time });
    return this;
  }
}

class FakeNode {
  readonly connectedTo: unknown[] = [];
  disconnectCalls = 0;

  connect(destination: unknown): unknown {
    this.connectedTo.push(destination);
    return destination;
  }

  disconnect(): void {
    this.disconnectCalls += 1;
  }
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  readonly startCalls: number[] = [];
  readonly stopCalls: number[] = [];
  onended: (() => void) | null = null;

  start(when = 0): void {
    this.startCalls.push(when);
  }

  stop(when = 0): void {
    this.stopCalls.push(when);
  }

  finish(): void {
    this.onended?.();
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
}

class FakeBufferSource extends FakeNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeParam(1);
  readonly detune = new FakeParam(0);
  readonly startCalls: number[] = [];
  readonly stopCalls: number[] = [];
  onended: (() => void) | null = null;

  start(when = 0): void {
    this.startCalls.push(when);
  }

  stop(when = 0): void {
    this.stopCalls.push(when);
  }

  finish(): void {
    this.onended?.();
  }
}

class FakeFilter extends FakeNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  readonly gain = new FakeParam(0);
  readonly detune = new FakeParam(0);
}

class FakeBuffer {
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(channelCount: number, length: number, readonly sampleRate: number) {
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: channelCount }, () => new Float32Array(length));
  }

  get numberOfChannels(): number {
    return this.channels.length;
  }

  get length(): number {
    return this.channels[0]?.length ?? 0;
  }

  getChannelData(channel: number): Float32Array {
    const data = this.channels[channel];
    if (!data) throw new RangeError(`Invalid channel ${channel}`);
    return data;
  }
}

class FakeAudioContext implements AudioLike {
  currentTime = 0;
  state: string;
  readonly destinationNode = new FakeNode();
  readonly destination = this.destinationNode as unknown as AudioNode;
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  readonly bufferSources: FakeBufferSource[] = [];
  readonly filters: FakeFilter[] = [];
  readonly buffers: FakeBuffer[] = [];
  resumeCalls = 0;
  closeCalls = 0;
  resumeImpl: (() => Promise<void>) | null = null;

  constructor(options: { state?: string } = {}) {
    this.state = options.state ?? 'running';
  }

  createOscillator(): OscillatorNode {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc as unknown as OscillatorNode;
  }

  createGain(): GainNode {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain as unknown as GainNode;
  }

  createBufferSource(): AudioBufferSourceNode {
    const source = new FakeBufferSource();
    this.bufferSources.push(source);
    return source as unknown as AudioBufferSourceNode;
  }

  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    const buffer = new FakeBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer as unknown as AudioBuffer;
  }

  createBiquadFilter(): BiquadFilterNode {
    const filter = new FakeFilter();
    this.filters.push(filter);
    return filter as unknown as BiquadFilterNode;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.resumeImpl) return this.resumeImpl();
    if (this.state === 'suspended') this.state = 'running';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
    return Promise.resolve();
  }
}

const EXPECTED_NAMES: readonly SfxName[] = [
  'jump',
  'dash',
  'land',
  'attack1',
  'attack2',
  'attack3',
  'attackMomentum',
  'hookAttach',
  'hookRelease',
  'hookEnemy',
  'hookPickup',
  'obstacleBreak',
  'lore',
  'auth',
  'hit',
  'hitMomentum',
  'hitBlocked',
  'guardBreak',
  'enemyDied',
  'playerHurt',
  'playerDied',
  'checkpoint',
  'respawn',
  'goal',
  'stageClear',
  'uiMove',
  'uiConfirm',
  'uiBack',
];

const DEFAULT_TEST_VOLUMES = { masterVolume: 0.8, musicVolume: 0.7, sfxVolume: 0.8 };

function setup(
  volumeOverrides: Partial<typeof DEFAULT_TEST_VOLUMES> = {},
  state = 'running',
): { ctx: FakeAudioContext; factory: ReturnType<typeof vi.fn<() => AudioLike | null>>; audio: AudioService } {
  const ctx = new FakeAudioContext({ state });
  const factory = vi.fn((): AudioLike | null => ctx);
  const audio = new AudioService({
    contextFactory: factory,
    settings: { ...DEFAULT_TEST_VOLUMES, ...volumeOverrides },
  });
  return { ctx, factory, audio };
}

function getBuses(ctx: FakeAudioContext): { master: FakeGain; sfx: FakeGain; music: FakeGain } {
  const master = ctx.gains[0];
  const sfx = ctx.gains[1];
  const music = ctx.gains[2];
  if (!master || !sfx || !music) throw new Error('Expected master, sfx and music bus gains');
  return { master, sfx, music };
}

/** Largest value reached by a linear attack/sustain ramp (the voice's peak gain). */
function peakOf(gain: FakeGain): number {
  let peak = 0;
  for (const event of gain.gain.events) {
    if (event.type === 'linear') peak = Math.max(peak, event.value);
  }
  return peak;
}

function envelopeTimesAreOrdered(gain: FakeGain): boolean {
  const events = gain.gain.events;
  for (let i = 1; i < events.length; i += 1) {
    if (events[i]!.time < events[i - 1]!.time) return false;
  }
  return true;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AudioService lifecycle', () => {
  it('stays inert in Node without window/AudioContext and never throws', () => {
    expect(typeof window).toBe('undefined');
    const factory = vi.fn(() => null);
    const audio = new AudioService({ contextFactory: factory });
    expect(factory).not.toHaveBeenCalled(); // lazy: context is not touched at construction
    expect(audio.isUnlocked()).toBe(false);

    expect(() => audio.play('jump')).not.toThrow();
    expect(() => audio.startMusic()).not.toThrow();
    expect(() => audio.stopMusic()).not.toThrow();
    expect(() =>
      audio.setVolumes({ masterVolume: 0.5, musicVolume: 0.5, sfxVolume: 0.5 }),
    ).not.toThrow();
    expect(factory).not.toHaveBeenCalled();

    expect(() => audio.unlock()).not.toThrow();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(audio.isUnlocked()).toBe(false);

    expect(() => audio.play('goal')).not.toThrow();
    expect(() => audio.startMusic()).not.toThrow();
    expect(() => audio.unlock()).not.toThrow();
    expect(audio.isUnlocked()).toBe(false);

    // Default factory path with no window at all is also safe.
    const bare = new AudioService();
    expect(() => bare.unlock()).not.toThrow();
    expect(bare.isUnlocked()).toBe(false);
    expect(() => bare.play('hit')).not.toThrow();
    expect(() => bare.startMusic()).not.toThrow();
    expect(() => bare.stopMusic()).not.toThrow();
  });

  it('default factory lazily creates window.AudioContext or webkitAudioContext on unlock()', () => {
    const audio = new AudioService();
    const ctx = new FakeAudioContext();
    function FakeAudioContextCtor(): FakeAudioContext {
      return ctx;
    }
    vi.stubGlobal('window', { AudioContext: FakeAudioContextCtor });
    expect(audio.isUnlocked()).toBe(false);
    expect(ctx.gains).toHaveLength(0);
    audio.unlock();
    expect(audio.isUnlocked()).toBe(true);
    expect(ctx.gains).toHaveLength(3);
    expect(ctx.resumeCalls).toBe(0); // already running
    expect(ctx.oscillators).toHaveLength(0);

    const webkitCtx = new FakeAudioContext({ state: 'suspended' });
    function FakeWebkitAudioContextCtor(): FakeAudioContext {
      return webkitCtx;
    }
    vi.stubGlobal('window', { webkitAudioContext: FakeWebkitAudioContextCtor });
    const webkitAudio = new AudioService();
    webkitAudio.unlock();
    expect(webkitAudio.isUnlocked()).toBe(true);
    expect(webkitCtx.gains).toHaveLength(3);
    expect(webkitCtx.resumeCalls).toBe(1);

    vi.stubGlobal('window', {});
    const unsupported = new AudioService();
    expect(() => unsupported.unlock()).not.toThrow();
    expect(unsupported.isUnlocked()).toBe(false);
  });

  it('unlock() tolerates null and throwing factories and retries on later calls', () => {
    const ctx = new FakeAudioContext();
    let calls = 0;
    const factory = vi.fn((): AudioLike | null => {
      calls += 1;
      if (calls === 1) return null;
      if (calls === 2) throw new Error('AudioContext blocked');
      return ctx;
    });
    const audio = new AudioService({ contextFactory: factory });

    audio.unlock();
    expect(audio.isUnlocked()).toBe(false);
    expect(() => audio.unlock()).not.toThrow();
    expect(audio.isUnlocked()).toBe(false);
    expect(() => audio.play('hit')).not.toThrow();
    expect(ctx.oscillators).toHaveLength(0);

    audio.unlock();
    expect(audio.isUnlocked()).toBe(true);
    expect(factory).toHaveBeenCalledTimes(3);
    audio.play('hit');
    expect(ctx.oscillators.length).toBeGreaterThan(0);
  });

  it('unlock() rolls back and stays silent when bus creation fails', () => {
    const broken = new FakeAudioContext();
    const working = new FakeAudioContext();
    const originalCreateGain = broken.createGain.bind(broken);
    let gainCalls = 0;
    broken.createGain = () => {
      gainCalls += 1;
      if (gainCalls === 2) throw new Error('gain graph failed');
      return originalCreateGain();
    };
    let factoryCalls = 0;
    const factory = vi.fn((): AudioLike => {
      factoryCalls += 1;
      return factoryCalls === 1 ? broken : working;
    });
    const audio = new AudioService({ contextFactory: factory });

    expect(() => audio.unlock()).not.toThrow();
    expect(audio.isUnlocked()).toBe(false);
    expect(() => audio.play('jump')).not.toThrow();
    expect(broken.oscillators).toHaveLength(0);

    audio.unlock();
    expect(audio.isUnlocked()).toBe(true);
    audio.play('jump'); // jump is a single oscillator blip
    expect(working.oscillators).toHaveLength(1);
  });

  it('unlock() builds the bus graph, resumes a suspended context and is idempotent', () => {
    const { ctx, factory, audio } = setup({}, 'suspended');
    expect(audio.isUnlocked()).toBe(false);

    audio.unlock();
    expect(audio.isUnlocked()).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe('running');

    const { master, sfx, music } = getBuses(ctx);
    expect(master.connectedTo).toHaveLength(1);
    expect(master.connectedTo[0]).toBe(ctx.destinationNode);
    expect(sfx.connectedTo).toHaveLength(1);
    expect(sfx.connectedTo[0]).toBe(master);
    expect(music.connectedTo).toHaveLength(1);
    expect(music.connectedTo[0]).toBe(master);
    expect(master.gain.value).toBeCloseTo(0.8, 8);
    expect(sfx.gain.value).toBeCloseTo(0.8, 8);
    expect(music.gain.value).toBeCloseTo(0.7, 8);

    audio.unlock();
    audio.unlock();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(ctx.gains).toHaveLength(3);
    expect(ctx.resumeCalls).toBe(1);
    expect(master.connectedTo).toHaveLength(1);
  });

  it('unlock() ignores rejected resume() promises and retries once settled', async () => {
    const { ctx, audio } = setup({}, 'suspended');
    ctx.resumeImpl = () => Promise.reject(new Error('autoplay blocked'));
    expect(() => audio.unlock()).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.isUnlocked()).toBe(true);
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe('suspended');

    ctx.resumeImpl = null;
    audio.unlock();
    expect(ctx.resumeCalls).toBe(2);
    expect(ctx.state).toBe('running');
  });

  it('unlock() tolerates a resume() that throws synchronously', () => {
    const { ctx, audio } = setup({}, 'suspended');
    ctx.resumeImpl = () => {
      throw new Error('sync resume failure');
    };
    expect(() => audio.unlock()).not.toThrow();
    expect(audio.isUnlocked()).toBe(true);
    expect(ctx.resumeCalls).toBe(1);
  });

  it('applies volumes set before unlock once the context is created', () => {
    const { ctx, audio } = setup();
    audio.setVolumes({ masterVolume: 0.5, musicVolume: 0.25, sfxVolume: 0.75 });
    expect(ctx.gains).toHaveLength(0);
    audio.unlock();
    const { master, sfx, music } = getBuses(ctx);
    expect(master.gain.value).toBe(0.5);
    expect(sfx.gain.value).toBe(0.75);
    expect(music.gain.value).toBe(0.25);
  });

  it('sanitizes volumes passed in constructor options', () => {
    const { ctx, audio } = setup({ masterVolume: 3, musicVolume: Number.NaN, sfxVolume: -0.5 });
    audio.unlock();
    const { master, sfx, music } = getBuses(ctx);
    expect(master.gain.value).toBe(1);
    expect(music.gain.value).toBeCloseTo(0.7, 8);
    expect(sfx.gain.value).toBe(0);
    audio.play('jump');
    expect(ctx.oscillators).toHaveLength(0);
  });
});

describe('AudioService effects', () => {
  it('play() before unlock does not create nodes or touch the factory', () => {
    const { ctx, factory, audio } = setup();
    expect(() => audio.play('jump')).not.toThrow();
    expect(() => audio.play('stageClear', { volume: 1, pitch: 1 })).not.toThrow();
    expect(() => audio.startMusic()).not.toThrow();
    expect(factory).not.toHaveBeenCalled();
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.gains).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(0);
  });

  it('exports every SfxName exactly once', () => {
    expect(SFX_NAMES).toHaveLength(EXPECTED_NAMES.length);
    expect(new Set(SFX_NAMES).size).toBe(SFX_NAMES.length);
    expect([...SFX_NAMES].sort()).toEqual([...EXPECTED_NAMES].sort());
  });

  it('synthesizes every SfxName with scheduled, moderate, auto-stopping voices', () => {
    const { ctx, audio } = setup();
    audio.unlock();
    const { sfx } = getBuses(ctx);
    ctx.currentTime = 4;

    for (const name of SFX_NAMES) {
      const oscStart = ctx.oscillators.length;
      const srcStart = ctx.bufferSources.length;
      const gainStart = ctx.gains.length;
      const filterStart = ctx.filters.length;

      expect(() => audio.play(name), name).not.toThrow();

      const newOsc = ctx.oscillators.slice(oscStart);
      const newSrc = ctx.bufferSources.slice(srcStart);
      const newGains = ctx.gains.slice(gainStart);
      const newFilters = ctx.filters.slice(filterStart);

      expect(newOsc.length + newSrc.length, name).toBeGreaterThan(0);
      expect(newGains.length, name).toBe(newOsc.length + newSrc.length);

      for (const osc of newOsc) {
        expect(osc.type, name).toMatch(/^(sine|square|sawtooth|triangle)$/);
        expect(osc.startCalls, name).toHaveLength(1);
        expect(osc.stopCalls, name).toHaveLength(1);
        expect(osc.startCalls[0], name).toBeGreaterThanOrEqual(4);
        expect(osc.stopCalls[0]!, name).toBeGreaterThan(osc.startCalls[0]!);
        expect(osc.stopCalls[0]!, name).toBeLessThan(4 + 3);
        expect(osc.frequency.events.length, name).toBeGreaterThan(0);
        for (const event of osc.frequency.events) {
          expect(event.value, name).toBeGreaterThan(0);
          expect(event.time, name).toBeGreaterThanOrEqual(osc.startCalls[0]!);
          expect(event.time, name).toBeLessThanOrEqual(osc.stopCalls[0]!);
        }
      }

      for (const src of newSrc) {
        expect(src.buffer, name).not.toBeNull();
        expect(src.startCalls, name).toHaveLength(1);
        expect(src.stopCalls, name).toHaveLength(1);
        expect(src.startCalls[0], name).toBeGreaterThanOrEqual(4);
        expect(src.stopCalls[0]!, name).toBeGreaterThan(src.startCalls[0]!);
        expect(src.stopCalls[0]!, name).toBeLessThan(4 + 3);
      }

      for (const filter of newFilters) {
        expect(['lowpass', 'highpass', 'bandpass'], name).toContain(filter.type);
        expect(filter.frequency.events.length, name).toBeGreaterThan(0);
        for (const event of filter.frequency.events) {
          expect(event.value, name).toBeGreaterThan(0);
          expect(event.time, name).toBeGreaterThanOrEqual(4);
        }
      }

      for (const gain of newGains) {
        const peak = peakOf(gain);
        expect(peak, name).toBeGreaterThan(0);
        expect(peak, name).toBeLessThanOrEqual(0.25);
        expect(gain.connectedTo, name).toContain(sfx);

        const events = gain.gain.events;
        expect(events.length, name).toBeGreaterThanOrEqual(4);
        expect(events[0]!.type, name).toBe('set');
        expect(events[0]!.value, name).toBe(0);
        expect(events[events.length - 1]!.type, name).toBe('set');
        expect(events[events.length - 1]!.value, name).toBe(0);
        expect(envelopeTimesAreOrdered(gain), name).toBe(true);
        const attackEvent = events.find((event) => event.type === 'linear');
        expect(attackEvent, name).toBeDefined();
        expect(attackEvent!.value, name).toBe(peak);
      }
    }

    // Noise voices are used and the generated white-noise buffer is valid + reused.
    expect(ctx.bufferSources.length).toBeGreaterThan(0);
    expect(ctx.filters.length).toBeGreaterThan(0);
    expect(ctx.buffers).toHaveLength(1);
    const buffer = ctx.buffers[0]!;
    expect(buffer.numberOfChannels).toBe(1);
    expect(buffer.sampleRate).toBeGreaterThan(0);
    expect(buffer.duration).toBeGreaterThanOrEqual(0.3);
    const data = buffer.getChannelData(0);
    expect(data.length).toBeGreaterThan(0);
    expect(data.some((value) => value !== 0)).toBe(true);
    for (let i = 0; i < data.length; i += 37) {
      expect(Number.isFinite(data[i]!)).toBe(true);
      expect(Math.abs(data[i]!)).toBeLessThanOrEqual(1);
    }

    // onended cleanup disconnects finished voices so they can be garbage collected.
    const minVoices = Math.min(ctx.oscillators.length, ctx.bufferSources.length);
    for (let i = 0; i < minVoices; i += 1) {
      const osc = ctx.oscillators[i]!;
      const src = ctx.bufferSources[i]!;
      expect(osc.onended).not.toBeNull();
      expect(src.onended).not.toBeNull();
      osc.finish();
      src.finish();
      expect(osc.disconnectCalls).toBe(1);
      expect(src.disconnectCalls).toBe(1);
    }
  });

  it('skips synthesis when muted or volume is zero and scales with volume/pitch options', () => {
    const { ctx, audio } = setup();
    audio.unlock();
    const countNodes = (): number =>
      ctx.oscillators.length + ctx.bufferSources.length + ctx.gains.length + ctx.filters.length;
    const baseline = countNodes();

    audio.play('jump', { volume: 0 });
    audio.play('hit', { volume: -1 });
    expect(countNodes()).toBe(baseline);

    audio.setVolumes({ masterVolume: 0, musicVolume: 0.7, sfxVolume: 0.8 });
    audio.play('jump');
    audio.play('hitMomentum');
    expect(countNodes()).toBe(baseline);

    audio.setVolumes({ masterVolume: 0.8, musicVolume: 0.7, sfxVolume: 0 });
    audio.play('jump');
    expect(countNodes()).toBe(baseline);

    audio.setVolumes({ masterVolume: 1, musicVolume: 1, sfxVolume: 1 });
    // jump is a single square blip: a clean baseline for scaling checks.
    audio.play('jump');
    const baseOsc = ctx.oscillators[ctx.oscillators.length - 1]!;
    const baseGain = ctx.gains[ctx.gains.length - 1]!;
    const basePeak = peakOf(baseGain);
    const baseFreq = baseOsc.frequency.events[0]!.value;

    audio.play('jump', { volume: 0.5 });
    const quietGain = ctx.gains[ctx.gains.length - 1]!;
    expect(peakOf(quietGain)).toBeCloseTo(basePeak * 0.5, 8);

    audio.play('jump', { pitch: 2 });
    const highOsc = ctx.oscillators[ctx.oscillators.length - 1]!;
    expect(highOsc.frequency.events[0]!.value).toBeCloseTo(baseFreq * 2, 6);

    // Non-finite per-call options fall back to defaults instead of muting or throwing.
    audio.play('jump', { volume: Number.NaN, pitch: Number.POSITIVE_INFINITY });
    const fallbackOsc = ctx.oscillators[ctx.oscillators.length - 1]!;
    const fallbackGain = ctx.gains[ctx.gains.length - 1]!;
    expect(peakOf(fallbackGain)).toBeCloseTo(basePeak, 8);
    expect(fallbackOsc.frequency.events[0]!.value).toBeCloseTo(baseFreq, 6);
  });

  it('setVolumes clamps to [0,1], ignores non-finite values and updates bus gains immediately', () => {
    const { ctx, audio } = setup();
    audio.unlock();
    const { master, sfx, music } = getBuses(ctx);
    expect(master.gain.value).toBeCloseTo(0.8, 8);
    expect(sfx.gain.value).toBeCloseTo(0.8, 8);
    expect(music.gain.value).toBeCloseTo(0.7, 8);

    audio.setVolumes({ masterVolume: 1.7, musicVolume: -0.4, sfxVolume: 0.25 });
    expect(master.gain.value).toBe(1);
    expect(music.gain.value).toBe(0);
    expect(sfx.gain.value).toBe(0.25);

    audio.setVolumes({
      masterVolume: Number.NaN,
      musicVolume: Number.POSITIVE_INFINITY,
      sfxVolume: Number.NEGATIVE_INFINITY,
    });
    expect(master.gain.value).toBe(1);
    expect(music.gain.value).toBe(0);
    expect(sfx.gain.value).toBe(0.25);

    // Effective gain = master * sfx * per-sound volume.
    audio.setVolumes({ masterVolume: 1, musicVolume: 1, sfxVolume: 1 });
    audio.play('jump');
    const fullPeak = peakOf(ctx.gains[ctx.gains.length - 1]!);
    audio.setVolumes({ masterVolume: 0.5, musicVolume: 0.3, sfxVolume: 0.4 });
    audio.play('jump');
    const voicePeak = peakOf(ctx.gains[ctx.gains.length - 1]!);
    expect(voicePeak).toBeCloseTo(fullPeak, 8); // per-sound node gain is volume-independent
    expect(voicePeak * master.gain.value * sfx.gain.value).toBeCloseTo(fullPeak * 0.5 * 0.4, 8);
    expect(music.gain.value).toBeCloseTo(0.3, 8);
  });

  it('play() never throws when the context fails mid-synthesis', () => {
    const { ctx, audio } = setup();
    audio.unlock();
    const originalOsc = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      throw new Error('osc failure');
    };
    expect(() => audio.play('jump')).not.toThrow();
    expect(() => audio.play('stageClear')).not.toThrow();
    ctx.createOscillator = originalOsc;

    const originalBuffer = ctx.createBuffer.bind(ctx);
    ctx.createBuffer = () => {
      throw new Error('buffer failure');
    };
    expect(() => audio.play('hit')).not.toThrow();
    ctx.createBuffer = originalBuffer;

    // The service stays usable for sounds that do not hit the failing call.
    expect(() => audio.play('jump')).not.toThrow();
    expect(ctx.oscillators.length).toBeGreaterThan(0);
  });
});

describe('AudioService music', () => {
  it('stopMusic() is a safe no-op before unlock and when idle', () => {
    const { ctx, audio } = setup();
    expect(() => audio.stopMusic()).not.toThrow();
    audio.unlock();
    expect(() => audio.stopMusic()).not.toThrow();
    expect(() => audio.stopMusic()).not.toThrow();
    expect(ctx.oscillators).toHaveLength(0);
  });

  it('startMusic() loops a quiet ambient phrase, is idempotent and stops cleanly', () => {
    vi.useFakeTimers();
    const intervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { ctx, audio } = setup();

    audio.startMusic(); // ignored before unlock
    expect(ctx.oscillators).toHaveLength(0);

    audio.unlock();
    const { master, music, sfx } = getBuses(ctx);
    audio.startMusic();
    const phraseVoices = ctx.oscillators.length;
    expect(phraseVoices).toBeGreaterThan(0);

    const firstVoiceGains = ctx.gains.slice(3);
    expect(firstVoiceGains).toHaveLength(phraseVoices);
    for (const gain of firstVoiceGains) {
      expect(gain.connectedTo).toHaveLength(1);
      expect(gain.connectedTo[0]).toBe(music);
      expect(gain.connectedTo).not.toContain(sfx);
      const peak = peakOf(gain);
      expect(peak).toBeGreaterThan(0);
      expect(peak).toBeLessThanOrEqual(0.06);
      expect(peak * master.gain.value * music.gain.value).toBeLessThanOrEqual(0.06);
    }
    for (const osc of ctx.oscillators) {
      expect(['sine', 'triangle']).toContain(osc.type);
      expect(osc.startCalls).toHaveLength(1);
      expect(osc.stopCalls).toHaveLength(1);
      expect(osc.startCalls[0]).toBeGreaterThanOrEqual(0);
      expect(osc.stopCalls[0]!).toBeGreaterThan(osc.startCalls[0]!);
      expect(osc.stopCalls[0]!).toBeLessThanOrEqual(12.5);
      expect(envelopeTimesAreOrdered(gainForVoice(ctx, osc))).toBe(true);
    }

    audio.startMusic(); // idempotent
    expect(ctx.oscillators).toHaveLength(phraseVoices);

    vi.advanceTimersByTime(12050); // schedules the next phrase when the first ends
    expect(ctx.oscillators).toHaveLength(phraseVoices * 2);
    const loopStarts = ctx.oscillators.slice(phraseVoices).map((osc) => osc.startCalls[0]!);
    expect(Math.min(...loopStarts)).toBeGreaterThanOrEqual(12);

    // stopMusic cancels the pending timer and immediately stops + disconnects active voices.
    const stopCounts = new Map(ctx.oscillators.map((osc) => [osc, osc.stopCalls.length]));
    const disconnectCounts = new Map(ctx.oscillators.map((osc) => [osc, osc.disconnectCalls]));
    audio.stopMusic();
    for (const osc of ctx.oscillators) {
      expect(osc.stopCalls.length).toBe((stopCounts.get(osc) ?? 0) + 1);
      expect(osc.disconnectCalls).toBe((disconnectCounts.get(osc) ?? 0) + 1);
    }

    const totalAfterStop = ctx.oscillators.length;
    audio.stopMusic(); // idempotent
    vi.advanceTimersByTime(120000);
    expect(ctx.oscillators).toHaveLength(totalAfterStop);

    // Restart after stop works and stopping again leaves no lingering timers.
    audio.startMusic();
    expect(ctx.oscillators).toHaveLength(totalAfterStop + phraseVoices);
    audio.stopMusic();
    vi.advanceTimersByTime(120000);
    expect(ctx.oscillators).toHaveLength(totalAfterStop + phraseVoices);
    expect(intervalSpy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops scheduling music once the context is closed', () => {
    vi.useFakeTimers();
    const { ctx, audio } = setup();
    audio.unlock();
    audio.startMusic();
    const voices = ctx.oscillators.length;
    ctx.state = 'closed';
    vi.advanceTimersByTime(12050);
    expect(ctx.oscillators).toHaveLength(voices);
    expect(() => audio.stopMusic()).not.toThrow();
  });

  it('recovers if scheduling music throws on one attempt', () => {
    vi.useFakeTimers();
    const { ctx, audio } = setup();
    audio.unlock();
    const originalOsc = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      throw new Error('music synth failure');
    };
    expect(() => audio.startMusic()).not.toThrow();
    expect(ctx.oscillators).toHaveLength(0);
    ctx.createOscillator = originalOsc;

    audio.startMusic(); // the failed attempt must not leave music stuck as "playing"
    expect(ctx.oscillators.length).toBeGreaterThan(0);
    audio.stopMusic();
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** Music voices are created as osc/gain pairs, after the three bus gains. */
function gainForVoice(ctx: FakeAudioContext, osc: FakeOscillator): FakeGain {
  const index = ctx.oscillators.indexOf(osc);
  return ctx.gains[index + 3]!;
}
