import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import type { InputService } from '../core/input/InputService';
import { getServices } from '../core/services';
import { createRuinsBackdrop } from '../ui/backdrop';
import { Menu } from '../ui/Menu';
import { palette } from '../ui/palette';
import { addDimOverlay, addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

const CREDIT_LINES = [
  'WebGame2 (가제) · M0 개발 프리뷰',
  '기획·개발: CaffeineSongsari',
  '',
  'Phaser 3.90.0 - MIT License',
  'Vite - MIT License · TypeScript - Apache-2.0',
  'Galmuri11 폰트 - quiple, SIL Open Font License 1.1',
  '임시 그래픽 - 외부 에셋 없이 코드로 생성',
  '무료 에셋 도입 시 CREDITS.md에 출처를 기록합니다.',
];

export class CreditsScene extends Phaser.Scene {
  private controls!: InputService;
  private menu!: Menu;

  constructor() {
    super('Credits');
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;

    createRuinsBackdrop(this);
    addDimOverlay(this, 0.58);
    drawPanel(this, 38, 22, 404, 218);

    this.add.text(58, 32, '크레딧', pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }));
    this.add.rectangle(58, 64, 364, 1, palette.mossDark).setOrigin(0, 0);
    this.add.text(58, 73, CREDIT_LINES.join('\n'), pixelTextStyle(11, palette.paperDim));

    this.menu = new Menu(this, this.controls, { x: 58, y: 202, width: 120, rowHeight: 19 });
    this.menu.setItems([{ id: 'back', label: '뒤로', activate: () => this.scene.start('Title') }]);

    this.add
      .text(GAME_WIDTH - 12, 250, `v${services.version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    addStorageNotice(this, services.save.isPersistent);
    this.cameras.main.fadeIn(180, 5, 9, 11);
  }

  update(): void {
    if (!this.sys.isActive()) return;
    if (this.controls.wasPressed('back')) {
      this.scene.start('Title');
      return;
    }
    this.menu.update();
  }
}
