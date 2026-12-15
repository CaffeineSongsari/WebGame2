import { describe, expect, it } from 'vitest';
import { SaveService } from '../src/core/save/SaveService';
import { createCombatLevel } from '../src/gameplay/level/combatLevel';
import {
  enterStage,
  recordCheckpoint,
  recordStageClear,
  resolveCheckpointIndex,
  resolveStageId,
} from '../src/gameplay/campaign/progress';

function newSlot() {
  const save = new SaveService({
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  return save.createNewGame(1);
}

describe('campaign progress helpers', () => {
  it('resolves the stage to load from request, saved progress and unlock rules', () => {
    const slot = newSlot();
    expect(resolveStageId(undefined, slot)).toBe('ch1-01');
    expect(resolveStageId(null, slot)).toBe('ch1-01');
    expect(resolveStageId('bogus', slot)).toBe('ch1-01');
    // Locked stages are ignored in favour of the saved/unlocked stage.
    expect(resolveStageId('ch1-02', slot)).toBe('ch1-01');
    expect(resolveStageId('ch1-03', slot)).toBe('ch1-01');

    slot.progress.clearedStages.push('ch1-01');
    expect(resolveStageId('ch1-02', slot)).toBe('ch1-02');
    expect(resolveStageId('ch1-03', slot)).toBe('ch1-01');
    slot.progress.stageId = 'ch1-02';
    expect(resolveStageId(undefined, slot)).toBe('ch1-02');

    // Tampered saved stage stays locked -> fall back to stage 1.
    slot.progress.stageId = 'ch1-03';
    expect(resolveStageId(undefined, slot)).toBe('ch1-01');

    slot.progress.clearedStages.push('ch1-02');
    expect(resolveStageId('ch1-03', slot)).toBe('ch1-03');
    expect(resolveStageId(undefined, slot)).toBe('ch1-03');
  });

  it('resolves checkpoint ids to checkpoint indices', () => {
    const level = createCombatLevel();
    expect(resolveCheckpointIndex(level, null)).toBe(0);
    expect(resolveCheckpointIndex(level, undefined)).toBe(0);
    expect(resolveCheckpointIndex(level, 'start')).toBe(0);
    expect(resolveCheckpointIndex(level, 'cp1')).toBe(1);
    expect(resolveCheckpointIndex(level, 'cp2')).toBe(2);
    expect(resolveCheckpointIndex(level, 'unknown-cp')).toBe(0);
  });

  it('enterStage keeps a saved checkpoint only when re-entering the same stage', () => {
    const combat = createCombatLevel();
    const boss = { checkpoints: [{ id: 'start', x: 56, y: 309 }, { id: 'cp_boss', x: 280, y: 309 }] };
    const slot = newSlot();
    slot.progress.clearedStages.push('ch1-01', 'ch1-02');
    slot.progress.stageId = 'ch1-01';
    slot.progress.checkpointId = 'cp2';

    const same = enterStage(slot, 'ch1-01', combat);
    expect(same).toEqual({ stageId: 'ch1-01', checkpointIndex: 2, checkpointId: 'cp2' });
    expect(slot.progress.stageId).toBe('ch1-01');
    expect(slot.progress.checkpointId).toBe('cp2');

    const moved = enterStage(slot, 'ch1-03', boss);
    expect(moved).toEqual({ stageId: 'ch1-03', checkpointIndex: 0, checkpointId: null });
    expect(slot.progress.stageId).toBe('ch1-03');
    expect(slot.progress.checkpointId).toBeNull();

    // A stale checkpoint id from storage is ignored.
    slot.progress.stageId = 'ch1-03';
    slot.progress.checkpointId = 'cp2';
    const stale = enterStage(slot, 'ch1-03', boss);
    expect(stale.checkpointIndex).toBe(0);
    expect(stale.checkpointId).toBeNull();

    slot.progress.checkpointId = 'cp_boss';
    const resumed = enterStage(slot, 'ch1-03', boss);
    expect(resumed).toEqual({ stageId: 'ch1-03', checkpointIndex: 1, checkpointId: 'cp_boss' });
  });

  it('recordCheckpoint writes chapter, stage and checkpoint into progress', () => {
    const slot = newSlot();
    recordCheckpoint(slot, 'ch1-02', 'cp2');
    expect(slot.progress.chapterId).toBe('ch1');
    expect(slot.progress.stageId).toBe('ch1-02');
    expect(slot.progress.checkpointId).toBe('cp2');
    recordCheckpoint(slot, 'ch1-02', 'cp3');
    expect(slot.progress.checkpointId).toBe('cp3');
  });

  it('recordStageClear unlocks the next stage, clears checkpoints and detects chapter completion', () => {
    const slot = newSlot();
    slot.progress.checkpointId = 'cp2';

    const first = recordStageClear(slot, 'ch1-01');
    expect(first).toEqual({
      firstClear: true,
      nextStageId: 'ch1-02',
      chapterComplete: false,
      clearedCount: 1,
    });
    expect(slot.progress.clearedStages).toEqual(['ch1-01']);
    expect(slot.progress.stageId).toBe('ch1-02');
    expect(slot.progress.checkpointId).toBeNull();

    // Replaying a cleared stage does not duplicate entries.
    const replay = recordStageClear(slot, 'ch1-01');
    expect(replay.firstClear).toBe(false);
    expect(replay.clearedCount).toBe(1);
    expect(slot.progress.clearedStages).toEqual(['ch1-01']);

    const second = recordStageClear(slot, 'ch1-02');
    expect(second).toEqual({
      firstClear: true,
      nextStageId: 'ch1-03',
      chapterComplete: false,
      clearedCount: 2,
    });
    expect(slot.progress.stageId).toBe('ch1-03');

    const third = recordStageClear(slot, 'ch1-03');
    expect(third).toEqual({
      firstClear: true,
      nextStageId: null,
      chapterComplete: true,
      clearedCount: 3,
    });
    expect(slot.progress.stageId).toBe('ch1-03');
    expect(slot.progress.checkpointId).toBeNull();
    expect(slot.progress.clearedStages).toEqual(['ch1-01', 'ch1-02', 'ch1-03']);
  });
});
