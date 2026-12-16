import { describe, expect, it } from 'vitest';
import {
  ALL_STAGES,
  CHAPTER1_LABEL,
  CHAPTER1_STAGES,
  CHAPTER2_LABEL,
  CHAPTER2_STAGES,
  CHAPTER3_LABEL,
  CHAPTER3_STAGES,
  CHAPTERS,
  getChapterDef,
  getChapterIndex,
  getClearedStageCount,
  getNextChapterId,
  getNextStageId,
  getStageDef,
  isChapterCleared,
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

  it('counts only known campaign stages as cleared', () => {
    expect(getClearedStageCount([])).toBe(0);
    expect(getClearedStageCount(['ch1-01'])).toBe(1);
    expect(getClearedStageCount(['ch1-01', 'ch2-01', 'ch1-03'])).toBe(3);
    expect(getClearedStageCount(['ch1-01', 'ch1-02', 'ch1-03'])).toBe(3);
    expect(getClearedStageCount(['bogus'])).toBe(0);
    // Optional stage list scopes the count to a chapter.
    expect(getClearedStageCount(['ch1-01', 'ch2-01', 'ch1-03'], CHAPTER1_STAGES)).toBe(2);
    expect(getClearedStageCount(['ch1-01', 'ch2-01', 'ch1-03'], CHAPTER2_STAGES)).toBe(1);
  });
});

describe('chapter 2 campaign registry', () => {
  it('defines the surface construction chapter after chapter 1', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(['ch1', 'ch2', 'ch3']);
    expect(CHAPTERS.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(CHAPTER2_LABEL).toBe('챕터 2 — 지상 공사장');
    expect(CHAPTERS[1]!.label).toBe(CHAPTER2_LABEL);
    expect(CHAPTERS[1]!.clearTitle).toBe('챕터 2 클리어!');
    expect(CHAPTER1_STAGES).toHaveLength(3);
    expect(CHAPTER2_STAGES).toHaveLength(3);
    expect(ALL_STAGES.map((s) => s.id)).toEqual([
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
    expect(CHAPTER2_STAGES.map((s) => s.id)).toEqual(['ch2-01', 'ch2-02', 'ch2-03']);
    expect(CHAPTER2_STAGES.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(CHAPTER2_STAGES.map((s) => s.chapterId)).toEqual(['ch2', 'ch2', 'ch2']);
    expect(CHAPTER2_STAGES.map((s) => s.kind)).toEqual(['swing', 'combat', 'boss']);
    expect(CHAPTER2_STAGES.map((s) => s.theme)).toEqual(['surface', 'steel', 'steel']);
    for (const stage of CHAPTER2_STAGES) {
      expect(stage.chapterLabel).toBe(CHAPTER2_LABEL);
      expect(stage.name.startsWith('CH.2-')).toBe(true);
      expect(stage.subtitle.length).toBeGreaterThan(0);
    }
    expect(new Set(ALL_STAGES.map((s) => s.name)).size).toBe(9);
  });

  it('creates fresh chapter 2 level data with the expected metadata', () => {
    const levels = CHAPTER2_STAGES.map((s) => s.createLevel());
    const again = CHAPTER2_STAGES.map((s) => s.createLevel());
    for (let i = 0; i < levels.length; i += 1) {
      const level = levels[i]!;
      expect(level.id).toBe(CHAPTER2_STAGES[i]!.id);
      expect(level.name).toBe(CHAPTER2_STAGES[i]!.name);
      expect(level.hookPickup).toBeUndefined();
      expect(level).not.toBe(again[i]);
      expect(level.grid).not.toBe(again[i]!.grid);
      expect(level.widthPx).toBe(level.grid.cols * 16);
      expect(level.heightPx).toBe(level.grid.rows * 16);
    }
    expect(levels[0]!.boss).toBeUndefined();
    expect(levels[1]!.boss).toBeUndefined();
    expect(levels[2]!.boss).toBeDefined();
    expect(levels[2]!.boss?.kind).toBe('steelSupervisor');
    expect(levels[2]!.boss?.maxHp).toBe(30);
  });

  it('resolves chapter helpers and chapter-scoped next stages', () => {
    expect(getChapterDef('ch1')?.index).toBe(0);
    expect(getChapterDef('ch2')?.id).toBe('ch2');
    expect(getChapterDef('ch9')).toBeUndefined();
    expect(getChapterIndex('ch2')).toBe(1);
    expect(getChapterIndex('ch9')).toBe(-1);
    expect(getNextChapterId('ch1')).toBe('ch2');
    expect(getNextChapterId('ch2')).toBe('ch3');
    expect(getNextChapterId('ch3')).toBeNull();

    expect(getNextStageId('ch2-01')).toBe('ch2-02');
    expect(getNextStageId('ch2-02')).toBe('ch2-03');
    expect(getNextStageId('ch2-03')).toBeNull();
    expect(getStageDef('ch2-02')?.chapterId).toBe('ch2');
    expect(getStageDef('ch2-99')).toBeUndefined();

    expect(isChapterCleared('ch1', ['ch1-01', 'ch1-02'])).toBe(false);
    expect(isChapterCleared('ch1', ['ch1-01', 'ch1-02', 'ch1-03'])).toBe(true);
    expect(isChapterCleared('ch2', ['ch1-01', 'ch1-02', 'ch1-03'])).toBe(false);
    expect(isChapterCleared('ch2', ['ch2-01', 'ch2-02', 'ch2-03'])).toBe(true);
    expect(isChapterCleared('ch9', ['ch1-01'])).toBe(false);
  });

  it('unlocks chapter 2 only after every chapter 1 stage is cleared', () => {
    const ch1All = ['ch1-01', 'ch1-02', 'ch1-03'];
    expect(isStageUnlocked('ch2-01', [])).toBe(false);
    expect(isStageUnlocked('ch2-01', ['ch1-01', 'ch1-02'])).toBe(false);
    expect(isStageUnlocked('ch2-01', ch1All)).toBe(true);
    expect(isStageUnlocked('ch2-02', ch1All)).toBe(false);
    expect(isStageUnlocked('ch2-02', [...ch1All, 'ch2-01'])).toBe(true);
    expect(isStageUnlocked('ch2-03', [...ch1All, 'ch2-01'])).toBe(false);
    expect(isStageUnlocked('ch2-03', [...ch1All, 'ch2-01', 'ch2-02'])).toBe(true);
    // Out-of-order clears do not bypass earlier requirements.
    expect(isStageUnlocked('ch2-02', ['ch2-01'])).toBe(false);
    expect(isStageUnlocked('bogus' as never, ch1All)).toBe(false);
  });
});

describe('chapter 3 campaign registry (tower finale)', () => {
  const ch1All = ['ch1-01', 'ch1-02', 'ch1-03'];
  const ch2All = ['ch2-01', 'ch2-02', 'ch2-03'];
  const ch12All = [...ch1All, ...ch2All];

  it('defines the company tower and manager-zone finale chapter after chapter 2', () => {
    expect(CHAPTER3_LABEL).toBe('챕터 3 — 본사 타워');
    expect(CHAPTERS[2]!.id).toBe('ch3');
    expect(CHAPTERS[2]!.label).toBe(CHAPTER3_LABEL);
    expect(CHAPTERS[2]!.clearTitle).toBe('챕터 3 클리어!');
    expect(CHAPTER3_STAGES).toHaveLength(3);
    expect(CHAPTER3_STAGES.map((s) => s.id)).toEqual(['ch3-01', 'ch3-02', 'ch3-03']);
    expect(CHAPTER3_STAGES.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(CHAPTER3_STAGES.map((s) => s.chapterId)).toEqual(['ch3', 'ch3', 'ch3']);
    expect(CHAPTER3_STAGES.map((s) => s.kind)).toEqual(['combat', 'swing', 'finale']);
    expect(CHAPTER3_STAGES.map((s) => s.theme)).toEqual(['tower', 'tower', 'manager']);
    for (const stage of CHAPTER3_STAGES) {
      expect(stage.chapterLabel).toBe(CHAPTER3_LABEL);
      expect(stage.name.startsWith('CH.3-')).toBe(true);
      expect(stage.subtitle.length).toBeGreaterThan(0);
    }
  });

  it('creates fresh chapter 3 level data with the expected campaign metadata', () => {
    const levels = CHAPTER3_STAGES.map((s) => s.createLevel());
    const again = CHAPTER3_STAGES.map((s) => s.createLevel());
    for (let i = 0; i < levels.length; i += 1) {
      const level = levels[i]!;
      expect(level.id).toBe(CHAPTER3_STAGES[i]!.id);
      expect(level.name).toBe(CHAPTER3_STAGES[i]!.name);
      expect(level.hookPickup).toBeUndefined();
      expect(level.boss).toBeUndefined();
      expect(level).not.toBe(again[i]);
      expect(level.grid).not.toBe(again[i]!.grid);
      expect(level.widthPx).toBe(level.grid.cols * 16);
      expect(level.heightPx).toBe(level.grid.rows * 16);
    }
    // The finale stage carries the manager-only door and no enemies.
    expect(levels[0]!.managerDoor).toBeUndefined();
    expect(levels[1]!.managerDoor).toBeUndefined();
    expect(levels[2]!.managerDoor).toBeDefined();
    expect(levels[2]!.enemies ?? []).toEqual([]);
    expect(levels[2]!.lore?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it('unlocks chapter 3 only after the whole chapter 1+2 campaign is cleared', () => {
    expect(getChapterIndex('ch3')).toBe(2);
    expect(getChapterDef('ch3')?.clearTitle).toBe('챕터 3 클리어!');
    expect(getNextStageId('ch3-01')).toBe('ch3-02');
    expect(getNextStageId('ch3-02')).toBe('ch3-03');
    expect(getNextStageId('ch3-03')).toBeNull();
    expect(getStageDef('ch3-03')?.kind).toBe('finale');

    expect(isStageUnlocked('ch3-01', [])).toBe(false);
    expect(isStageUnlocked('ch3-01', [...ch1All, 'ch2-01', 'ch2-02'])).toBe(false);
    expect(isStageUnlocked('ch3-01', ch12All)).toBe(true);
    expect(isStageUnlocked('ch3-02', ch12All)).toBe(false);
    expect(isStageUnlocked('ch3-02', [...ch12All, 'ch3-01'])).toBe(true);
    expect(isStageUnlocked('ch3-03', [...ch12All, 'ch3-01', 'ch3-02'])).toBe(true);
    expect(isStageUnlocked('ch3-03', [...ch12All, 'ch3-02'])).toBe(false);

    expect(isChapterCleared('ch3', ch12All)).toBe(false);
    expect(isChapterCleared('ch3', [...ch12All, 'ch3-01', 'ch3-02'])).toBe(false);
    expect(isChapterCleared('ch3', [...ch12All, 'ch3-01', 'ch3-02', 'ch3-03'])).toBe(true);
    expect(getClearedStageCount([...ch12All, 'ch3-01'])).toBe(7);
    expect(getClearedStageCount([...ch12All, 'ch3-01'], CHAPTER3_STAGES)).toBe(1);
  });
});
