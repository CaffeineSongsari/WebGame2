import type { SaveSlotData } from '../../core/save/types';
import type { LevelData } from '../level/types';
import {
  ALL_STAGES,
  getChapterDef,
  getNextChapterId,
  getNextStageId,
  getStageDef,
  isStageUnlocked,
  type ChapterId,
  type StageId,
} from './stages';

export interface StageEntry {
  stageId: StageId;
  checkpointIndex: number;
  checkpointId: string | null;
}

/**
 * Checkpoint ids saved before the CH.1-01 opening expansion pointed at the
 * combat room's first two checkpoints. Rename them to the shifted combat ids
 * so existing slots resume where they left off.
 */
const LEGACY_CHECKPOINT_ALIASES: Partial<Record<StageId, Readonly<Record<string, string>>>> = {
  'ch1-01': { cp1: 'cp-combat-1', cp2: 'cp-combat-2' },
};

export interface StageClearResult {
  /** True the first time this stage is added to clearedStages. */
  firstClear: boolean;
  /** Next stage in the same chapter, or null after the chapter's final stage. */
  nextStageId: StageId | null;
  /** True when every stage of this stage's chapter is cleared. */
  chapterComplete: boolean;
  /** Cleared stage count inside this stage's chapter (0..chapter stage count). */
  clearedCount: number;
}

/**
 * Pick which stage to load: an explicitly requested, unlocked stage wins;
 * otherwise resume the saved stage if it is unlocked; otherwise stage 1.
 */
export function resolveStageId(
  requested: string | null | undefined,
  slotData: Pick<SaveSlotData, 'progress'>,
): StageId {
  const cleared = slotData.progress.clearedStages;
  const requestedDef = getStageDef(requested);
  if (requestedDef && isStageUnlocked(requestedDef.id, cleared)) return requestedDef.id;
  const savedDef = getStageDef(slotData.progress.stageId);
  if (savedDef && isStageUnlocked(savedDef.id, cleared)) return savedDef.id;
  return ALL_STAGES[0]!.id;
}

/** Index of a stored checkpoint id inside a level, or 0 when absent/unknown. */
export function resolveCheckpointIndex(
  level: Pick<LevelData, 'checkpoints'>,
  checkpointId: string | null | undefined,
): number {
  if (!checkpointId) return 0;
  const index = level.checkpoints.findIndex((cp) => cp.id === checkpointId);
  return index >= 0 ? index : 0;
}

/**
 * Normalize slot progress for entering a stage and return the checkpoint to
 * start from. Re-entering the same stage resumes its saved checkpoint; entering
 * another stage clears the saved checkpoint.
 */
export function enterStage(
  slotData: SaveSlotData,
  stageId: StageId,
  level: Pick<LevelData, 'checkpoints'>,
): StageEntry {
  const progress = slotData.progress;
  const sameStage = progress.stageId === stageId;
  const savedCheckpointId = sameStage ? progress.checkpointId : null;
  let checkpointId: string | null = null;
  if (savedCheckpointId) {
    const resolvedId = level.checkpoints.some((cp) => cp.id === savedCheckpointId)
      ? savedCheckpointId
      : LEGACY_CHECKPOINT_ALIASES[stageId]?.[savedCheckpointId];
    if (resolvedId && level.checkpoints.some((cp) => cp.id === resolvedId)) {
      checkpointId = resolvedId;
    }
  }
  const checkpointIndex = resolveCheckpointIndex(level, checkpointId);
  progress.chapterId = getStageDef(stageId)?.chapterId ?? progress.chapterId;
  progress.stageId = stageId;
  progress.checkpointId = checkpointId;
  return { stageId, checkpointIndex, checkpointId };
}

/** Record checkpoint activation into the slot progress (mutates progress). */
export function recordCheckpoint(
  slotData: SaveSlotData,
  stageId: StageId,
  checkpointId: string,
): void {
  const progress = slotData.progress;
  progress.chapterId = getStageDef(stageId)?.chapterId ?? progress.chapterId;
  progress.stageId = stageId;
  progress.checkpointId = checkpointId;
}

/**
 * Record a stage clear: add to clearedStages, advance the saved current
 * location to the next stage in the chapter, or to the first stage of the
 * next chapter after clearing a chapter (keeping the final chapter's last
 * stage when nothing follows), and clear the saved checkpoint.
 */
export function recordStageClear(slotData: SaveSlotData, stageId: StageId): StageClearResult {
  const progress = slotData.progress;
  const firstClear = !progress.clearedStages.includes(stageId);
  if (firstClear) progress.clearedStages.push(stageId);

  const def = getStageDef(stageId);
  const chapterId: ChapterId =
    def?.chapterId ?? (progress.chapterId === 'ch2' ? 'ch2' : 'ch1');
  const chapter = getChapterDef(chapterId);
  const chapterStages = chapter?.stages ?? [];
  const clearedCount = chapterStages.filter((stage) =>
    progress.clearedStages.includes(stage.id),
  ).length;
  const chapterComplete = chapterStages.length > 0 && clearedCount === chapterStages.length;
  const nextStageId = getNextStageId(stageId);

  let targetChapterId: string = chapterId;
  let targetStageId: string = stageId;
  if (nextStageId) {
    targetStageId = nextStageId;
  } else if (chapterComplete) {
    const nextChapter = getChapterDef(getNextChapterId(chapterId));
    const firstStage = nextChapter?.stages[0];
    if (nextChapter && firstStage) {
      targetChapterId = nextChapter.id;
      targetStageId = firstStage.id;
    }
  }

  progress.chapterId = targetChapterId;
  progress.stageId = targetStageId;
  progress.checkpointId = null;
  return {
    firstClear,
    nextStageId,
    chapterComplete,
    clearedCount,
  };
}
