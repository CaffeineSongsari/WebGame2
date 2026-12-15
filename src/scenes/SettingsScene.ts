import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import type { AudioService } from '../core/audio/AudioService';
import type { InputService } from '../core/input/InputService';
import type { SaveService } from '../core/save/SaveService';
import type { SettingsData } from '../core/save/types';
import { getServices } from '../core/services';
import { createRuinsBackdrop } from '../ui/backdrop';
import { Menu, type MenuItemSpec } from '../ui/Menu';
import { palette } from '../ui/palette';
import { addDimOverlay, addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

type VolumeKey = 'masterVolume' | 'musicVolume' | 'sfxVolume';

const VOLUME_ITEMS: Array<{ key: VolumeKey; label: string }> = [
  { key: 'masterVolume', label: '마스터 볼륨' },
  { key: 'musicVolume', label: '음악 볼륨' },
  { key: 'sfxVolume', label: '효과음 볼륨' },
];

function stepVolume(value: number, delta: number): number {
  return Math.round(Math.min(1, Math.max(0, value + delta)) * 10) / 10;
}

export class SettingsScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private audio!: AudioService;
  private menu!: Menu;
  private settings!: SettingsData;
  private saveWarning!: Phaser.GameObjects.Text;

  constructor() {
    super('Settings');
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.audio = services.audio;
    this.settings = this.save.loadSettings();

    createRuinsBackdrop(this);
    addDimOverlay(this, 0.58);
    drawPanel(this, 74, 24, 332, 212);

    this.add.text(92, 36, '설정', pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }));
    this.add.rectangle(92, 68, 296, 1, palette.mossDark).setOrigin(0, 0);

    this.menu = new Menu(this, this.controls, { x: 92, y: 78, width: 296, rowHeight: 19 });
    this.menu.setItems(this.buildItems());

    this.add.text(93, 196, '←→ 조절 · Enter/A 변경 · Esc/B 뒤로', pixelTextStyle(11, palette.paperMuted));
    this.saveWarning = this.add
      .text(240, 216, '', pixelTextStyle(11, palette.danger))
      .setOrigin(0.5, 0);

    this.add
      .text(GAME_WIDTH - 12, 250, `v${services.version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    addStorageNotice(this, this.save.isPersistent);
    this.cameras.main.fadeIn(180, 5, 9, 11);
  }

  update(): void {
    if (!this.sys.isActive()) return;

    if (this.controls.wasPressed('back')) {
      this.controls.consume('back');
      if (this.isFullscreen()) {
        // Esc is also the browser's native "exit fullscreen" key: leave
        // fullscreen first instead of returning to the title at the same time.
        void document.exitFullscreen().catch(() => undefined);
      } else {
        this.scene.start('Title');
        return;
      }
    }

    this.menu.update();
  }

  private buildItems(): MenuItemSpec[] {
    const volumeItems: MenuItemSpec[] = VOLUME_ITEMS.map(({ key, label }) => ({
      id: key,
      label,
      value: () => `${Math.round(this.settings[key] * 100)}%`,
      adjust: (direction) => {
        this.settings[key] = stepVolume(this.settings[key], direction * 0.1);
        this.persist();
      },
      activate: () => {
        this.settings[key] = stepVolume(this.settings[key], 0.1);
        this.persist();
      },
    }));

    return [
      ...volumeItems,
      {
        id: 'screenShake',
        label: '화면 흔들림',
        value: () => (this.settings.screenShake ? '켜짐' : '꺼짐'),
        adjust: () => this.toggleScreenShake(),
        activate: () => this.toggleScreenShake(),
      },
      {
        id: 'fullscreen',
        label: '전체 화면',
        value: () => (this.isFullscreen() ? '켜짐' : '꺼짐'),
        adjust: () => this.toggleFullscreen(),
        activate: () => this.toggleFullscreen(),
      },
      {
        id: 'back',
        label: '뒤로',
        activate: () => this.scene.start('Title'),
      },
    ];
  }

  private persist(): void {
    const ok = this.save.saveSettings(this.settings);
    this.audio.setVolumes(this.settings);
    this.audio.play('uiConfirm');
    this.saveWarning.setText(ok ? '' : '설정을 저장하지 못했습니다 (이번 세션에만 적용)');
  }

  private toggleScreenShake(): void {
    this.settings.screenShake = !this.settings.screenShake;
    this.persist();
  }

  private isFullscreen(): boolean {
    return typeof document !== 'undefined' && document.fullscreenElement !== null;
  }

  private toggleFullscreen(): void {
    if (typeof document === 'undefined') return;
    if (this.isFullscreen()) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }
}
