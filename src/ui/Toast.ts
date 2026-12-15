import type Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { palette } from './palette';
import { pixelTextStyle } from './text';

const FADE_DURATION_MS = 260;
const MAX_TEXT_WIDTH = 436;

/**
 * Small transient pixel message pill near the bottom of the 480x270 canvas.
 * Showing a new message replaces the old one and restarts the timer; the pill
 * fades out and hides itself. Call destroy() from the scene's SHUTDOWN handler.
 */
export class Toast {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly background: Phaser.GameObjects.Rectangle;
  private readonly label: Phaser.GameObjects.Text;
  private readonly anchorY: number;
  private timer: Phaser.Time.TimerEvent | null = null;
  private tween: Phaser.Tweens.Tween | null = null;

  constructor(scene: Phaser.Scene, y: number) {
    this.scene = scene;
    this.anchorY = y;
    this.label = scene.add
      .text(
        0,
        0,
        '',
        pixelTextStyle(11, palette.paper, {
          align: 'center',
          wordWrap: { width: MAX_TEXT_WIDTH, useAdvancedWrap: true },
        }),
      )
      .setOrigin(0.5, 0.5);
    this.background = scene.add
      .rectangle(0, 0, 16, 16, palette.ink, 0.94)
      .setOrigin(0.5, 0.5)
      .setStrokeStyle(1, palette.moss, 0.9);
    this.container = scene.add
      .container(GAME_WIDTH / 2, y, [this.background, this.label])
      .setDepth(40)
      .setVisible(false);
  }

  show(message: string, durationMs = 1500): void {
    this.clearTimers();
    this.label.setText(message);
    const width = Math.min(GAME_WIDTH - 12, Math.ceil(this.label.width) + 20);
    const height = Math.ceil(this.label.height) + 6;
    this.background.setSize(width, height);
    const clampedY = Math.min(this.anchorY, GAME_HEIGHT - 2 - height / 2);
    this.container.setPosition(GAME_WIDTH / 2, clampedY);
    this.container.setAlpha(1).setVisible(true);

    this.timer = this.scene.time.delayedCall(durationMs, () => {
      this.timer = null;
      this.tween = this.scene.tweens.add({
        targets: this.container,
        alpha: 0,
        duration: FADE_DURATION_MS,
        ease: 'Sine.easeIn',
        onComplete: () => {
          this.tween = null;
          this.container.setVisible(false);
        },
      });
    });
  }

  destroy(): void {
    this.clearTimers();
    this.container.destroy(true);
  }

  private clearTimers(): void {
    if (this.timer) {
      this.timer.remove(false);
      this.timer = null;
    }
    if (this.tween) {
      this.tween.remove();
      this.tween = null;
    }
  }
}
