import { createBossLevel } from '../level/bossLevel';
import { createCh101Level } from '../level/ch101Level';
import { createCh201Level } from '../level/ch201Level';
import { createCh202Level } from '../level/ch202Level';
import { createCh203Level } from '../level/ch203Level';
import { createCh301Level } from '../level/ch301Level';
import { createCh302Level } from '../level/ch302Level';
import { createCh303Level } from '../level/ch303Level';
import { createSwingLevel } from '../level/swingLevel';
import type { LevelData } from '../level/types';

export type ChapterId = 'ch1' | 'ch2' | 'ch3';
export type StageId =
  | 'ch1-01'
  | 'ch1-02'
  | 'ch1-03'
  | 'ch2-01'
  | 'ch2-02'
  | 'ch2-03'
  | 'ch3-01'
  | 'ch3-02'
  | 'ch3-03';
export type StageKind = 'combat' | 'swing' | 'boss' | 'finale';
export type StageTheme = 'ruins' | 'canopy' | 'core' | 'surface' | 'steel' | 'tower' | 'manager';

export interface StageDef {
  id: StageId;
  /** Zero-based order inside its chapter. */
  index: number;
  chapterId: ChapterId;
  chapterLabel: string;
  /** Short campaign display name (used by stage select / save summaries). */
  name: string;
  subtitle: string;
  kind: StageKind;
  theme: StageTheme;
  createLevel(): LevelData;
}

export interface ChapterDef {
  id: ChapterId;
  /** Zero-based order across the campaign. */
  index: number;
  label: string;
  /** Overlay headline when the final stage of this chapter is cleared. */
  clearTitle: string;
  stages: readonly StageDef[];
}

export const CHAPTER1_LABEL = '챕터 1 — 이끼에 잠식된 폐허';
export const CHAPTER2_LABEL = '챕터 2 — 지상 공사장';
export const CHAPTER3_LABEL = '챕터 3 — 본사 타워';

/**
 * Chapter 1 stage order:
 *   1. expanded ruins corridor (hook-less opening + hook tutorial + legacy combat room)
 *   2. sewer swing course
 *   3. Moss Guardian boss arena
 */
export const CHAPTER1_STAGES: readonly StageDef[] = Object.freeze([
  {
    id: 'ch1-01',
    index: 0,
    chapterId: 'ch1',
    chapterLabel: CHAPTER1_LABEL,
    name: 'CH.1-01 이끼 깃든 회랑',
    subtitle: '지하 폐허 — 관리 로봇의 흔적',
    kind: 'combat',
    theme: 'ruins',
    createLevel: createCh101Level,
  },
  {
    id: 'ch1-02',
    index: 1,
    chapterId: 'ch1',
    chapterLabel: CHAPTER1_LABEL,
    name: 'CH.1-02 잠식된 수로',
    subtitle: '후크 스윙 · 릴 인 상승',
    kind: 'swing',
    theme: 'canopy',
    createLevel: createSwingLevel,
  },
  {
    id: 'ch1-03',
    index: 2,
    chapterId: 'ch1',
    chapterLabel: CHAPTER1_LABEL,
    name: 'CH.1-03 수호기계의 방',
    subtitle: '보스 — 이끼 수호기계',
    kind: 'boss',
    theme: 'core',
    createLevel: createBossLevel,
  },
]);

/**
 * Chapter 2 stage order (surface construction site):
 *   1. halted construction yard (surface swing / exploration)
 *   2. steel-frame ascent (vertical combat / drones / turrets)
 *   3. steel supervisor boss arena
 */
export const CHAPTER2_STAGES: readonly StageDef[] = Object.freeze([
  {
    id: 'ch2-01',
    index: 0,
    chapterId: 'ch2',
    chapterLabel: CHAPTER2_LABEL,
    name: 'CH.2-01 멈춘 공사장',
    subtitle: '지상 — 멈춰 버린 철골과 크레인',
    kind: 'swing',
    theme: 'surface',
    createLevel: createCh201Level,
  },
  {
    id: 'ch2-02',
    index: 1,
    chapterId: 'ch2',
    chapterLabel: CHAPTER2_LABEL,
    name: 'CH.2-02 철골 상승',
    subtitle: '경비 드론 · 포탑 · 수직 철골',
    kind: 'combat',
    theme: 'steel',
    createLevel: createCh202Level,
  },
  {
    id: 'ch2-03',
    index: 2,
    chapterId: 'ch2',
    chapterLabel: CHAPTER2_LABEL,
    name: 'CH.2-03 감독기계의 자리',
    subtitle: '보스 — 철골 감독기계',
    kind: 'boss',
    theme: 'steel',
    createLevel: createCh203Level,
  },
]);

/**
 * Chapter 3 stage order (company tower → manager-only zone finale):
 *   1. company tower entry (maintenance floors guarded by active robots)
 *   2. managed floors (vertical ascent toward the top floor)
 *   3. manager zone (authentication door, truth logs, ending)
 */
export const CHAPTER3_STAGES: readonly StageDef[] = Object.freeze([
  {
    id: 'ch3-01',
    index: 0,
    chapterId: 'ch3',
    chapterLabel: CHAPTER3_LABEL,
    name: 'CH.3-01 본사 타워',
    subtitle: '유지보수 구역 — 경비 로봇의 층',
    kind: 'combat',
    theme: 'tower',
    createLevel: createCh301Level,
  },
  {
    id: 'ch3-02',
    index: 1,
    chapterId: 'ch3',
    chapterLabel: CHAPTER3_LABEL,
    name: 'CH.3-02 관리되는 층',
    subtitle: '최상층으로 — 수직 상승',
    kind: 'swing',
    theme: 'tower',
    createLevel: createCh302Level,
  },
  {
    id: 'ch3-03',
    index: 2,
    chapterId: 'ch3',
    chapterLabel: CHAPTER3_LABEL,
    name: 'CH.3-03 관리자 구역',
    subtitle: '관리자 인증 — 그리고 결말',
    kind: 'finale',
    theme: 'manager',
    createLevel: createCh303Level,
  },
]);

/** Ordered chapters; progression/unlock order is the flattened stage order. */
export const CHAPTERS: readonly ChapterDef[] = Object.freeze([
  {
    id: 'ch1',
    index: 0,
    label: CHAPTER1_LABEL,
    clearTitle: '챕터 1 클리어!',
    stages: CHAPTER1_STAGES,
  },
  {
    id: 'ch2',
    index: 1,
    label: CHAPTER2_LABEL,
    clearTitle: '챕터 2 클리어!',
    stages: CHAPTER2_STAGES,
  },
  {
    id: 'ch3',
    index: 2,
    label: CHAPTER3_LABEL,
    clearTitle: '챕터 3 클리어!',
    stages: CHAPTER3_STAGES,
  },
]);

/** Every campaign stage in play order (chapter by chapter). */
export const ALL_STAGES: readonly StageDef[] = Object.freeze(
  CHAPTERS.flatMap((chapter) => chapter.stages),
);

/** 'ch1-02' -> 'CH.1-02' for compact HUD labels. */
export function formatStageCode(id: string): string {
  return id.replace(/^ch/i, 'CH.').toUpperCase();
}

export function getStageDef(id: string | null | undefined): StageDef | undefined {
  if (!id) return undefined;
  return ALL_STAGES.find((stage) => stage.id === id);
}

export function getChapterDef(id: string | null | undefined): ChapterDef | undefined {
  if (!id) return undefined;
  return CHAPTERS.find((chapter) => chapter.id === id);
}

export function getChapterIndex(id: string | null | undefined): number {
  return CHAPTERS.findIndex((chapter) => chapter.id === id);
}

/** Next chapter in campaign order, or null after the last available chapter. */
export function getNextChapterId(id: string): ChapterId | null {
  const index = getChapterIndex(id);
  if (index < 0) return null;
  return CHAPTERS[index + 1]?.id ?? null;
}

/**
 * Next stage inside the same chapter (used for the stage-clear overlay and
 * auto-advance). Returns null after a chapter's final stage.
 */
export function getNextStageId(id: StageId): StageId | null {
  const stage = getStageDef(id);
  if (!stage) return null;
  const chapter = getChapterDef(stage.chapterId);
  return chapter?.stages[stage.index + 1]?.id ?? null;
}

/**
 * Campaign unlock rule: the first stage is always open and each following
 * stage unlocks once every earlier stage in campaign order is cleared.
 * Chapter 2 therefore opens after clearing chapter 1 in full.
 */
export function isStageUnlocked(id: StageId, clearedStages: readonly string[]): boolean {
  const targetIndex = ALL_STAGES.findIndex((stage) => stage.id === id);
  if (targetIndex < 0) return false;
  for (let i = 0; i < targetIndex; i += 1) {
    if (!clearedStages.includes(ALL_STAGES[i]!.id)) return false;
  }
  return true;
}

/** Number of known stages from `stages` present in clearedStages. */
export function getClearedStageCount(
  clearedStages: readonly string[],
  stages: readonly StageDef[] = ALL_STAGES,
): number {
  let count = 0;
  for (const stage of stages) {
    if (clearedStages.includes(stage.id)) count += 1;
  }
  return count;
}

/** True when every stage of the chapter is present in clearedStages. */
export function isChapterCleared(chapterId: string | null | undefined, clearedStages: readonly string[]): boolean {
  const chapter = getChapterDef(chapterId);
  if (!chapter || chapter.stages.length === 0) return false;
  return chapter.stages.every((stage) => clearedStages.includes(stage.id));
}
