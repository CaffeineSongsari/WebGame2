import { describe, expect, it } from 'vitest';
import { SaveService } from '../src/core/save/SaveService';
import { createCh101Level } from '../src/gameplay/level/ch101Level';
import { createCh203Level } from '../src/gameplay/level/ch203Level';
import { createCh303Level } from '../src/gameplay/level/ch303Level';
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

  it('maps legacy ch1-01 combat checkpoint ids onto the expanded stage checkpoints', () => {
    const expanded = createCh101Level();
    const slot = newSlot();
    slot.progress.clearedStages.push('ch1-01');
    slot.progress.stageId = 'ch1-01';

    // Old "cp1" (old first combat checkpoint) is now "cp-combat-1" (index 4).
    slot.progress.checkpointId = 'cp1';
    const fromCp1 = enterStage(slot, 'ch1-01', expanded);
    expect(fromCp1).toEqual({ stageId: 'ch1-01', checkpointIndex: 4, checkpointId: 'cp-combat-1' });
    expect(slot.progress.checkpointId).toBe('cp-combat-1');
    expect(expanded.checkpoints[fromCp1.checkpointIndex]!.hookCollected).toBe(true);

    // Old "cp2" -> "cp-combat-2" (index 5).
    slot.progress.checkpointId = 'cp2';
    const fromCp2 = enterStage(slot, 'ch1-01', expanded);
    expect(fromCp2).toEqual({ stageId: 'ch1-01', checkpointIndex: 5, checkpointId: 'cp-combat-2' });
    expect(slot.progress.checkpointId).toBe('cp-combat-2');

    // New ids pass through unchanged and truly unknown ids still reset to start.
    slot.progress.checkpointId = 'cp-hook';
    expect(enterStage(slot, 'ch1-01', expanded)).toEqual({
      stageId: 'ch1-01',
      checkpointIndex: 1,
      checkpointId: 'cp-hook',
    });
    slot.progress.checkpointId = 'bogus';
    expect(enterStage(slot, 'ch1-01', expanded)).toEqual({
      stageId: 'ch1-01',
      checkpointIndex: 0,
      checkpointId: null,
    });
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
    // Clearing the final chapter-1 stage points saved progress at chapter 2.
    expect(slot.progress.chapterId).toBe('ch2');
    expect(slot.progress.stageId).toBe('ch2-01');
    expect(slot.progress.checkpointId).toBeNull();
    expect(slot.progress.clearedStages).toEqual(['ch1-01', 'ch1-02', 'ch1-03']);

    const fourth = recordStageClear(slot, 'ch2-01');
    expect(fourth).toEqual({
      firstClear: true,
      nextStageId: 'ch2-02',
      chapterComplete: false,
      clearedCount: 1,
    });
    expect(slot.progress.chapterId).toBe('ch2');
    expect(slot.progress.stageId).toBe('ch2-02');

    const fifth = recordStageClear(slot, 'ch2-02');
    expect(fifth).toEqual({
      firstClear: true,
      nextStageId: 'ch2-03',
      chapterComplete: false,
      clearedCount: 2,
    });
    expect(slot.progress.stageId).toBe('ch2-03');

    const sixth = recordStageClear(slot, 'ch2-03');
    expect(sixth).toEqual({
      firstClear: true,
      nextStageId: null,
      chapterComplete: true,
      clearedCount: 3,
    });
    // Clearing the final chapter-2 stage points saved progress at chapter 3.
    expect(slot.progress.chapterId).toBe('ch3');
    expect(slot.progress.stageId).toBe('ch3-01');
    expect(slot.progress.checkpointId).toBeNull();
    expect(slot.progress.clearedStages).toEqual([
      'ch1-01',
      'ch1-02',
      'ch1-03',
      'ch2-01',
      'ch2-02',
      'ch2-03',
    ]);

    const seventh = recordStageClear(slot, 'ch3-01');
    expect(seventh).toEqual({
      firstClear: true,
      nextStageId: 'ch3-02',
      chapterComplete: false,
      clearedCount: 1,
    });
    expect(slot.progress.chapterId).toBe('ch3');
    expect(slot.progress.stageId).toBe('ch3-02');

    const eighth = recordStageClear(slot, 'ch3-02');
    expect(eighth).toEqual({
      firstClear: true,
      nextStageId: 'ch3-03',
      chapterComplete: false,
      clearedCount: 2,
    });
    expect(slot.progress.stageId).toBe('ch3-03');

    const ninth = recordStageClear(slot, 'ch3-03');
    expect(ninth).toEqual({
      firstClear: true,
      nextStageId: null,
      chapterComplete: true,
      clearedCount: 3,
    });
    // Final available chapter: the saved pointer stays on the finale stage.
    expect(slot.progress.chapterId).toBe('ch3');
    expect(slot.progress.stageId).toBe('ch3-03');
    expect(slot.progress.checkpointId).toBeNull();
    expect(slot.progress.clearedStages).toEqual([
      'ch1-01',
      'ch1-02',
      'ch1-03',
      'ch2-01',
      'ch2-02',
      'ch2-03',
      'ch3-01',
      'ch3-02',
      'ch3-03',
    ]);
  });

  it('resumes chapter 2 stages/checkpoints and rejects locked chapter 2 requests early', () => {
    const slot = newSlot();
    const ch2 = createCh203Level();
    // Chapter 2 is locked before chapter 1 is cleared.
    expect(resolveStageId('ch2-01', slot)).toBe('ch1-01');

    slot.progress.clearedStages = ['ch1-01', 'ch1-02', 'ch1-03', 'ch2-01', 'ch2-02'];
    slot.progress.chapterId = 'ch2';
    slot.progress.stageId = 'ch2-03';
    slot.progress.checkpointId = 'cp-boss';

    const entry = enterStage(slot, 'ch2-03', ch2);
    expect(entry).toEqual({
      stageId: 'ch2-03',
      checkpointIndex: 1,
      checkpointId: 'cp-boss',
    });
    expect(slot.progress.chapterId).toBe('ch2');
    expect(slot.progress.stageId).toBe('ch2-03');
    expect(slot.progress.checkpointId).toBe('cp-boss');

    recordCheckpoint(slot, 'ch2-01', 'cp1');
    expect(slot.progress.chapterId).toBe('ch2');
    expect(slot.progress.stageId).toBe('ch2-01');
    expect(slot.progress.checkpointId).toBe('cp1');

    expect(resolveStageId('ch2-02', slot)).toBe('ch2-02');
    expect(resolveStageId('ch2-03', slot)).toBe('ch2-03');
    // Invalid saved stages still fall back to the requested/unlocked or first stage.
    expect(resolveStageId(undefined, { progress: { ...slot.progress } })).toBe('ch2-01');
  });

  it('keeps chapter 3 locked until chapter 2 is fully cleared and enters its finale stage', () => {
    const slot = newSlot();
    slot.progress.clearedStages = ['ch1-01', 'ch1-02', 'ch1-03', 'ch2-01', 'ch2-02'];
    expect(resolveStageId('ch3-01', slot)).toBe('ch1-01');

    slot.progress.clearedStages.push('ch2-03', 'ch3-01', 'ch3-02');
    slot.progress.chapterId = 'ch3';
    slot.progress.stageId = 'ch3-03';
    const finale = createCh303Level();
    const entry = enterStage(slot, 'ch3-03', finale);
    expect(entry.stageId).toBe('ch3-03');
    expect(entry.checkpointId).toBeNull();
    expect(slot.progress.chapterId).toBe('ch3');
    expect(resolveStageId('ch3-02', slot)).toBe('ch3-02');
    expect(resolveStageId(undefined, slot)).toBe('ch3-03');
  });
});
