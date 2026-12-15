import {
  DEFAULT_SETTINGS,
  MAX_SLOTS,
  SAVE_VERSION,
  SETTINGS_VERSION,
  type ProgressData,
  type SaveSlotData,
  type SettingsData,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function parseProgress(raw: unknown): ProgressData | null {
  if (!isRecord(raw)) return null;
  const { chapterId, stageId, checkpointId, maxHp, clearedStages, collectibles, upgrades } = raw;
  if (typeof chapterId !== 'string' || chapterId.length === 0) return null;
  if (typeof stageId !== 'string' || stageId.length === 0) return null;
  if (!(checkpointId === null || typeof checkpointId === 'string')) return null;
  if (typeof maxHp !== 'number' || !Number.isInteger(maxHp) || maxHp < 1) return null;
  if (!isStringArray(clearedStages) || !isStringArray(collectibles)) return null;
  if (!isRecord(upgrades)) return null;

  const cleanUpgrades: Record<string, number> = {};
  for (const [key, value] of Object.entries(upgrades)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    cleanUpgrades[key] = value;
  }

  return {
    chapterId,
    stageId,
    checkpointId,
    maxHp,
    clearedStages: [...clearedStages],
    collectibles: [...collectibles],
    upgrades: cleanUpgrades,
  };
}

function parseLatestSlot(raw: Record<string, unknown>): SaveSlotData | null {
  const { slotId, createdAt, updatedAt, playTimeMs } = raw;
  if (typeof slotId !== 'number' || !Number.isInteger(slotId) || slotId < 1 || slotId > MAX_SLOTS) {
    return null;
  }
  if (typeof createdAt !== 'string' || typeof updatedAt !== 'string') return null;
  if (typeof playTimeMs !== 'number' || !Number.isFinite(playTimeMs) || playTimeMs < 0) return null;

  const progress = parseProgress(raw.progress);
  if (!progress) return null;

  return {
    version: SAVE_VERSION,
    slotId,
    createdAt,
    updatedAt,
    playTimeMs: Math.floor(playTimeMs),
    progress,
  };
}

type SlotMigration = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * Key = version the migration starts from, value = transforms data to the next
 * version. When SAVE_VERSION increases, add an entry here and bump the
 * validator in parseLatestSlot as needed. Older saves then keep working.
 */
const SLOT_MIGRATIONS: Partial<Record<number, SlotMigration>> = {
  // 1: (data) => ({ ...data, version: 2, ... }),
};

/** Upgrade any supported raw slot payload to the latest schema, or null if invalid. */
export function migrateSlotData(raw: unknown): SaveSlotData | null {
  if (!isRecord(raw)) return null;
  const version = raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > SAVE_VERSION) {
    return null;
  }

  let data: Record<string, unknown> = { ...raw };
  for (let current = version; current < SAVE_VERSION; current += 1) {
    const migrate = SLOT_MIGRATIONS[current];
    if (!migrate) return null;
    data = migrate(data);
    data.version = current + 1;
  }

  if (data.version !== SAVE_VERSION) return null;
  return parseLatestSlot(data);
}

function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** Coerce any stored settings payload into valid settings, filling in defaults. */
export function sanitizeSettings(raw: unknown): SettingsData {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  if (typeof raw.version === 'number' && raw.version > SETTINGS_VERSION) {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    version: SETTINGS_VERSION,
    masterVolume: clampVolume(raw.masterVolume, DEFAULT_SETTINGS.masterVolume),
    musicVolume: clampVolume(raw.musicVolume, DEFAULT_SETTINGS.musicVolume),
    sfxVolume: clampVolume(raw.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
    screenShake: typeof raw.screenShake === 'boolean' ? raw.screenShake : DEFAULT_SETTINGS.screenShake,
  };
}
