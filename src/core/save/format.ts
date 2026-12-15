import type { ProgressData } from './types';

/** 00:00 under an hour, H:MM:SS from one hour onward. */
export function formatPlayTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 'ch1' + 'ch1-01' -> 'CH.1-01' */
export function formatLocation(progress: Pick<ProgressData, 'chapterId' | 'stageId'>): string {
  const chapter = progress.chapterId.replace(/^ch/i, '');
  const stagePart = progress.stageId.split('-').pop() ?? progress.stageId;
  return `CH.${chapter}-${stagePart}`;
}
