import { describe, expect, it } from 'vitest';
import {
  CHAPTER1_LABEL,
  CHAPTER1_STAGES,
  getClearedStageCount,
  getNextStageId,
  getStageDef,
  isStageUnlocked,
} from '../src/gameplay/campaign/stages';

describe('chapter 1 campaign registry', () => {
  it('defines three ordered stages with campaign metadata', () => {
    expect(CHAPTER1_STAGES).toHaveLength(3);
    expect(CHAPTER1_STAGES.map((s) => s.id)).toEqual(['ch1-01', 'ch1-02', 'ch1-03']);
    expect(CHAPTER1_STAGES.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(CHAPTER1_STAGES.map((s) => s.kind)).toEqual(['combat', 'swing', 'boss']);
    expect(CHAPTER1_STAGES.map((s) => s.theme)).toEqual(['ruins', 'canopy', 'core']);
    for (const stage of CHAPTER1_STAGES) {
      expect(stage.chapterId).toBe('ch1');
      expect(stage.chapterLabel).toBe(CHAPTER1_LABEL);
      expect(stage.name.length).toBeGreaterThan(0);
      expect(stage.subtitle.length).toBeGreaterThan(0);
    }
    expect(new Set(CHAPTER1_STAGES.map((s) => s.name)).size).toBe(3);
  });

  it('creates the matching level data for each stage', () => {
    const levels = CHAPTER1_STAGES.map((s) => s.createLevel());
    expect(levels[0]!.grid.cols).toBe(168);
    expect(levels[0]!.grid.rows).toBe(30);
    expect(levels[0]!.checkpoints.length).toBe(6);
    expect(levels[0]!.hookPickup).toBeDefined();
    expect(levels[0]!.hookPickup?.x).toBe(840);
    expect(levels[0]!.enemies).toHaveLength(8);
    expect(levels[0]!.boss).toBeUndefined();

    expect(levels[1]!.hookPickup).toBeUndefined();
    expect(levels[1]!.grid.cols).toBe(88);
    expect(levels[1]!.grid.rows).toBe(32);
    expect(levels[1]!.checkpoints.length).toBe(4);
    expect(levels[1]!.enemies?.length ?? 0).toBeGreaterThanOrEqual(5);
    expect(levels[1]!.boss).toBeUndefined();

    expect(levels[2]!.grid.cols).toBe(64);
    expect(levels[2]!.grid.rows).toBe(24);
    expect(levels[2]!.boss).toBeDefined();
    expect(levels[2]!.boss?.maxHp).toBe(24);
    expect(levels[2]!.boss?.floorY).toBe(320);

    // Each call returns fresh level data.
    expect(CHAPTER1_STAGES[0]!.createLevel()).not.toBe(levels[0]);
  });

  it('looks up stages and computes the next stage', () => {
    expect(getStageDef('ch1-01')?.index).toBe(0);
    expect(getStageDef('ch1-03')?.kind).toBe('boss');
    expect(getStageDef('ch1-99')).toBeUndefined();
    expect(getStageDef(null)).toBeUndefined();
    expect(getStageDef(undefined)).toBeUndefined();

    expect(getNextStageId('ch1-01')).toBe('ch1-02');
    expect(getNextStageId('ch1-02')).toBe('ch1-03');
    expect(getNextStageId('ch1-03')).toBeNull();
  });

  it('unlocks stages progressively from clearedStages', () => {
    expect(isStageUnlocked('ch1-01', [])).toBe(true);
    expect(isStageUnlocked('ch1-02', [])).toBe(false);
    expect(isStageUnlocked('ch1-03', [])).toBe(false);

    expect(isStageUnlocked('ch1-01', ['ch1-01'])).toBe(true);
    expect(isStageUnlocked('ch1-02', ['ch1-01'])).toBe(true);
    expect(isStageUnlocked('ch1-03', ['ch1-01'])).toBe(false);
    // Clearing stage 2 without stage 1 in the list does not unlock stage 3.
    expect(isStageUnlocked('ch1-03', ['ch1-02'])).toBe(false);

    expect(isStageUnlocked('ch1-03', ['ch1-01', 'ch1-02'])).toBe(true);
    expect(isStageUnlocked('ch1-03', ['ch1-01', 'ch1-02', 'ch1-03'])).toBe(true);
  });

  it('counts only known chapter 1 stages as cleared', () => {
    expect(getClearedStageCount([])).toBe(0);
    expect(getClearedStageCount(['ch1-01'])).toBe(1);
    expect(getClearedStageCount(['ch1-01', 'ch2-01', 'ch1-03'])).toBe(2);
    expect(getClearedStageCount(['ch1-01', 'ch1-02', 'ch1-03'])).toBe(3);
    expect(getClearedStageCount(['bogus'])).toBe(0);
  });
});
