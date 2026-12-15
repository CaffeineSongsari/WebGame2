import { describe, expect, it } from 'vitest';
import { formatLocation, formatPlayTime } from '../src/core/save/format';
import { migrateSlotData, sanitizeSettings } from '../src/core/save/migrations';
import { SaveService, SETTINGS_KEY, slotKey } from '../src/core/save/SaveService';
import { MemoryStorage, STORAGE_PREFIX, createBrowserStorage, type StorageLike } from '../src/core/save/storage';
import {
  DEFAULT_MAX_HP,
  DEFAULT_SETTINGS,
  EXPORT_FORMAT,
  MAX_SLOTS,
  SAVE_VERSION,
  SETTINGS_VERSION,
  type SettingsData,
} from '../src/core/save/types';

function makeClock(startMs = Date.UTC(2026, 0, 1, 0, 0, 0)) {
  let current = startMs;
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

class FlakyStorage implements StorageLike {
  readonly inner = new MemoryStorage();
  failWrites = false;

  getItem(key: string): string | null {
    return this.inner.getItem(key);
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.inner.setItem(key, value);
  }

  removeItem(key: string): void {
    this.inner.removeItem(key);
  }
}

describe('SaveService', () => {
  it('creates, persists and reloads a new game across service instances', () => {
    const storage = new MemoryStorage();
    const clock = makeClock();
    const save = new SaveService(storage, { now: clock.now });

    const data = save.createNewGame(1);
    expect(data.version).toBe(SAVE_VERSION);
    expect(data.slotId).toBe(1);
    expect(data.playTimeMs).toBe(0);
    expect(data.progress.chapterId).toBe('ch1');
    expect(data.progress.stageId).toBe('ch1-01');
    expect(data.progress.checkpointId).toBeNull();
    expect(data.progress.maxHp).toBe(DEFAULT_MAX_HP);
    expect(data.progress.clearedStages).toEqual([]);

    expect(save.persistSlot(data)).toBe(true);
    clock.advance(5000);
    data.playTimeMs = 12_345;
    data.progress.stageId = 'ch1-02';
    expect(save.persistSlot(data)).toBe(true);

    const reloaded = new SaveService(storage).loadSlot(1);
    expect(reloaded).not.toBeNull();
    expect(reloaded?.playTimeMs).toBe(12_345);
    expect(reloaded?.progress.stageId).toBe('ch1-02');
    expect(reloaded?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(reloaded?.updatedAt).toBe('2026-01-01T00:00:05.000Z');
  });

  it('namespaces every stored key under the webgame2 prefix', () => {
    const storage = new MemoryStorage();
    const save = new SaveService(storage);
    const data = save.createNewGame(2);
    save.persistSlot(data);
    save.saveSettings({ ...DEFAULT_SETTINGS });

    expect(storage.keys().sort()).toEqual([SETTINGS_KEY, slotKey(2)].sort());
    for (const key of storage.keys()) expect(key.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(SETTINGS_KEY).not.toBe(slotKey(2));
  });

  it('isolates slots and rejects invalid slot numbers', () => {
    const storage = new MemoryStorage();
    const save = new SaveService(storage);
    const slot1 = save.createNewGame(1);
    slot1.playTimeMs = 1111;
    const slot3 = save.createNewGame(3);
    slot3.playTimeMs = 3333;
    save.persistSlot(slot1);
    save.persistSlot(slot3);

    expect(save.loadSlot(1)?.playTimeMs).toBe(1111);
    expect(save.loadSlot(2)).toBeNull();
    expect(save.loadSlot(3)?.playTimeMs).toBe(3333);
    expect(save.hasSlot(1)).toBe(true);
    expect(save.hasSlot(MAX_SLOTS)).toBe(true);

    expect(save.deleteSlot(1)).toBe(true);
    expect(save.loadSlot(1)).toBeNull();
    expect(save.loadSlot(3)?.playTimeMs).toBe(3333);

    expect(() => save.loadSlot(0)).toThrow(RangeError);
    expect(() => save.loadSlot(MAX_SLOTS + 1)).toThrow(RangeError);
    expect(() => save.loadSlot(1.5)).toThrow(RangeError);
  });

  it('treats corrupt or unsupported save data as empty without throwing', () => {
    const storage = new MemoryStorage();
    const save = new SaveService(storage);
    storage.setItem(slotKey(1), 'not valid json');
    storage.setItem(slotKey(2), JSON.stringify({ version: 99, slotId: 2 }));
    storage.setItem(SETTINGS_KEY, '{broken');

    expect(save.loadSlot(1)).toBeNull();
    expect(save.loadSlot(2)).toBeNull();
    expect(save.loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('sanitizes settings and round-trips them through their own key', () => {
    const storage = new MemoryStorage();
    const save = new SaveService(storage);
    expect(save.loadSettings()).toEqual(DEFAULT_SETTINGS);

    const custom: SettingsData = {
      version: SETTINGS_VERSION,
      masterVolume: 0.3,
      musicVolume: 0,
      sfxVolume: 1,
      screenShake: false,
    };
    expect(save.saveSettings(custom)).toBe(true);
    expect(save.loadSettings()).toEqual(custom);
    expect(storage.getItem(SETTINGS_KEY)).toContain('"masterVolume":0.3');
    expect(storage.getItem(slotKey(1))).toBeNull();

    expect(sanitizeSettings({ version: 1, masterVolume: 5, musicVolume: -2, sfxVolume: 'loud', screenShake: 'yes' })).toEqual({
      version: SETTINGS_VERSION,
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: DEFAULT_SETTINGS.sfxVolume,
      screenShake: DEFAULT_SETTINGS.screenShake,
    });
    expect(sanitizeSettings({ version: SETTINGS_VERSION + 5, masterVolume: 0.1 })).toEqual(DEFAULT_SETTINGS);
  });

  it('exports a slot and imports it into another slot with validation', () => {
    const source = new SaveService(new MemoryStorage());
    const data = source.createNewGame(1);
    data.playTimeMs = 98_765;
    data.progress.stageId = 'ch1-03';
    data.progress.checkpointId = 'cp-2';
    data.progress.clearedStages = ['ch1-01', 'ch1-02'];
    data.progress.collectibles = ['moth-01'];
    data.progress.upgrades = { hookReel: 2 };
    source.persistSlot(data);

    const json = source.exportSlot(1);
    expect(json).not.toBeNull();
    const parsed = JSON.parse(json ?? '{}') as { format: string; data: { slotId: number } };
    expect(parsed.format).toBe(EXPORT_FORMAT);
    expect(parsed.data.slotId).toBe(1);
    expect(source.exportSlot(2)).toBeNull();

    const target = new SaveService(new MemoryStorage());
    const result = target.importSlot(json ?? '', 2);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.slotId).toBe(2);
      expect(result.data.progress.stageId).toBe('ch1-03');
      expect(result.data.progress.upgrades).toEqual({ hookReel: 2 });
    }
    expect(target.loadSlot(1)).toBeNull();
    const imported = target.loadSlot(2);
    expect(imported?.slotId).toBe(2);
    expect(imported?.playTimeMs).toBe(98_765);
    expect(imported?.progress.collectibles).toEqual(['moth-01']);

    expect(target.importSlot('not json', 1).ok).toBe(false);
    expect(target.importSlot('[]', 1).ok).toBe(false);
    expect(target.importSlot(JSON.stringify({ format: 'other-game', data: parsed.data }), 1).ok).toBe(false);
    const brokenData = { ...parsed.data, progress: { ...data.progress, maxHp: 0 } };
    expect(target.importSlot(JSON.stringify({ format: EXPORT_FORMAT, data: brokenData }), 1).ok).toBe(false);
    const newer = { ...parsed.data, version: SAVE_VERSION + 1 };
    expect(target.importSlot(JSON.stringify({ format: EXPORT_FORMAT, data: newer }), 1).ok).toBe(false);
    expect(target.loadSlot(1)).toBeNull();
  });

  it('falls back to memory when a write fails and clears the fallback after recovery', () => {
    const storage = new FlakyStorage();
    const save = new SaveService(storage);
    const data = save.createNewGame(1);
    data.playTimeMs = 500;
    expect(save.persistSlot(data)).toBe(true);

    storage.failWrites = true;
    data.playTimeMs = 900;
    expect(save.persistSlot(data)).toBe(false);
    expect(save.loadSlot(1)?.playTimeMs).toBe(900);
    expect(save.exportSlot(1)).not.toBeNull();

    storage.failWrites = false;
    data.playTimeMs = 1500;
    expect(save.persistSlot(data)).toBe(true);
    expect(save.loadSlot(1)?.playTimeMs).toBe(1500);
    expect(storage.inner.getItem(slotKey(1))).toContain('"playTimeMs":1500');
  });

  it('detects blocked localStorage and falls back to session memory storage', () => {
    const blocked = {
      get localStorage(): Storage {
        throw new Error('SecurityError');
      },
    } as unknown as Window;
    const blockedInfo = createBrowserStorage(blocked);
    expect(blockedInfo.persistent).toBe(false);
    blockedInfo.storage.setItem('probe', 'value');
    expect(blockedInfo.storage.getItem('probe')).toBe('value');

    const backing = new MemoryStorage();
    const ok = { localStorage: backing } as unknown as Window;
    const okInfo = createBrowserStorage(ok);
    expect(okInfo.persistent).toBe(true);
    okInfo.storage.setItem('x', '1');
    expect(backing.getItem('x')).toBe('1');
    expect(backing.keys()).toEqual(['x']);
  });
});

describe('migrateSlotData', () => {
  it('accepts valid v1 data and rejects unknown versions or shapes', () => {
    const save = new SaveService(new MemoryStorage());
    const valid = save.createNewGame(1);
    expect(migrateSlotData(valid)).toEqual(valid);

    expect(migrateSlotData(null)).toBeNull();
    expect(migrateSlotData({ ...valid, version: 0 })).toBeNull();
    expect(migrateSlotData({ ...valid, version: SAVE_VERSION + 1 })).toBeNull();
    expect(migrateSlotData({ ...valid, version: '1' })).toBeNull();
    expect(migrateSlotData({ ...valid, playTimeMs: -1 })).toBeNull();
    expect(migrateSlotData({ ...valid, slotId: MAX_SLOTS + 1 })).toBeNull();
    expect(migrateSlotData({ ...valid, progress: { ...valid.progress, upgrades: { bad: 'x' } } })).toBeNull();
  });
});

describe('format helpers', () => {
  it('formats play time as MM:SS or H:MM:SS', () => {
    expect(formatPlayTime(0)).toBe('00:00');
    expect(formatPlayTime(59_999)).toBe('00:59');
    expect(formatPlayTime(3_661_000)).toBe('1:01:01');
    expect(formatPlayTime(-500)).toBe('00:00');
  });

  it('formats stage locations compactly', () => {
    expect(formatLocation({ chapterId: 'ch1', stageId: 'ch1-01' })).toBe('CH.1-01');
    expect(formatLocation({ chapterId: 'ch12', stageId: 'ch12-04' })).toBe('CH.12-04');
  });
});
