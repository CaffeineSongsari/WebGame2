import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import type { InputService } from '../core/input/InputService';
import { formatLocation, formatPlayTime } from '../core/save/format';
import type { SaveService } from '../core/save/SaveService';
import type { SaveSlotData } from '../core/save/types';
import { getServices } from '../core/services';
import { createRuinsBackdrop } from '../ui/backdrop';
import { palette } from '../ui/palette';
import { addDimOverlay, addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

const PRIMARY_SLOT = 1;
const AUTOSAVE_INTERVAL_MS = 3000;

/**
 * M0 placeholder for the playable stage. It exists to verify scene flow,
 * autosave and persistence end-to-end on GitHub Pages; M1 replaces it with
 * the swing physics prototype.
 */
export class StageScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private saveData!: SaveSlotData;
  private pendingMs = 0;
  private saveTimer = 0;
  private timeText!: Phaser.GameObjects.Text;
  private saveStatusText!: Phaser.GameObjects.Text;

  constructor() {
    super('Stage');
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.saveData = this.save.loadSlot(PRIMARY_SLOT) ?? this.save.createNewGame(PRIMARY_SLOT);
    this.pendingMs = 0;
    this.saveTimer = 0;

    createRuinsBackdrop(this);
    addDimOverlay(this, 0.56);
    drawPanel(this, 56, 34, 368, 194);

    this.add
      .text(240, 46, '무대 준비 중', pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }))
      .setOrigin(0.5, 0);
    this.add.rectangle(76, 80, 328, 1, palette.mossDark).setOrigin(0, 0);

    const lines = [
      'M0 프리뷰: 배포·입력·저장을 확인하는 임시 화면입니다.',
      'M1에서 이곳에 후크 스윙 프로토타입이 들어갑니다.',
      '',
      `현재 위치  ${formatLocation(this.saveData.progress)} (임시) · 슬롯 1`,
    ];
    this.add
      .text(240, 90, lines.join('\n'), pixelTextStyle(11, palette.paperDim, { align: 'center', lineSpacing: 3 }))
      .setOrigin(0.5, 0);

    this.timeText = this.add.text(240, 162, '', pixelTextStyle(11, palette.cyan)).setOrigin(0.5, 0);
    this.add
      .text(240, 184, 'Esc / B : 타이틀로 돌아가기 (자동 저장)', pixelTextStyle(11, palette.paperMuted))
      .setOrigin(0.5, 0);
    this.saveStatusText = this.add
      .text(240, 206, '', pixelTextStyle(11, palette.amber))
      .setOrigin(0.5, 0);

    this.add.text(14, 250, 'M0 PREVIEW', pixelTextStyle(11, palette.paperMuted));
    this.add
      .text(GAME_WIDTH - 12, 250, `v${services.version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    this.refreshTimeText();
    addStorageNotice(this, this.save.isPersistent);
    this.cameras.main.fadeIn(180, 5, 9, 11);
  }

  update(_time: number, delta: number): void {
    if (!this.sys.isActive()) return;

    if (this.controls.wasPressed('back')) {
      this.persist();
      this.scene.start('Title');
      return;
    }

    this.pendingMs += Math.max(0, delta);
    this.saveTimer += delta;
    if (this.saveTimer >= AUTOSAVE_INTERVAL_MS) {
      this.saveTimer = 0;
      this.persist();
    }
    this.refreshTimeText();
  }

  private persist(): void {
    if (this.pendingMs >= 1) {
      const whole = Math.round(this.pendingMs);
      this.saveData.playTimeMs += whole;
      this.pendingMs -= whole;
    }
    const ok = this.save.persistSlot(this.saveData);
    this.saveStatusText.setText(ok ? '' : '저장에 실패했습니다. 저장 공간을 확인해 주세요.');
    this.refreshTimeText();
  }

  private refreshTimeText(): void {
    const total = this.saveData.playTimeMs + Math.max(0, this.pendingMs);
    this.timeText.setText(`플레이 시간  ${formatPlayTime(total)}  ·  3초마다 자동 저장`);
  }
}
