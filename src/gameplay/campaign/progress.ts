import type { SaveSlotData } from '../../core/save/types';
import type { LevelData } from '../level/types';
import {
  CHAPTER1_STAGES,
  getNextStageId,
  getStageDef,
  isStageUnlocked,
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
  /** Next stage in the chapter, or null after the final stage. */
  nextStageId: StageId | null;
  /** True when every chapter 1 stage is cleared. */
  chapterComplete: boolean;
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
  return CHAPTER1_STAGES[0]!.id;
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
  progress.chapterId = 'ch1';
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
  progress.chapterId = 'ch1';
  progress.stageId = stageId;
  progress.checkpointId = checkpointId;
}

/**
 * Record a stage clear: add to clearedStages, advance the saved current stage
 * to the next stage (or keep this one for the final stage) and clear the
 * checkpoint so the next entry starts fresh.
 */
export function recordStageClear(slotData: SaveSlotData, stageId: StageId): StageClearResult {
  const progress = slotData.progress;
  const firstClear = !progress.clearedStages.includes(stageId);
  if (firstClear) progress.clearedStages.push(stageId);
  const nextStageId = getNextStageId(stageId);
  progress.chapterId = 'ch1';
  progress.stageId = nextStageId ?? stageId;
  progress.checkpointId = null;
  const clearedCount = CHAPTER1_STAGES.filter((stage) =>
    progress.clearedStages.includes(stage.id),
  ).length;
  return {
    firstClear,
    nextStageId,
    chapterComplete: clearedCount === CHAPTER1_STAGES.length,
    clearedCount,
  };
}
