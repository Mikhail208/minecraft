/**
 * Compact delta-based localStorage persistence adapter.
 * Implements PersistenceAdapter so IndexedDB or cloud storage can drop in later.
 */

import { PersistenceAdapter, SerializedWorldData } from '../core/types';

const STORAGE_KEY = 'kubomir_world_v1';

export class LocalStoragePersistence implements PersistenceAdapter {
  public save(data: SerializedWorldData): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota / private mode storage failures gracefully
    }
  }

  public load(): SerializedWorldData | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<SerializedWorldData>;
      if (
        parsed.version !== 1 ||
        typeof parsed.seed !== 'number' ||
        !Array.isArray(parsed.deltas)
      ) {
        return null;
      }
      return {
        version: 1,
        seed: parsed.seed,
        generatorId: typeof parsed.generatorId === 'string' ? parsed.generatorId : 'hills_v1',
        deltas: parsed.deltas.filter(
          (d): d is [number, number, number, number] =>
            Array.isArray(d) &&
            d.length === 4 &&
            d.every((n) => typeof n === 'number' && Number.isFinite(n)),
        ),
        player: parsed.player,
        selectedSlot: typeof parsed.selectedSlot === 'number' ? parsed.selectedSlot : undefined,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      };
    } catch {
      return null;
    }
  }

  public clear(): void {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
