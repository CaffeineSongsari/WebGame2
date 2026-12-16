import { createBossLevel } from '../level/bossLevel';
import { createCh101Level } from '../level/ch101Level';
import { createSwingLevel } from '../level/swingLevel';
import type { LevelData } from '../level/types';

export type StageId = 'ch1-01' | 'ch1-02' | 'ch1-03';
export type StageKind = 'combat' | 'swing' | 'boss';
export type StageTheme = 'ruins' | 'canopy' | 'core';

export interface StageDef {
  id: StageId;
  /** Zero-based order inside the chapter. */
  index: number;
  chapterId: 'ch1';
  chapterLabel: string;
  /** Short campaign display name (used by stage select / save summaries). */
  name: string;
  subtitle: string;
  kind: StageKind;
  theme: StageTheme;
  createLevel(): LevelData;
}

export const CHAPTER1_LABEL = '챕터 1 — 이끼에 잠식된 폐허';

/**
 * Chapter 1 stage order. Stage 1 is the expanded ruins corridor (hook-less
 * opening + hook tutorial + legacy combat room), stage 2 is the sewer swing
 * course, stage 3 is the Moss Guardian boss arena.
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

/** 'ch1-02' -> 'CH.1-02' for compact HUD labels. */
export function formatStageCode(id: string): string {
  return id.replace(/^ch/i, 'CH.').toUpperCase();
}

export function getStageDef(id: string | null | undefined): StageDef | undefined {
  if (!id) return undefined;
  return CHAPTER1_STAGES.find((stage) => stage.id === id);
}

export function getNextStageId(id: StageId): StageId | null {
  const stage = getStageDef(id);
  if (!stage) return null;
  return CHAPTER1_STAGES[stage.index + 1]?.id ?? null;
}

/** First stage is always open; later stages unlock once every earlier stage is cleared. */
export function isStageUnlocked(id: StageId, clearedStages: readonly string[]): boolean {
  const stage = getStageDef(id);
  if (!stage) return false;
  for (let i = 0; i < stage.index; i += 1) {
    if (!clearedStages.includes(CHAPTER1_STAGES[i]!.id)) return false;
  }
  return true;
}

/** Number of chapter 1 stages present in clearedStages (ignores unknown ids). */
export function getClearedStageCount(clearedStages: readonly string[]): number {
  let count = 0;
  for (const stage of CHAPTER1_STAGES) {
    if (clearedStages.includes(stage.id)) count += 1;
  }
  return count;
}
