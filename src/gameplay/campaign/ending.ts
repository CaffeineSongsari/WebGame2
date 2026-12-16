/**
 * Finale ending content (pure data, no Phaser imports).
 *
 * The campaign ends outside the management system's reach: it reports an
 * unknown life reaction, while the view shows vines, trees and crops growing
 * past the machines and distant survivor lights still burning at dawn.
 * Everything stays unnamed (no company, AI or protagonist proper nouns).
 */

/** How a line is presented in the ending: terminal readout, hope beat, or narration. */
export type EndingLineStyle = 'system' | 'hope' | 'narration';

export interface EndingLine {
  /** Stable unique identifier used by tests and the ending scene. */
  id: string;
  style: EndingLineStyle;
  text: string;
}

/** Understated ending heading: the system's own boundary becomes the title. */
export const ENDING_TITLE = '관리 범위 외';

/**
 * Ending lines in fixed reveal order.
 * - `outside`: the management system's last readout (exact system line).
 * - `life`: growth continues where the system cannot reach.
 * - `light`: distant warm lights prove survivors are still alive.
 * - `walk`: carrying on the initial goal, the hero walks toward that light.
 */
export const ENDING_LINES: readonly EndingLine[] = Object.freeze([
  { id: 'outside', style: 'system', text: '관리 범위 외 — 미확인 생명 반응' },
  { id: 'life', style: 'hope', text: '관리 시스템이 닿지 않는 곳에서도, 생명은 계속 자란다.' },
  { id: 'light', style: 'hope', text: '멀리서 불빛이 보인다. 누군가가 아직 살아 있다.' },
  { id: 'walk', style: 'hope', text: '또 다른 사람을 찾아, 주인공은 그 빛을 향해 걷는다.' },
]);

/** Completion label shown once every ending line has been revealed. */
export const ENDING_CLEAR_LABEL = '캠페인 클리어';

/** Footer prompt after completion: confirm opens stage select, back returns to title. */
export const ENDING_PROMPT = 'Enter/A 스테이지 선택 · Esc/B 타이틀';

/** Footer prompt while lines are revealing: confirm advances immediately. */
export const ENDING_PROMPT_ADVANCE = 'Enter/A 계속';

/** Auto-advance cadence between lines, in milliseconds. */
export const ENDING_LINE_INTERVAL_MS = 3400;

/** Minimum gap between accepted confirms so mashing cannot skip a line before it renders. */
export const ENDING_CONFIRM_DEBOUNCE_MS = 420;

/** Short hold after the completion banner appears before confirm may leave for stage select. */
export const ENDING_CLEAR_CONFIRM_DELAY_MS = 700;

/** Valid line styles, handy for validation in tests and tooling. */
export const ENDING_LINE_STYLES: readonly EndingLineStyle[] = Object.freeze([
  'system',
  'hope',
  'narration',
]);
