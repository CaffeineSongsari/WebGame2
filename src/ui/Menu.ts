import type Phaser from 'phaser';
import type { InputService } from '../core/input/InputService';
import { css, palette } from './palette';
import { pixelTextStyle } from './text';

export interface MenuItemSpec {
  id: string;
  label: string;
  /** Dynamic right-aligned text (e.g. current value of a setting). */
  value?: () => string;
  enabled?: () => boolean;
  /** Called on Enter/Space/gamepad A or left click. */
  activate?: () => void;
  /** Called with -1/+1 on Left/Right/gamepad D-pad. */
  adjust?: (direction: -1 | 1) => void;
}

export interface MenuOptions {
  x: number;
  y: number;
  width: number;
  rowHeight?: number;
}

interface Row {
  spec: MenuItemSpec;
  arrow: Phaser.GameObjects.Text;
  label: Phaser.GameObjects.Text;
  value: Phaser.GameObjects.Text | null;
}

/**
 * Keyboard/gamepad/mouse menu list. Scenes call menu.update() from their
 * update loop; selection skipping and dynamic labels are handled here.
 */
export class Menu {
  private readonly scene: Phaser.Scene;
  private readonly controls: InputService;
  private readonly options: Required<MenuOptions>;
  private readonly container: Phaser.GameObjects.Container;
  private readonly highlight: Phaser.GameObjects.Rectangle;
  private rows: Row[] = [];
  private index = 0;
  private interactive = true;

  constructor(scene: Phaser.Scene, controls: InputService, options: MenuOptions) {
    this.scene = scene;
    this.controls = controls;
    this.options = {
      x: options.x,
      y: options.y,
      width: options.width,
      rowHeight: options.rowHeight ?? 20,
    };
    // Menus are screen-space UI: never scroll with the stage camera.
    this.container = scene.add.container(this.options.x, this.options.y).setScrollFactor(0);
    this.highlight = scene.add
      .rectangle(this.options.width / 2, 0, this.options.width, this.options.rowHeight - 4, palette.mossDark, 0.55)
      .setOrigin(0.5, 0.5)
      .setVisible(false);
    this.container.add(this.highlight);
  }

  setItems(items: MenuItemSpec[]): void {
    for (const row of this.rows) {
      row.arrow.destroy();
      row.label.destroy();
      row.value?.destroy();
    }
    this.rows = [];

    items.forEach((spec, i) => {
      const rowY = i * this.options.rowHeight;
      const arrow = this.scene.add.text(0, rowY, '', pixelTextStyle(11, palette.cyan)).setOrigin(0, 0);
      const label = this.scene.add.text(14, rowY, spec.label, pixelTextStyle(11, palette.paper)).setOrigin(0, 0);
      this.container.add([arrow, label]);

      let value: Phaser.GameObjects.Text | null = null;
      if (spec.value) {
        value = this.scene.add
          .text(this.options.width - 6, rowY, spec.value(), pixelTextStyle(11, palette.paperDim))
          .setOrigin(1, 0);
        this.container.add(value);
      }

      label.setInteractive({ useHandCursor: true });
      label.on('pointerover', () => {
        if (!this.interactive || this.isDisabled(spec)) return;
        this.select(i);
      });
      label.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (!this.interactive || this.isDisabled(spec)) return;
        if (pointer.rightButtonDown()) return;
        this.select(i);
        spec.activate?.();
      });

      this.rows.push({ spec, arrow, label, value });
    });

    this.index = 0;
    this.ensureEnabled(1);
    this.refresh();
  }

  /** Show or hide the whole menu (container + rows). */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
  }

  /** Set the render depth of the menu container (e.g. above overlay panels). */
  setDepth(depth: number): void {
    this.container.setDepth(depth);
  }

  /** Move the selection to the first enabled row with the given id. */
  focus(id: string): void {
    const target = this.rows.findIndex((row) => row.spec.id === id);
    if (target >= 0 && !this.isDisabled(this.rows[target]?.spec)) {
      this.index = target;
      this.refresh();
    }
  }

  setInteractive(interactive: boolean): void {
    this.interactive = interactive;
    this.container.setAlpha(interactive ? 1 : 0.5);
    this.refresh();
  }

  update(): void {
    if (!this.scene.sys.isActive()) return;
    this.refresh();
    if (!this.interactive) return;

    const vertical =
      (this.controls.wasPressed('moveDown') ? 1 : 0) - (this.controls.wasPressed('moveUp') ? 1 : 0);
    if (vertical !== 0) {
      this.move(vertical);
      this.refresh();
    }

    const current = this.rows[this.index]?.spec;
    if (!current || this.isDisabled(current)) return;

    const horizontal =
      (this.controls.wasPressed('moveRight') ? 1 : 0) - (this.controls.wasPressed('moveLeft') ? 1 : 0);
    if (horizontal !== 0 && current.adjust) {
      current.adjust(horizontal as -1 | 1);
      this.refresh();
    }

    if (this.controls.wasPressed('confirm')) {
      current.activate?.();
    }
  }

  private isDisabled(spec: MenuItemSpec | undefined): boolean {
    if (!spec) return true;
    return spec.enabled ? !spec.enabled() : false;
  }

  private select(index: number): void {
    if (this.isDisabled(this.rows[index]?.spec)) return;
    this.index = index;
    this.refresh();
  }

  private move(delta: number): void {
    const count = this.rows.length;
    if (count === 0) return;
    let next = this.index;
    for (let step = 0; step < count; step += 1) {
      next = (next + delta + count) % count;
      if (!this.isDisabled(this.rows[next]?.spec)) {
        this.index = next;
        return;
      }
    }
  }

  private ensureEnabled(_direction: 1 | -1): void {
    if (this.rows.length === 0 || !this.isDisabled(this.rows[this.index]?.spec)) return;
    this.move(1);
  }

  private refresh(): void {
    this.ensureEnabled(1);
    this.rows.forEach((row, i) => {
      const disabled = this.isDisabled(row.spec);
      const selected = i === this.index && !disabled;
      row.arrow.setText(selected ? '›' : '');
      row.label.setColor(css(disabled ? palette.paperMuted : selected ? palette.amber : palette.paper));
      if (row.value) {
        row.value.setText(row.spec.value?.() ?? '');
        row.value.setColor(css(disabled ? palette.paperMuted : selected ? palette.cyan : palette.paperDim));
      }
    });

    const selectedRow = this.rows[this.index];
    if (selectedRow && !this.isDisabled(selectedRow.spec)) {
      this.highlight.setVisible(true);
      this.highlight.setY(this.index * this.options.rowHeight + 6);
      this.highlight.setFillStyle(palette.mossDark, this.interactive ? 0.55 : 0.3);
    } else {
      this.highlight.setVisible(false);
    }
  }
}
