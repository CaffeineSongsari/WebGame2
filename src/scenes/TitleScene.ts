import Phaser from 'phaser';
import { GAME_SUBTITLE, GAME_TITLE, GAME_VERSION, GAME_WIDTH } from '../config';
import type { AudioService } from '../core/audio/AudioService';
import type { InputService } from '../core/input/InputService';
import { formatLocation, formatPlayTime } from '../core/save/format';
import type { SaveService } from '../core/save/SaveService';
import { MAX_SLOTS } from '../core/save/types';
import { getServices } from '../core/services';
import { createRuinsBackdrop } from '../ui/backdrop';
import { Menu, type MenuItemSpec } from '../ui/Menu';
import { palette } from '../ui/palette';
import { addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

export class TitleScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private audio!: AudioService;
  private menu!: Menu;
  private canContinue = false;
  private continueLabel = '';

  constructor() {
    super('Title');
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.audio = services.audio;

    createRuinsBackdrop(this);

    drawPanel(this, 20, 22, 264, 204);
    this.add.text(34, 31, GAME_TITLE, pixelTextStyle(33, palette.paper, { fontStyle: 'bold' }));
    this.add.rectangle(35, 86, 3, 3, palette.amber).setOrigin(0, 0);
    this.add.text(43, 81, GAME_SUBTITLE, pixelTextStyle(11, palette.paperDim));
    this.add.rectangle(34, 99, 236, 1, palette.mossDark).setOrigin(0, 0);

    // Find the first occupied slot for the Continue summary.
    let firstSlot: number | null = null;
    for (let slot = 1; slot <= MAX_SLOTS; slot += 1) {
      if (this.save.hasSlot(slot)) {
        firstSlot = slot;
        break;
      }
    }
    this.canContinue = firstSlot !== null;
    const slotData = firstSlot !== null ? this.save.loadSlot(firstSlot) : null;
    this.continueLabel = slotData
      ? `${firstSlot !== null && firstSlot > 1 ? `S${firstSlot} · ` : ''}${formatLocation(slotData.progress)} · ${formatPlayTime(slotData.playTimeMs)}`
      : '';

    this.menu = new Menu(this, this.controls, { x: 34, y: 107, width: 236, rowHeight: 20 });
    this.menu.setItems(this.buildItems());
    if (this.canContinue) this.menu.focus('continue');
    this.add.text(35, 200, '↑↓ 선택 · Enter/A 확인 · Esc/B 뒤로', pixelTextStyle(11, palette.paperMuted));

    this.add.text(14, 250, 'M3 VERTICAL SLICE · 챕터 1 이끼에 잠식된 폐허', pixelTextStyle(11, palette.paperMuted));
    this.add
      .text(GAME_WIDTH - 12, 250, `v${GAME_VERSION}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    addStorageNotice(this, this.save.isPersistent);
    this.cameras.main.fadeIn(220, 5, 9, 11);
  }

  update(): void {
    if (!this.sys.isActive()) return;
    this.menu.update();
  }

  private buildItems(): MenuItemSpec[] {
    return [
      {
        id: 'new',
        label: '새 게임',
        activate: () => {
          this.audio.play('uiConfirm');
          this.scene.start('SlotSelect', { mode: 'new' });
        },
      },
      {
        id: 'continue',
        label: '이어하기',
        value: () => this.continueLabel,
        enabled: () => this.canContinue,
        activate: () => {
          this.audio.play('uiConfirm');
          this.scene.start('SlotSelect', { mode: 'continue' });
        },
      },
      {
        id: 'settings',
        label: '설정',
        activate: () => {
          this.audio.play('uiConfirm');
          this.scene.start('Settings');
        },
      },
      {
        id: 'credits',
        label: '크레딧',
        activate: () => {
          this.audio.play('uiConfirm');
          this.scene.start('Credits');
        },
      },
    ];
  }
}
