import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_SUBTITLE, GAME_TITLE, GAME_VERSION, GAME_WIDTH } from '../config';
import type { InputService } from '../core/input/InputService';
import { formatLocation, formatPlayTime } from '../core/save/format';
import type { SaveService } from '../core/save/SaveService';
import { getServices } from '../core/services';
import { createRuinsBackdrop } from '../ui/backdrop';
import { Menu, type MenuItemSpec } from '../ui/Menu';
import { palette } from '../ui/palette';
import { addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

const PRIMARY_SLOT = 1;

export class TitleScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private menu!: Menu;
  private canContinue = false;
  private continueLabel = '';
  private confirming = false;
  private confirmOverlay!: Phaser.GameObjects.Container;
  private confirmSummary!: Phaser.GameObjects.Text;

  constructor() {
    super('Title');
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.confirming = false;

    createRuinsBackdrop(this);

    drawPanel(this, 20, 22, 264, 204);
    this.add.text(34, 31, GAME_TITLE, pixelTextStyle(33, palette.paper, { fontStyle: 'bold' }));
    this.add.rectangle(35, 86, 3, 3, palette.amber).setOrigin(0, 0);
    this.add.text(43, 81, GAME_SUBTITLE, pixelTextStyle(11, palette.paperDim));
    this.add.rectangle(34, 99, 236, 1, palette.mossDark).setOrigin(0, 0);

    const slot = this.save.loadSlot(PRIMARY_SLOT);
    this.canContinue = slot !== null;
    this.continueLabel = slot
      ? `${formatLocation(slot.progress)} · ${formatPlayTime(slot.playTimeMs)}`
      : '';

    this.menu = new Menu(this, this.controls, { x: 34, y: 107, width: 236, rowHeight: 20 });
    this.menu.setItems(this.buildItems());
    if (this.canContinue) this.menu.focus('continue');
    this.add.text(35, 200, '↑↓ 선택 · Enter/A 확인 · Esc/B 뒤로', pixelTextStyle(11, palette.paperMuted));

    this.add.text(14, 250, 'M2 COMBAT PROTOTYPE · 전투·적 부착 테스트 무대', pixelTextStyle(11, palette.paperMuted));
    this.add
      .text(GAME_WIDTH - 12, 250, `v${GAME_VERSION}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    this.buildConfirmOverlay();
    addStorageNotice(this, this.save.isPersistent);
    this.cameras.main.fadeIn(220, 5, 9, 11);
  }

  update(): void {
    if (!this.sys.isActive()) return;

    if (this.confirming) {
      if (this.controls.wasPressed('back')) {
        this.closeConfirm();
      } else if (this.controls.wasPressed('confirm')) {
        this.closeConfirm();
        this.startFreshGame();
      }
      return;
    }

    this.menu.update();
  }

  private buildItems(): MenuItemSpec[] {
    return [
      {
        id: 'new',
        label: '새 게임',
        activate: () => this.requestNewGame(),
      },
      {
        id: 'continue',
        label: '이어하기',
        value: () => this.continueLabel,
        enabled: () => this.canContinue,
        activate: () => this.scene.start('Stage'),
      },
      {
        id: 'settings',
        label: '설정',
        activate: () => this.scene.start('Settings'),
      },
      {
        id: 'credits',
        label: '크레딧',
        activate: () => this.scene.start('Credits'),
      },
    ];
  }

  private buildConfirmOverlay(): void {
    const dim = this.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, palette.ink, 0.72)
      .setOrigin(0, 0);
    const panel = drawPanel(this, 122, 90, 236, 92);
    const title = this.add
      .text(240, 102, '기존 기록을 덮어쓸까요?', pixelTextStyle(11, palette.paper))
      .setOrigin(0.5, 0);
    this.confirmSummary = this.add
      .text(240, 121, '', pixelTextStyle(11, palette.paperDim))
      .setOrigin(0.5, 0);
    const hint = this.add
      .text(240, 148, 'Enter/A 덮어쓰기 · Esc/B 취소', pixelTextStyle(11, palette.amber))
      .setOrigin(0.5, 0);

    this.confirmOverlay = this.add
      .container(0, 0, [dim, panel, title, this.confirmSummary, hint])
      .setDepth(20)
      .setVisible(false);
  }

  private requestNewGame(): void {
    if (!this.canContinue) {
      this.startFreshGame();
      return;
    }
    this.confirming = true;
    this.confirmSummary.setText(`슬롯 1 · ${this.continueLabel}`);
    this.confirmOverlay.setVisible(true);
    this.menu.setInteractive(false);
  }

  private closeConfirm(): void {
    this.confirming = false;
    this.confirmOverlay.setVisible(false);
    this.menu.setInteractive(true);
  }

  private startFreshGame(): void {
    const data = this.save.createNewGame(PRIMARY_SLOT);
    this.save.persistSlot(data);
    this.scene.start('Stage');
  }
}
