/**
 * Self-contained procedural WebAudio sound effects and ambient music.
 *
 * No audio files are loaded: every sound is synthesized from oscillators,
 * gain envelopes, biquad filters and a small reusable white-noise buffer.
 * The AudioContext is created lazily on the first unlock() (user gesture), and
 * every public method is safe to call in Node/SSR or when audio is unavailable.
 */

export type SfxName =
  | 'jump'
  | 'dash'
  | 'land'
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'attackMomentum'
  | 'hookAttach'
  | 'hookRelease'
  | 'hookEnemy'
  | 'hookPickup'
  | 'obstacleBreak'
  | 'lore'
  | 'auth'
  | 'hit'
  | 'hitMomentum'
  | 'hitBlocked'
  | 'guardBreak'
  | 'enemyDied'
  | 'playerHurt'
  | 'playerDied'
  | 'checkpoint'
  | 'respawn'
  | 'goal'
  | 'stageClear'
  | 'uiMove'
  | 'uiConfirm'
  | 'uiBack';

export interface AudioLike {
  // Small abstraction so Node tests can inject a fake context; keep it minimal.
  readonly currentTime: number;
  readonly destination: AudioNode;
  readonly state?: string;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  createBufferSource(): AudioBufferSourceNode;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBiquadFilter(): BiquadFilterNode;
  resume?(): Promise<void>;
  close?(): Promise<void>;
}

export interface AudioServiceOptions {
  /** Inject a context/factory for tests; default uses window.AudioContext/webkitAudioContext lazily. */
  contextFactory?: () => AudioLike | null;
  settings?: { masterVolume: number; musicVolume: number; sfxVolume: number };
}

type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
type FilterKind = 'lowpass' | 'highpass' | 'bandpass';

interface TonePatch {
  wave: Wave;
  from: number;
  to?: number;
  duration: number;
  volume: number;
  delay?: number;
  attack?: number;
}

interface NoisePatch {
  filter: FilterKind;
  from: number;
  to?: number;
  q?: number;
  duration: number;
  volume: number;
  delay?: number;
}

interface SfxPatch {
  tones: readonly TonePatch[];
  noise?: NoisePatch;
}

function sweep(
  wave: Wave,
  from: number,
  to: number,
  duration: number,
  volume: number,
  delay = 0,
): TonePatch {
  return { wave, from, to, duration, volume, delay };
}

function blip(
  wave: Wave,
  frequency: number,
  duration: number,
  volume: number,
  delay = 0,
): TonePatch {
  return { wave, from: frequency, duration, volume, delay };
}

function noise(
  filter: FilterKind,
  from: number,
  to: number,
  duration: number,
  volume: number,
  q = 0.8,
  delay = 0,
): NoisePatch {
  return { filter, from, to, q, duration, volume, delay };
}

/**
 * Synth patch table. Volumes are per-voice peaks before the sfx/master bus
 * gains (effective peak = patch volume * sfxVolume * masterVolume) and stay
 * at or below 0.25 so layered voices never clip or sound harsh.
 */
const SFX_PATCHES: Record<SfxName, SfxPatch> = {
  jump: {
    tones: [sweep('square', 300, 640, 0.11, 0.14)],
  },
  dash: {
    tones: [sweep('triangle', 520, 180, 0.16, 0.05)],
    noise: noise('bandpass', 1900, 420, 0.22, 0.16, 0.9),
  },
  land: {
    tones: [sweep('triangle', 150, 55, 0.09, 0.18)],
    noise: noise('lowpass', 420, 120, 0.07, 0.09, 0.7),
  },
  attack1: {
    tones: [sweep('square', 520, 300, 0.07, 0.06)],
    noise: noise('bandpass', 1200, 2600, 0.09, 0.12, 1.1),
  },
  attack2: {
    tones: [sweep('triangle', 600, 360, 0.07, 0.06)],
    noise: noise('bandpass', 1700, 3200, 0.09, 0.12, 1.1),
  },
  attack3: {
    tones: [sweep('sawtooth', 420, 170, 0.13, 0.09)],
    noise: noise('bandpass', 900, 1800, 0.14, 0.15, 0.9),
  },
  attackMomentum: {
    tones: [
      sweep('sawtooth', 220, 880, 0.16, 0.12),
      sweep('square', 660, 1320, 0.12, 0.07, 0.04),
      sweep('triangle', 90, 160, 0.18, 0.1),
    ],
    noise: noise('bandpass', 800, 3200, 0.24, 0.18, 0.8),
  },
  hookAttach: {
    tones: [
      sweep('triangle', 880, 1320, 0.06, 0.14),
      sweep('square', 1320, 1760, 0.05, 0.06, 0.03),
    ],
    noise: noise('bandpass', 2000, 4200, 0.08, 0.08, 1.0, 0.02),
  },
  hookRelease: {
    tones: [sweep('square', 720, 480, 0.035, 0.08)],
    noise: noise('highpass', 2000, 1200, 0.03, 0.05, 0.7),
  },
  hookEnemy: {
    tones: [
      sweep('square', 523.25, 783.99, 0.07, 0.11),
      blip('triangle', 1046.5, 0.08, 0.06, 0.02),
    ],
    noise: noise('bandpass', 1800, 2600, 0.06, 0.07, 1.0),
  },
  hookPickup: {
    tones: [
      blip('triangle', 523.25, 0.09, 0.12, 0),
      blip('triangle', 783.99, 0.09, 0.12, 0.07),
      sweep('square', 1046.5, 1567.98, 0.18, 0.07, 0.14),
      blip('sine', 1567.98, 0.22, 0.07, 0.24),
    ],
    noise: noise('highpass', 2600, 3600, 0.14, 0.06, 0.8, 0.1),
  },
  obstacleBreak: {
    tones: [
      sweep('square', 190, 64, 0.13, 0.12),
      sweep('triangle', 118, 46, 0.17, 0.11, 0.02),
    ],
    noise: noise('lowpass', 1700, 260, 0.2, 0.2, 0.8),
  },
  lore: {
    tones: [
      blip('triangle', 587.33, 0.08, 0.09, 0),
      blip('triangle', 880, 0.09, 0.09, 0.075),
      sweep('triangle', 880, 1046.5, 0.16, 0.06, 0.14),
    ],
    noise: noise('highpass', 2800, 1800, 0.09, 0.035, 0.8, 0.02),
  },
  auth: {
    tones: [
      blip('triangle', 659.25, 0.09, 0.1, 0),
      blip('triangle', 880, 0.09, 0.1, 0.08),
      blip('triangle', 1108.73, 0.16, 0.11, 0.16),
      sweep('square', 440, 880, 0.22, 0.05, 0.04),
      sweep('triangle', 220, 440, 0.28, 0.07, 0.04),
    ],
    noise: noise('bandpass', 1800, 900, 0.22, 0.07, 1.2, 0.06),
  },
  hit: {
    tones: [
      sweep('square', 200, 70, 0.1, 0.13),
      sweep('triangle', 120, 50, 0.12, 0.1),
    ],
    noise: noise('lowpass', 1800, 300, 0.12, 0.2, 0.8),
  },
  hitMomentum: {
    tones: [
      sweep('square', 240, 60, 0.18, 0.15),
      sweep('sawtooth', 480, 160, 0.16, 0.1),
      sweep('triangle', 80, 45, 0.2, 0.12),
    ],
    noise: noise('lowpass', 3200, 250, 0.22, 0.22, 0.8),
  },
  hitBlocked: {
    tones: [
      sweep('square', 160, 120, 0.08, 0.1),
      sweep('triangle', 520, 480, 0.05, 0.05, 0.01),
    ],
    noise: noise('bandpass', 1400, 1100, 0.06, 0.1, 3),
  },
  guardBreak: {
    tones: [
      sweep('square', 880, 440, 0.18, 0.11),
      sweep('sawtooth', 1245, 622, 0.16, 0.07, 0.02),
      sweep('triangle', 220, 110, 0.2, 0.08),
    ],
    noise: noise('highpass', 2500, 900, 0.25, 0.16, 0.8),
  },
  enemyDied: {
    tones: [
      sweep('square', 400, 80, 0.2, 0.13),
      sweep('triangle', 700, 1400, 0.12, 0.07, 0.03),
    ],
    noise: noise('bandpass', 1000, 300, 0.22, 0.2, 0.7),
  },
  playerHurt: {
    tones: [
      sweep('sawtooth', 320, 110, 0.24, 0.16),
      sweep('square', 160, 60, 0.24, 0.1),
    ],
    noise: noise('lowpass', 1200, 400, 0.1, 0.08, 0.8),
  },
  playerDied: {
    tones: [
      sweep('sawtooth', 392, 196, 0.35, 0.14),
      sweep('triangle', 294, 98, 0.5, 0.13, 0.12),
      sweep('square', 196, 65, 0.45, 0.08, 0.25),
      sweep('triangle', 110, 55, 0.5, 0.1, 0.2),
    ],
  },
  checkpoint: {
    tones: [
      blip('triangle', 523.25, 0.09, 0.13, 0),
      blip('triangle', 659.25, 0.09, 0.13, 0.07),
      blip('triangle', 783.99, 0.09, 0.13, 0.14),
      blip('triangle', 1046.5, 0.16, 0.14, 0.21),
      blip('square', 783.99, 0.14, 0.045, 0.22),
    ],
  },
  respawn: {
    tones: [
      sweep('triangle', 660, 330, 0.14, 0.1),
      sweep('triangle', 330, 660, 0.18, 0.11, 0.15),
      sweep('sine', 440, 880, 0.16, 0.06, 0.15),
    ],
  },
  goal: {
    tones: [
      blip('square', 392, 0.08, 0.11, 0),
      blip('square', 523.25, 0.08, 0.11, 0.09),
      blip('square', 659.25, 0.08, 0.11, 0.18),
      blip('square', 783.99, 0.1, 0.11, 0.27),
      blip('triangle', 1046.5, 0.34, 0.14, 0.39),
      blip('square', 523.25, 0.34, 0.08, 0.39),
      blip('triangle', 261.63, 0.34, 0.1, 0.39),
    ],
  },
  stageClear: {
    tones: [
      blip('triangle', 261.63, 0.38, 0.07, 0),
      blip('square', 392, 0.12, 0.1, 0),
      blip('square', 523.25, 0.12, 0.1, 0.13),
      blip('square', 659.25, 0.12, 0.1, 0.26),
      blip('square', 783.99, 0.16, 0.11, 0.39),
      blip('square', 659.25, 0.12, 0.09, 0.57),
      blip('square', 783.99, 0.15, 0.1, 0.7),
      blip('triangle', 1046.5, 0.42, 0.14, 0.87),
      blip('square', 523.25, 0.42, 0.08, 0.87),
      blip('triangle', 261.63, 0.42, 0.1, 0.87),
    ],
  },
  uiMove: {
    tones: [blip('square', 620, 0.035, 0.07)],
  },
  uiConfirm: {
    tones: [blip('square', 660, 0.05, 0.09, 0), blip('square', 990, 0.08, 0.09, 0.05)],
  },
  uiBack: {
    tones: [blip('square', 520, 0.05, 0.08, 0), blip('square', 360, 0.08, 0.08, 0.05)],
  },
};

/** Every playable effect name, derived from the patch table so the two cannot drift. */
export const SFX_NAMES: readonly SfxName[] = Object.keys(SFX_PATCHES) as SfxName[];

const DEFAULT_VOLUMES = { masterVolume: 0.8, musicVolume: 0.7, sfxVolume: 0.8 };
const MIN_GAIN = 0.0001;
const NOISE_SAMPLE_RATE = 22050;
const NOISE_SECONDS = 1;
/** Ambient music stays quiet: per-voice peak is at most MUSIC_GAIN * music * master. */
const MUSIC_GAIN = 0.06;
const MUSIC_PHRASE_SECONDS = 12;
const MUSIC_LEAD_SECONDS = 0.05;

interface MusicNote {
  /** Offset from the start of the phrase, in seconds. */
  at: number;
  duration: number;
  frequency: number;
  wave: Wave;
  /** Relative level (0..1) multiplied by MUSIC_GAIN. */
  level: number;
  attack?: number;
  /** Slow swell envelope for drone pads instead of a plain pluck decay. */
  swell?: boolean;
}

/**
 * One 12 second ambient phrase: low drone pads (A -> D, ~55-82 Hz) and sparse
 * high pentatonic plucks. Looped timer-free inside the phrase; phrases are
 * chained by a single setTimeout armed in scheduleMusicPhrase().
 */
const MUSIC_PHRASE: readonly MusicNote[] = [
  { at: 0, duration: 6.4, frequency: 55, wave: 'triangle', level: 0.85, attack: 1.0, swell: true },
  { at: 0.1, duration: 6.3, frequency: 82.41, wave: 'sine', level: 0.5, attack: 1.4, swell: true },
  { at: 6, duration: 6.4, frequency: 73.42, wave: 'triangle', level: 0.8, attack: 1.0, swell: true },
  { at: 6.1, duration: 6.3, frequency: 55, wave: 'sine', level: 0.55, attack: 1.4, swell: true },
  { at: 1.5, duration: 1.1, frequency: 659.25, wave: 'triangle', level: 0.75 },
  { at: 3.0, duration: 1.0, frequency: 523.25, wave: 'triangle', level: 0.6 },
  { at: 4.25, duration: 1.3, frequency: 440, wave: 'triangle', level: 0.7 },
  { at: 6.75, duration: 0.9, frequency: 783.99, wave: 'triangle', level: 0.55 },
  { at: 8.0, duration: 1.1, frequency: 659.25, wave: 'triangle', level: 0.65 },
  { at: 9.25, duration: 1.0, frequency: 587.33, wave: 'triangle', level: 0.6 },
  { at: 10.5, duration: 1.3, frequency: 440, wave: 'triangle', level: 0.7 },
];

function sanitizeVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function sanitizePitch(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.min(4, Math.max(0.25, value));
}

function defaultContextFactory(): AudioLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  return new Ctor();
}

interface MusicVoice {
  source: OscillatorNode;
  gain: GainNode;
}

/**
 * Procedural audio facade.
 *
 * Graph: voiceGain -> sfxGain -> masterGain -> destination
 *                    \-> musicGain -> masterGain -> destination
 * Effective gain = masterVolume * (sfxVolume | musicVolume) * per-voice peak.
 */
export class AudioService {
  private readonly contextFactory: () => AudioLike | null;
  private volumes: { masterVolume: number; musicVolume: number; sfxVolume: number };
  private ctx: AudioLike | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private unlocked = false;
  private resuming = false;
  private noiseBuffer: AudioBuffer | null = null;
  private musicPlaying = false;
  private musicGeneration = 0;
  private musicTimer: ReturnType<typeof setTimeout> | null = null;
  private musicVoices: MusicVoice[] = [];

  constructor(options: AudioServiceOptions = {}) {
    this.contextFactory = options.contextFactory ?? defaultContextFactory;
    this.volumes = {
      masterVolume: sanitizeVolume(options.settings?.masterVolume, DEFAULT_VOLUMES.masterVolume),
      musicVolume: sanitizeVolume(options.settings?.musicVolume, DEFAULT_VOLUMES.musicVolume),
      sfxVolume: sanitizeVolume(options.settings?.sfxVolume, DEFAULT_VOLUMES.sfxVolume),
    };
  }

  /** Call from the first user gesture: creates/resumes AudioContext. Safe to call repeatedly. */
  unlock(): void {
    if (!this.ensureContext()) return;
    this.requestResume();
  }

  /** Update volumes (0..1 each) from SettingsData; applies immediately to master/sfx/music gains. */
  setVolumes(volumes: { masterVolume: number; musicVolume: number; sfxVolume: number }): void {
    if (!volumes) return;
    this.volumes = {
      masterVolume: sanitizeVolume(volumes.masterVolume, this.volumes.masterVolume),
      musicVolume: sanitizeVolume(volumes.musicVolume, this.volumes.musicVolume),
      sfxVolume: sanitizeVolume(volumes.sfxVolume, this.volumes.sfxVolume),
    };
    try {
      this.applyVolumes();
    } catch {
      // Ignore contexts that reject parameter writes.
    }
  }

  /** Play a synthesized sound effect. No-op when locked/unavailable/muted; never throws. */
  play(name: SfxName, options: { volume?: number; pitch?: number } = {}): void {
    try {
      const ctx = this.ctx;
      const bus = this.sfxGain;
      if (!this.unlocked || !ctx || !bus) return;
      if (ctx.state === 'closed') return;
      if (this.volumes.masterVolume <= 0 || this.volumes.sfxVolume <= 0) return;
      const volumeScale = sanitizeVolume(options.volume ?? 1, 1);
      if (volumeScale <= 0) return;
      const pitch = sanitizePitch(options.pitch ?? 1);
      const patch = SFX_PATCHES[name];
      if (!patch) return;

      const at = ctx.currentTime;
      for (const tonePatch of patch.tones) {
        this.scheduleTone(ctx, bus, tonePatch, at, pitch, volumeScale);
      }
      if (patch.noise) {
        this.scheduleNoise(ctx, bus, patch.noise, at, pitch, volumeScale);
      }
    } catch {
      // Audio is optional; never let a failed synth interrupt gameplay.
    }
  }

  /** Start/stop the simple procedural ambient music loop (low drone + sparse plucks). Idempotent. */
  startMusic(): void {
    if (this.musicPlaying) return;
    const ctx = this.ctx;
    if (!this.unlocked || !ctx || !this.musicGain) return;
    this.musicPlaying = true;
    this.musicGeneration += 1;
    try {
      this.scheduleMusicPhrase(this.musicGeneration, ctx.currentTime + MUSIC_LEAD_SECONDS);
    } catch {
      this.stopMusic();
    }
  }

  stopMusic(): void {
    this.musicPlaying = false;
    this.musicGeneration += 1;
    if (this.musicTimer !== null) {
      const timer = this.musicTimer;
      this.musicTimer = null;
      try {
        if (typeof clearTimeout === 'function') clearTimeout(timer);
      } catch {
        // Timer handles from another realm may be rejected; nothing else to cancel.
      }
    }
    const voices = this.musicVoices;
    this.musicVoices = [];
    const now = this.ctx?.currentTime ?? 0;
    for (const voice of voices) {
      try {
        voice.source.stop(now);
      } catch {
        // The voice may have already ended.
      }
      try {
        voice.source.disconnect();
        voice.gain.disconnect();
      } catch {
        // Ignore cleanup errors from closed contexts.
      }
    }
  }

  /** For tests/debug. */
  isUnlocked(): boolean {
    return this.unlocked && this.ctx !== null;
  }

  private ensureContext(): boolean {
    if (this.ctx && this.unlocked) return true;
    try {
      const created = this.contextFactory();
      if (!created) return false;
      const master = created.createGain();
      const sfx = created.createGain();
      const music = created.createGain();
      master.connect(created.destination);
      sfx.connect(master);
      music.connect(master);
      this.ctx = created;
      this.masterGain = master;
      this.sfxGain = sfx;
      this.musicGain = music;
      this.unlocked = true;
      this.applyVolumes();
      return true;
    } catch {
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.musicGain = null;
      this.unlocked = false;
      return false;
    }
  }

  private requestResume(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'suspended' || this.resuming) return;
    const resume = ctx.resume;
    if (typeof resume !== 'function') return;
    this.resuming = true;
    try {
      const pending = resume.call(ctx);
      if (pending && typeof pending.then === 'function') {
        pending.then(
          () => {
            this.resuming = false;
          },
          () => {
            this.resuming = false;
          },
        );
      } else {
        this.resuming = false;
      }
    } catch {
      this.resuming = false;
    }
  }

  private applyVolumes(): void {
    if (this.masterGain) this.masterGain.gain.value = this.volumes.masterVolume;
    if (this.sfxGain) this.sfxGain.gain.value = this.volumes.sfxVolume;
    if (this.musicGain) this.musicGain.gain.value = this.volumes.musicVolume;
  }

  private getNoiseBuffer(ctx: AudioLike): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const length = Math.ceil(NOISE_SECONDS * NOISE_SAMPLE_RATE);
    const buffer = ctx.createBuffer(1, length, NOISE_SAMPLE_RATE);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private scheduleTone(
    ctx: AudioLike,
    bus: GainNode,
    patch: TonePatch,
    at: number,
    pitch: number,
    volumeScale: number,
  ): void {
    const peak = patch.volume * volumeScale;
    if (peak <= 0) return;
    const span = Math.max(0.01, patch.duration);
    const start = at + (patch.delay ?? 0);
    const end = start + span;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = patch.wave;
    const from = Math.max(20, patch.from * pitch);
    osc.frequency.setValueAtTime(from, start);
    if (patch.to !== undefined && patch.to !== patch.from) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, patch.to * pitch), end);
    }

    const attack = Math.min(Math.max(patch.attack ?? 0.004, 0.001), span * 0.5);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(MIN_GAIN, end);
    gain.gain.setValueAtTime(0, end + 0.001);

    osc.connect(gain);
    gain.connect(bus);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Nodes may already be disconnected by a closed context.
      }
    };
    osc.start(start);
    osc.stop(end + 0.02);
  }

  private scheduleNoise(
    ctx: AudioLike,
    bus: GainNode,
    patch: NoisePatch,
    at: number,
    pitch: number,
    volumeScale: number,
  ): void {
    const peak = patch.volume * volumeScale;
    if (peak <= 0) return;
    const buffer = this.getNoiseBuffer(ctx);
    const span = Math.max(0.01, patch.duration);
    const start = at + (patch.delay ?? 0);
    const end = start + span;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    let filter: BiquadFilterNode | null = null;
    let tail: AudioNode = source;
    if (patch.filter) {
      const created = ctx.createBiquadFilter();
      created.type = patch.filter;
      const from = Math.max(20, patch.from * pitch);
      created.frequency.setValueAtTime(from, start);
      if (patch.to !== undefined && patch.to !== patch.from) {
        created.frequency.exponentialRampToValueAtTime(Math.max(20, patch.to * pitch), end);
      }
      created.Q.setValueAtTime(patch.q ?? 0.8, start);
      source.connect(created);
      filter = created;
      tail = created;
    }

    const gain = ctx.createGain();
    const attack = Math.min(0.004, span * 0.3);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(MIN_GAIN, end);
    gain.gain.setValueAtTime(0, end + 0.001);

    tail.connect(gain);
    gain.connect(bus);
    source.onended = () => {
      try {
        source.disconnect();
        filter?.disconnect();
        gain.disconnect();
      } catch {
        // Nodes may already be disconnected by a closed context.
      }
    };
    source.start(start);
    source.stop(end + 0.02);
  }

  private scheduleMusicPhrase(generation: number, phraseStart: number): void {
    const ctx = this.ctx;
    const bus = this.musicGain;
    if (!this.musicPlaying || !this.unlocked || !ctx || !bus) return;
    if (generation !== this.musicGeneration) return;
    if (ctx.state === 'closed') {
      this.musicPlaying = false;
      return;
    }

    const start = Math.max(phraseStart, ctx.currentTime + 0.02);
    for (const note of MUSIC_PHRASE) {
      this.scheduleMusicVoice(ctx, bus, start + note.at, note);
    }

    const nextStart = start + MUSIC_PHRASE_SECONDS;
    if (typeof setTimeout !== 'function') return;
    const delayMs = Math.max(0, (nextStart - ctx.currentTime - MUSIC_LEAD_SECONDS) * 1000);
    this.musicTimer = setTimeout(() => {
      this.musicTimer = null;
      if (!this.musicPlaying || generation !== this.musicGeneration) return;
      try {
        this.scheduleMusicPhrase(generation, nextStart);
      } catch {
        this.stopMusic();
      }
    }, delayMs);
  }

  private scheduleMusicVoice(ctx: AudioLike, bus: GainNode, start: number, note: MusicNote): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const peak = MUSIC_GAIN * note.level;
    const end = start + note.duration;
    const attack = Math.min(note.attack ?? 0.012, note.duration * 0.4);

    osc.type = note.wave;
    osc.frequency.setValueAtTime(note.frequency, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    if (note.swell) {
      const release = Math.min(1.4, note.duration * 0.3);
      gain.gain.linearRampToValueAtTime(peak * 0.55, start + note.duration * 0.5);
      gain.gain.linearRampToValueAtTime(peak * 0.85, end - release);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, end);
    } else {
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, end);
    }
    gain.gain.setValueAtTime(0, end + 0.001);

    osc.connect(gain);
    gain.connect(bus);
    const voice: MusicVoice = { source: osc, gain };
    this.musicVoices.push(voice);
    osc.onended = () => {
      const index = this.musicVoices.indexOf(voice);
      if (index >= 0) this.musicVoices.splice(index, 1);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore cleanup errors from closed contexts.
      }
    };
    osc.start(start);
    osc.stop(end + 0.03);
  }
}
