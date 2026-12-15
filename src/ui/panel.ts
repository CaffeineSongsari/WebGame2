import type Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { palette } from './palette';
import { pixelTextStyle } from './text';

/** Pixel-art dialog panel: drop shadow, translucent ink fill, moss border, amber brackets. */
export function drawPanel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();

  g.fillStyle(palette.ink, 0.35);
  g.fillRect(x + 4, y + 4, width, height);

  g.fillStyle(palette.ink, 0.74);
  g.fillRect(x, y, width, height);
  g.fillStyle(palette.night, 0.5);
  g.fillRect(x + 1, y + 1, width - 2, height - 2);

  g.fillStyle(palette.mossDark, 1);
  g.fillRect(x, y, width, 1);
  g.fillRect(x, y + height - 1, width, 1);
  g.fillRect(x, y, 1, height);
  g.fillRect(x + width - 1, y, 1, height);

  g.fillStyle(palette.amber, 0.9);
  g.fillRect(x, y, 7, 1);
  g.fillRect(x, y, 1, 7);
  g.fillRect(x + width - 7, y + height - 1, 7, 1);
  g.fillRect(x + width - 1, y + height - 7, 1, 7);

  return g;
}

export function addDimOverlay(scene: Phaser.Scene, alpha = 0.5): Phaser.GameObjects.Rectangle {
  return scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, palette.ink, alpha).setOrigin(0, 0);
}

/** Shown when localStorage is blocked so players know progress lasts only this session. */
export function addStorageNotice(scene: Phaser.Scene, persistent: boolean): void {
  if (persistent) return;
  const g = scene.add.graphics().setDepth(30);
  g.fillStyle(palette.ink, 0.92);
  g.fillRect(0, 0, GAME_WIDTH, 18);
  g.fillStyle(palette.amberDim, 1);
  g.fillRect(0, 17, GAME_WIDTH, 1);
  scene
    .add.text(
      GAME_WIDTH / 2,
      4,
      '저장소를 사용할 수 없어 이번 세션에만 기록됩니다',
      pixelTextStyle(11, palette.amber),
    )
    .setOrigin(0.5, 0)
    .setDepth(31);
}
