import { migrateSlotData, sanitizeSettings } from './migrations';
import { STORAGE_PREFIX, type StorageLike } from './storage';
import {
  DEFAULT_MAX_HP,
  DEFAULT_SETTINGS,
  EXPORT_FORMAT,
  MAX_SLOTS,
  SAVE_VERSION,
  SETTINGS_VERSION,
  START_CHAPTER_ID,
  START_STAGE_ID,
  type SaveExportEnvelope,
  type SaveSlotData,
  type SettingsData,
} from './types';

export const SLOT_KEY_PREFIX = `${STORAGE_PREFIX}save:slot:`;
export const SETTINGS_KEY = `${STORAGE_PREFIX}settings`;

export function slotKey(slot: number): string {
  return `${SLOT_KEY_PREFIX}${slot}`;
}

export type ImportResult =
  | { ok: true; data: SaveSlotData }
  | { ok: false; error: string };

export interface SaveServiceOptions {
  /** False when the browser refused persistent storage; UI shows a notice. */
  persistent?: boolean;
  now?: () => Date;
}

/**
 * Versioned save/settings facade over a StorageLike.
 *
 * Writes never throw: if storage fails (quota exceeded, revoked permission),
 * the value is kept in a session-only memory fallback and the method returns
 * false so the UI can warn the player without interrupting play.
 */
export class SaveService {
  private readonly fallback = new Map<string, string>();
  private readonly persistent: boolean;
  private readonly now: () => Date;

  constructor(
    private readonly storage: StorageLike,
    options: SaveServiceOptions = {},
  ) {
    this.persistent = options.persistent ?? true;
    this.now = options.now ?? (() => new Date());
  }

  get isPersistent(): boolean {
    return this.persistent;
  }

  private assertSlot(slot: number): void {
    if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SLOTS) {
      throw new RangeError(`Invalid save slot: ${slot}`);
    }
  }

  private readRaw(key: string): string | null {
    const memoryValue = this.fallback.get(key);
    if (memoryValue !== undefined) return memoryValue;
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }

  private writeRaw(key: string, value: string): boolean {
    try {
      this.storage.setItem(key, value);
      this.fallback.delete(key);
      return true;
    } catch {
      this.fallback.set(key, value);
      return false;
    }
  }

  private removeRaw(key: string): boolean {
    this.fallback.delete(key);
    try {
      this.storage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  /** Build a fresh campaign in the given slot. Does not write to storage. */
  createNewGame(slot: number): SaveSlotData {
    this.assertSlot(slot);
    const timestamp = this.now().toISOString();
    return {
      version: SAVE_VERSION,
      slotId: slot,
      createdAt: timestamp,
      updatedAt: timestamp,
      playTimeMs: 0,
      progress: {
        chapterId: START_CHAPTER_ID,
        stageId: START_STAGE_ID,
        checkpointId: null,
        maxHp: DEFAULT_MAX_HP,
        clearedStages: [],
        collectibles: [],
        upgrades: {},
      },
    };
  }

  loadSlot(slot: number): SaveSlotData | null {
    this.assertSlot(slot);
    const raw = this.readRaw(slotKey(slot));
    if (raw === null) return null;
    try {
      return migrateSlotData(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  hasSlot(slot: number): boolean {
    return this.loadSlot(slot) !== null;
  }

  /** Write a slot's data. Updates data.updatedAt; returns false if only memory fallback succeeded. */
  persistSlot(data: SaveSlotData): boolean {
    this.assertSlot(data.slotId);
    data.updatedAt = this.now().toISOString();
    return this.writeRaw(slotKey(data.slotId), JSON.stringify(data));
  }

  deleteSlot(slot: number): boolean {
    this.assertSlot(slot);
    return this.removeRaw(slotKey(slot));
  }

  loadSettings(): SettingsData {
    const raw = this.readRaw(SETTINGS_KEY);
    if (raw === null) return { ...DEFAULT_SETTINGS };
    try {
      return sanitizeSettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveSettings(settings: SettingsData): boolean {
    const normalized = sanitizeSettings(settings);
    return this.writeRaw(
      SETTINGS_KEY,
      JSON.stringify({ ...normalized, version: SETTINGS_VERSION }),
    );
  }

  /** Serialize a slot as a portable JSON document for backup. */
  exportSlot(slot: number): string | null {
    const data = this.loadSlot(slot);
    if (!data) return null;
    const envelope: SaveExportEnvelope = {
      format: EXPORT_FORMAT,
      exportedAt: this.now().toISOString(),
      data,
    };
    return JSON.stringify(envelope, null, 2);
  }

  /** Validate an exported save document and write it into targetSlot. */
  importSlot(json: string, targetSlot: number): ImportResult {
    this.assertSlot(targetSlot);
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, error: '세이브 파일을 읽을 수 없습니다. (JSON 형식 오류)' };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: '세이브 파일 형식이 올바르지 않습니다.' };
    }
    const envelope = parsed as Record<string, unknown>;
    if (envelope.format !== EXPORT_FORMAT) {
      return { ok: false, error: 'WebGame2 세이브 파일이 아닙니다.' };
    }
    const data = migrateSlotData(envelope.data);
    if (!data) {
      return { ok: false, error: '세이브 데이터가 손상되었거나 지원하지 않는 버전입니다.' };
    }
    const imported: SaveSlotData = { ...data, slotId: targetSlot };
    if (!this.persistSlot(imported)) {
      return { ok: false, error: '저장 공간에 기록하지 못했습니다.' };
    }
    return { ok: true, data: imported };
  }
}
