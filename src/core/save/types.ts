export const SAVE_VERSION = 1;
export const SETTINGS_VERSION = 1;
export const MAX_SLOTS = 3;
export const DEFAULT_MAX_HP = 5;
export const EXPORT_FORMAT = 'webgame2-save';

export const START_CHAPTER_ID = 'ch1';
export const START_STAGE_ID = 'ch1-01';

/** Persistent campaign progress. Physics state is never stored; respawn at checkpoints. */
export interface ProgressData {
  chapterId: string;
  stageId: string;
  checkpointId: string | null;
  maxHp: number;
  clearedStages: string[];
  collectibles: string[];
  upgrades: Record<string, number>;
}

export interface SaveSlotData {
  version: number;
  slotId: number;
  createdAt: string;
  updatedAt: string;
  playTimeMs: number;
  progress: ProgressData;
}

export interface SettingsData {
  version: number;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  screenShake: boolean;
}

export const DEFAULT_SETTINGS: Readonly<SettingsData> = Object.freeze({
  version: SETTINGS_VERSION,
  masterVolume: 0.8,
  musicVolume: 0.7,
  sfxVolume: 0.8,
  screenShake: true,
});

export interface SaveExportEnvelope {
  format: typeof EXPORT_FORMAT;
  exportedAt: string;
  data: SaveSlotData;
}
