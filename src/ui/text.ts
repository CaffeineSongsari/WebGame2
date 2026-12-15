import type Phaser from 'phaser';
import { css, palette } from './palette';

export const FONT_FAMILY = 'Galmuri11';

/** Multiples of 11px keep the pixel font crisp on the 480x270 canvas. */
export type PixelFontSize = 11 | 22 | 33;

export function pixelTextStyle(
  size: PixelFontSize = 11,
  color: number = palette.paper,
  extra: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: `'${FONT_FAMILY}', 'Malgun Gothic', monospace`,
    fontSize: `${size}px`,
    color: css(color),
    resolution: 1,
    ...extra,
  };
}
