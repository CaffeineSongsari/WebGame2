import type Phaser from 'phaser';
import { palette } from './palette';

export interface CardFrameOptions {
  /** Amber focus border, lighter fill and a faint moss wash. */
  selected?: boolean;
  /** Muted styling for empty/disabled/locked cards. */
  dimmed?: boolean;
}

/**
 * Pixel-art selectable card frame: drop shadow, dark fill, 1px border and
 * amber corner brackets (matching drawPanel). Drawn into a shared Graphics so
 * scenes can cheaply redraw every card whenever focus or save data changes.
 */
export function drawCardFrame(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  options: CardFrameOptions = {},
): void {
  const selected = options.selected ?? false;
  const dimmed = options.dimmed ?? false;

  // Drop shadow.
  g.fillStyle(palette.ink, dimmed ? 0.25 : 0.35);
  g.fillRect(x + 3, y + 3, width, height);

  // Body.
  g.fillStyle(palette.ink, dimmed ? 0.55 : 0.76);
  g.fillRect(x, y, width, height);
  g.fillStyle(palette.night, dimmed ? 0.3 : 0.5);
  g.fillRect(x + 1, y + 1, width - 2, height - 2);

  if (selected) {
    g.fillStyle(palette.mossDark, 0.45);
    g.fillRect(x + 2, y + 2, width - 4, height - 4);
  }

  // 1px border: amber when focused, mossy otherwise.
  g.fillStyle(selected ? palette.amber : palette.mossDark, dimmed && !selected ? 0.55 : 1);
  g.fillRect(x, y, width, 1);
  g.fillRect(x, y + height - 1, width, 1);
  g.fillRect(x, y, 1, height);
  g.fillRect(x + width - 1, y, 1, height);

  // Amber corner brackets.
  g.fillStyle(palette.amber, selected ? 1 : dimmed ? 0.3 : 0.7);
  g.fillRect(x, y, 7, 1);
  g.fillRect(x, y, 1, 7);
  g.fillRect(x + width - 7, y + height - 1, 7, 1);
  g.fillRect(x + width - 1, y + height - 7, 1, 7);

  if (selected) {
    // Thicker inner corners so the focused frame reads clearly at 480x270.
    g.fillRect(x + 1, y + 1, 5, 1);
    g.fillRect(x + 1, y + 1, 1, 5);
    g.fillRect(x + width - 6, y + height - 2, 5, 1);
    g.fillRect(x + width - 2, y + height - 6, 1, 5);
  }
}
