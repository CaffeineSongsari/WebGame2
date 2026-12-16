import { describe, expect, it } from 'vitest';
import {
  ENDING_CLEAR_CONFIRM_DELAY_MS,
  ENDING_CLEAR_LABEL,
  ENDING_CONFIRM_DEBOUNCE_MS,
  ENDING_LINE_INTERVAL_MS,
  ENDING_LINES,
  ENDING_LINE_STYLES,
  ENDING_PROMPT,
  ENDING_PROMPT_ADVANCE,
  ENDING_TITLE,
  type EndingLineStyle,
} from '../src/gameplay/campaign/ending';

const HANGUL = /[\uAC00-\uD7A3]/;

/** Conservative pixel-width estimate for Galmuri11 at a given font size. */
function estimateWidthPx(text: string, fontSize: number, letterSpacing = 0): number {
  let width = 0;
  for (const ch of text) {
    if (ch === ' ') width += fontSize * 0.38;
    else if (HANGUL.test(ch)) width += fontSize;
    else if (ch === '—') width += fontSize;
    else width += fontSize * 0.56;
  }
  return Math.ceil(width + Math.max(0, [...text].length - 1) * letterSpacing);
}

describe('ending content: system readout and line order', () => {
  it('opens with the exact management-system line and a matching understated title', () => {
    expect(ENDING_TITLE).toBe('관리 범위 외');
    expect(ENDING_LINES.length).toBeGreaterThanOrEqual(3);
    expect(ENDING_LINES.length).toBeLessThanOrEqual(5);

    const first = ENDING_LINES[0];
    expect(first).toBeDefined();
    expect(first?.id).toBe('outside');
    expect(first?.style).toBe('system');
    expect(first?.text).toBe('관리 범위 외 — 미확인 생명 반응');

    // The system reads out once; every later line is a human/hope beat.
    expect(ENDING_LINES.filter((line) => line.style === 'system')).toHaveLength(1);
    expect(ENDING_LINES.slice(1).every((line) => line.style === 'hope')).toBe(true);
  });

  it('keeps a stable, human-readable line order', () => {
    expect(ENDING_LINES.map((line) => line.id)).toEqual(['outside', 'life', 'light', 'walk']);
    expect(ENDING_LINES.map((line) => line.text.split(' ')[0])).toEqual([
      '관리',
      '관리',
      '멀리서',
      '또',
    ]);
    // The ending stays open: system boundary -> growth -> distant survivors -> walking on.
    const joined = ENDING_LINES.map((line) => line.text).join('\n');
    expect(joined.indexOf('생명')).toBeLessThan(joined.indexOf('불빛'));
    expect(joined.indexOf('불빛')).toBeLessThan(joined.indexOf('걷는다'));
  });
});

describe('ending content: line metadata and readability', () => {
  it('gives every line a unique id, a valid style and concise single-line text', () => {
    const ids = ENDING_LINES.map((line) => line.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z][a-z0-9-]*$/.test(id))).toBe(true);

    const styles: readonly EndingLineStyle[] = ENDING_LINE_STYLES;
    for (const line of ENDING_LINES) {
      expect(styles).toContain(line.style);
      expect(typeof line.text).toBe('string');
      expect(line.text.length).toBeGreaterThan(0);
      expect(line.text).toBe(line.text.trim());
      expect(line.text).not.toMatch(/[\r\n\t]/);
      // Short enough to read at a glance as a single 11px row on a 480px canvas.
      expect([...line.text].length).toBeLessThanOrEqual(40);
      expect(line.text).not.toMatch(/\s{2,}/);
    }
  });

  it('carries the three hope beats: growth outside control, distant survivors, walking on', () => {
    const textOf = (id: string): string => ENDING_LINES.find((line) => line.id === id)?.text ?? '';
    const life = textOf('life');
    const light = textOf('light');
    const walk = textOf('walk');

    // Life keeps growing outside the management system's reach.
    expect(life).toContain('관리');
    expect(life).toContain('생명');
    expect(life).toMatch(/자란다|자라|피어/);
    expect(life).toMatch(/닿지 않는|밖에서|너머/);

    // Distant warm lights mean someone is still alive out there.
    expect(light).toContain('불빛');
    expect(light).toContain('살아');
    expect(light).toMatch(/멀리|저 멀리/);

    // The hero carries on the initial goal: find another person, walk toward the light.
    expect(walk).toContain('사람');
    expect(walk).toContain('빛');
    expect(walk).toContain('걷는다');
  });

  it('stays free of proper nouns, Roman names and explicit lore dumps', () => {
    const corpus = [ENDING_TITLE, ...ENDING_LINES.map((line) => line.text)].join('\n');
    // No Latin letters or digits in the ending copy itself (labels/prompts carry key hints).
    expect(corpus).not.toMatch(/[A-Za-z0-9]/);

    const forbidden = [
      'sanabi',
      'webgame',
      'caffeine',
      'company',
      'corp',
      'inc',
      'ltd',
      'nexus',
      'arden',
      'aurel',
      'halcyon',
      'omni',
      '회사',
      '사장',
      '창립',
      '개발자',
      '관리자',
      '인공지능',
      '에이아이',
    ];
    const lower = corpus.toLowerCase();
    for (const word of forbidden) {
      expect(lower).not.toContain(word);
    }
    // No exclamation-heavy or over-explained lines: each line stays understated.
    for (const line of ENDING_LINES) {
      expect(line.text).not.toMatch(/!{2,}|\?{2,}|\.{3,}/);
      expect(line.text.length).toBeLessThanOrEqual(32);
    }
  });
});

describe('ending content: completion labels, prompts and timing', () => {
  it('exports the exact completion label and footer prompts', () => {
    expect(ENDING_CLEAR_LABEL).toBe('캠페인 클리어');
    expect(ENDING_PROMPT).toBe('Enter/A 스테이지 선택 · Esc/B 타이틀');
    expect(ENDING_PROMPT_ADVANCE).toBe('Enter/A 계속');

    expect(ENDING_PROMPT_ADVANCE).toContain('Enter/A');
    expect(ENDING_PROMPT).toContain('Enter/A');
    expect(ENDING_PROMPT).toContain('스테이지 선택');
    expect(ENDING_PROMPT).toContain('Esc/B');
    expect(ENDING_PROMPT).toContain('타이틀');
    // The mid-sequence prompt is intentionally smaller/shorter than the finished one.
    expect(ENDING_PROMPT_ADVANCE.length).toBeLessThan(ENDING_PROMPT.length);
  });

  it('fits every line and the title inside the 480px-wide pixel canvas', () => {
    const innerWidth = 480 - 32 - 14; // line text starts at x=32 with a 14px right margin
    for (const line of ENDING_LINES) {
      const width = estimateWidthPx(line.text, 11);
      expect(width).toBeLessThanOrEqual(innerWidth);
      expect(width).toBeLessThanOrEqual(400);
    }
    // The 22px heading sits inside a top-left tab with room to spare.
    expect(estimateWidthPx(ENDING_TITLE, 22)).toBeLessThanOrEqual(220);

    // Footer row: clear label + finished prompt + version text share one row.
    const footerWidth =
      estimateWidthPx(ENDING_CLEAR_LABEL, 11) +
      estimateWidthPx(ENDING_PROMPT, 11) +
      estimateWidthPx('v0.6.0-m6', 11) +
      30;
    expect(footerWidth).toBeLessThanOrEqual(480 - 20);
  });

  it('keeps timing values sane: auto cadence readable and confirm debounced', () => {
    expect(ENDING_LINE_INTERVAL_MS).toBeGreaterThanOrEqual(2600);
    expect(ENDING_LINE_INTERVAL_MS).toBeLessThanOrEqual(4000);
    // Debounce must outlast the ~280ms line fade-in so a mashed confirm cannot skip reads.
    expect(ENDING_CONFIRM_DEBOUNCE_MS).toBeGreaterThanOrEqual(300);
    expect(ENDING_CONFIRM_DEBOUNCE_MS).toBeLessThan(ENDING_LINE_INTERVAL_MS);
    // The finished banner must be allowed to render before confirm can leave.
    expect(ENDING_CLEAR_CONFIRM_DELAY_MS).toBeGreaterThanOrEqual(ENDING_CONFIRM_DEBOUNCE_MS);
    expect(ENDING_CLEAR_CONFIRM_DELAY_MS).toBeLessThanOrEqual(1500);

    // Freeze guards: content is immutable shared data.
    expect(Object.isFrozen(ENDING_LINES)).toBe(true);
    expect(Object.isFrozen(ENDING_LINE_STYLES)).toBe(true);
  });
});
