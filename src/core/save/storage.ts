/**
 * All keys written by the game share this prefix. GitHub Pages project sites
 * live under the same origin (username.github.io), so every key must be
 * namespaced to avoid colliding with other games hosted by the same account.
 */
export const STORAGE_PREFIX = 'webgame2:';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** In-memory storage used as a fallback when localStorage is unavailable. */
export class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  keys(): string[] {
    return [...this.data.keys()];
  }
}

class LocalStorageAdapter implements StorageLike {
  constructor(private readonly storage: Storage) {}

  getItem(key: string): string | null {
    return this.storage.getItem(key);
  }

  setItem(key: string, value: string): void {
    this.storage.setItem(key, value);
  }

  removeItem(key: string): void {
    this.storage.removeItem(key);
  }
}

export interface BrowserStorageInfo {
  storage: StorageLike;
  /** False when localStorage is blocked (private mode, disabled cookies, ...). */
  persistent: boolean;
}

/**
 * Detect whether localStorage is usable and wrap it. On failure the game keeps
 * running against memory storage for the current session.
 */
export function createBrowserStorage(win: Window = window): BrowserStorageInfo {
  try {
    const storage = win.localStorage;
    if (!storage) throw new Error('localStorage is unavailable');
    const probeKey = `${STORAGE_PREFIX}__probe__`;
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return { storage: new LocalStorageAdapter(storage), persistent: true };
  } catch {
    return { storage: new MemoryStorage(), persistent: false };
  }
}
