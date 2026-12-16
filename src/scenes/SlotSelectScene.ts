import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import type { AudioService } from '../core/audio/AudioService';
import type { InputService } from '../core/input/InputService';
import { formatPlayTime } from '../core/save/format';
import type { SaveService } from '../core/save/SaveService';
import { MAX_SLOTS, type SaveSlotData } from '../core/save/types';
import { getServices } from '../core/services';
import { ALL_STAGES, getClearedStageCount, getStageDef } from '../gameplay/campaign/stages';
import { createRuinsBackdrop } from '../ui/backdrop';
import { drawCardFrame } from '../ui/card';
import { css, palette } from '../ui/palette';
import { addDimOverlay, addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';
import { Toast } from '../ui/Toast';

type SelectMode = 'new' | 'continue';
type ConfirmKind = 'overwrite' | 'delete';

const CARD_X = 32;
const CARD_Y = 48;
const CARD_W = 416;
const CARD_H = 46;
const CARD_STEP = 52;
const CARD_TEXT_X = CARD_X + 21;
const CARD_RIGHT_X = CARD_X + CARD_W - 12;
const CARD_LINE_1_Y = 4;
const CARD_LINE_2_Y = 17;
const CARD_LINE_3_Y = 30;
const CONTEXT_Y = 200;
const SHORTCUT_Y = 214;
const FOOTER_Y = 250;
const TOAST_Y = 239;
const SLOT_SUBTITLE = '챕터 1~3 · 폐허에서 관리자 구역까지';

interface SlotCardView {
  arrow: Phaser.GameObjects.Text;
  slotLabel: Phaser.GameObjects.Text;
  title: Phaser.GameObjects.Text;
  summary: Phaser.GameObjects.Text;
  date: Phaser.GameObjects.Text;
  note: Phaser.GameObjects.Text;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local `YYYY-MM-DD HH:mm`; '-' when the stored timestamp cannot be parsed. */
function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Local `YYYYMMDD-HHmm` stamp used in export filenames. */
function formatFileStamp(date: Date): string {
  if (Number.isNaN(date.getTime())) return '00000000-0000';
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}`;
}

function stageLabelOf(data: SaveSlotData): string {
  return getStageDef(data.progress.stageId)?.name ?? data.progress.stageId;
}

/**
 * 3-slot save manager (new game / continue / export / import / delete).
 *
 * init data: `{ mode?: 'new' | 'continue' }` (default 'new').
 * Confirm → starts `StageSelect` with `{ slotId }`; Back → starts `Title`.
 */
export class SlotSelectScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private audio!: AudioService;
  private version = '';

  private mode: SelectMode = 'new';
  private selected = 0;
  private exiting = false;

  private toast: Toast | null = null;
  private cardLayer: Phaser.GameObjects.Graphics | null = null;
  private cards: SlotCardView[] = [];
  private contextText: Phaser.GameObjects.Text | null = null;

  private confirmKind: ConfirmKind | null = null;
  private confirmSlot: number | null = null;
  private confirmOverlay: Phaser.GameObjects.Container | null = null;
  private confirmTitle: Phaser.GameObjects.Text | null = null;
  private confirmSummary: Phaser.GameObjects.Text | null = null;
  private confirmHint: Phaser.GameObjects.Text | null = null;

  private importInput: HTMLInputElement | null = null;

  constructor() {
    super('SlotSelect');
  }

  init(data?: { mode?: SelectMode }): void {
    this.mode = data?.mode === 'continue' ? 'continue' : 'new';
    this.selected = 0;
    this.exiting = false;
    this.confirmKind = null;
    this.confirmSlot = null;
    this.toast = null;
    this.cardLayer = null;
    this.cards = [];
    this.contextText = null;
    this.confirmOverlay = null;
    this.confirmTitle = null;
    this.confirmSummary = null;
    this.confirmHint = null;
    this.importInput = null;
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.audio = services.audio;
    this.version = services.version;

    this.exiting = false;
    this.confirmKind = null;
    this.confirmSlot = null;
    this.importInput = null;
    this.cards = [];

    // Continue mode starts on the first occupied slot so one confirm resumes it.
    if (this.mode === 'continue') {
      for (let slot = 1; slot <= MAX_SLOTS; slot += 1) {
        if (this.save.hasSlot(slot)) {
          this.selected = slot - 1;
          break;
        }
      }
    }

    createRuinsBackdrop(this);
    addDimOverlay(this, 0.56);

    const heading = this.mode === 'new' ? '새 게임 — 슬롯 선택' : '이어하기 — 슬롯 선택';
    this.add.text(CARD_X, 14, heading, pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }));
    this.add
      .text(CARD_X + CARD_W, 22, SLOT_SUBTITLE, pixelTextStyle(11, palette.paperDim))
      .setOrigin(1, 0);

    this.cardLayer = this.add.graphics().setDepth(0);
    this.buildCards();

    this.contextText = this.add.text(CARD_X, CONTEXT_Y, '', pixelTextStyle(11, palette.paperDim));
    this.add.text(
      CARD_X,
      SHORTCUT_Y,
      'E 내보내기 · I 가져오기 · Delete 삭제',
      pixelTextStyle(11, palette.paperDim),
    );
    this.add.text(
      14,
      FOOTER_Y,
      '↑↓ 선택 · Enter/A 확인 · Esc/B 뒤로',
      pixelTextStyle(11, palette.paperMuted),
    );
    this.add
      .text(GAME_WIDTH - 12, FOOTER_Y, `v${this.version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    this.buildConfirmOverlay();
    this.toast = new Toast(this, TOAST_Y);
    this.refreshCards();

    this.input.keyboard?.on('keydown-E', this.onExportKey);
    this.input.keyboard?.on('keydown-I', this.onImportKey);
    this.input.keyboard?.on('keydown-DELETE', this.onDeleteKey);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown);

    addStorageNotice(this, this.save.isPersistent);
    this.cameras.main.fadeIn(180, 5, 9, 11);
  }

  update(): void {
    if (!this.sys.isActive() || this.exiting) return;

    if (this.confirmKind) {
      // Only confirm/back are handled while the confirm overlay is open.
      if (this.controls.wasPressed('back')) {
        this.audio.play('uiBack');
        this.closeConfirm();
      } else if (this.controls.wasPressed('confirm')) {
        const kind = this.confirmKind;
        const slot = this.confirmSlot ?? this.selected + 1;
        this.closeConfirm();
        if (kind === 'overwrite') this.startNewGame(slot);
        else this.deleteSlot(slot);
      }
      return;
    }

    if (this.controls.wasPressed('back')) {
      this.audio.play('uiBack');
      this.returnToTitle();
      return;
    }

    const delta =
      (this.controls.wasPressed('moveDown') ? 1 : 0) - (this.controls.wasPressed('moveUp') ? 1 : 0);
    if (delta !== 0) {
      this.selectSlot((this.selected + delta + MAX_SLOTS) % MAX_SLOTS, true);
    }

    if (this.controls.wasPressed('confirm')) {
      this.confirmSelected();
    }
  }

  private buildCards(): void {
    for (let i = 0; i < MAX_SLOTS; i += 1) {
      const top = CARD_Y + i * CARD_STEP;
      const arrow = this.add.text(
        CARD_X + 9,
        top + CARD_LINE_1_Y,
        '',
        pixelTextStyle(11, palette.amber),
      );
      const slotLabel = this.add.text(
        CARD_TEXT_X,
        top + CARD_LINE_1_Y,
        `슬롯 ${i + 1}`,
        pixelTextStyle(11, palette.paper),
      );
      const title = this.add
        .text(CARD_RIGHT_X, top + CARD_LINE_1_Y, '', pixelTextStyle(11, palette.paperDim))
        .setOrigin(1, 0);
      const summary = this.add.text(
        CARD_TEXT_X,
        top + CARD_LINE_2_Y,
        '',
        pixelTextStyle(11, palette.paperDim),
      );
      const date = this.add
        .text(CARD_RIGHT_X, top + CARD_LINE_2_Y, '', pixelTextStyle(11, palette.paperMuted))
        .setOrigin(1, 0);
      const note = this.add.text(
        CARD_TEXT_X,
        top + CARD_LINE_3_Y,
        '',
        pixelTextStyle(11, palette.mossLight),
      );

      const index = i;
      const zone = this.add
        .zone(CARD_X, top, CARD_W, CARD_H)
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true });
      zone.on('pointerover', () => {
        if (this.exiting || this.confirmKind) return;
        this.selectSlot(index, true);
      });
      zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (pointer.rightButtonDown()) return;
        if (this.exiting || this.confirmKind) return;
        this.selectSlot(index, false);
        this.confirmSelected();
      });

      this.cards.push({ arrow, slotLabel, title, summary, date, note });
    }
  }

  private buildConfirmOverlay(): void {
    const dim = this.add
      .rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, palette.ink, 0.72)
      .setOrigin(0, 0)
      .setInteractive();
    dim.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) return;
      if (!this.confirmKind) return;
      this.audio.play('uiBack');
      this.closeConfirm();
    });

    const panel = drawPanel(this, 84, 80, 312, 106);
    const title = this.add
      .text(240, 92, '', pixelTextStyle(11, palette.paper, { fontStyle: 'bold' }))
      .setOrigin(0.5, 0);
    const summary = this.add
      .text(
        240,
        114,
        '',
        pixelTextStyle(11, palette.paperDim, { align: 'center', lineSpacing: 3 }),
      )
      .setOrigin(0.5, 0);
    const hint = this.add.text(240, 160, '', pixelTextStyle(11, palette.amber)).setOrigin(0.5, 0);

    this.confirmTitle = title;
    this.confirmSummary = summary;
    this.confirmHint = hint;
    this.confirmOverlay = this.add
      .container(0, 0, [dim, panel, title, summary, hint])
      .setDepth(20)
      .setVisible(false);
  }

  private refreshCards(): void {
    const layer = this.cardLayer;
    if (!layer) return;
    layer.clear();

    const continueMode = this.mode === 'continue';
    let context = '';

    this.cards.forEach((card, i) => {
      const slot = i + 1;
      const top = CARD_Y + i * CARD_STEP;
      const data = this.save.loadSlot(slot);
      const selected = i === this.selected;
      const dimmed = continueMode && data === null;

      drawCardFrame(layer, CARD_X, top, CARD_W, CARD_H, { selected, dimmed });

      const textAlpha = dimmed ? 0.7 : 1;
      card.arrow.setText(selected ? '›' : '').setAlpha(1);
      card.slotLabel.setText(`슬롯 ${slot}`).setAlpha(textAlpha);
      card.title.setAlpha(textAlpha);
      card.summary.setAlpha(textAlpha);
      card.date.setAlpha(textAlpha);
      card.note.setAlpha(textAlpha);

      if (data) {
        const cleared = getClearedStageCount(data.progress.clearedStages, ALL_STAGES);
        card.title.setText(stageLabelOf(data));
        card.summary.setText(
          `클리어 ${cleared}/${ALL_STAGES.length} · 플레이 ${formatPlayTime(data.playTimeMs)}`,
        );
        card.date.setText(formatUpdatedAt(data.updatedAt));
        card.note.setText(data.progress.checkpointId !== null ? '* 체크포인트 저장됨' : '');

        card.slotLabel.setColor(css(selected ? palette.amber : palette.paper));
        card.title.setColor(css(selected ? palette.cyan : palette.paperDim));
        card.summary.setColor(css(selected ? palette.paper : palette.paperDim));
        card.date.setColor(css(selected ? palette.paperDim : palette.paperMuted));
        card.note.setColor(css(selected ? palette.cyan : palette.mossLight));

        if (selected) {
          context = continueMode
            ? 'Enter/A — 이 슬롯의 기록을 이어서 진행합니다'
            : 'Enter/A — 이 슬롯을 덮어쓰고 새 게임을 시작합니다';
        }
      } else {
        card.title.setText('— 빈 슬롯 —');
        card.summary.setText(continueMode ? '저장된 기록 없음' : '새 게임 시작 가능');
        card.date.setText('');
        card.note.setText('');

        card.slotLabel.setColor(css(selected ? palette.amber : palette.paperDim));
        card.title.setColor(css(palette.paperMuted));
        card.summary.setColor(css(palette.paperMuted));
        card.date.setColor(css(palette.paperMuted));
        card.note.setColor(css(palette.paperMuted));

        if (selected) {
          context = continueMode
            ? '빈 슬롯입니다 — 새 게임으로 시작하거나 I로 가져오세요'
            : 'Enter/A — 이 슬롯에서 새 게임을 시작합니다';
        }
      }
    });

    this.contextText?.setText(context);
  }

  private selectSlot(index: number, withSound: boolean): void {
    if (this.exiting) return;
    const next = ((index % MAX_SLOTS) + MAX_SLOTS) % MAX_SLOTS;
    if (next === this.selected) return;
    this.selected = next;
    if (withSound) this.audio.play('uiMove');
    this.refreshCards();
  }

  private confirmSelected(): void {
    if (this.exiting || this.confirmKind) return;
    const slot = this.selected + 1;
    const data = this.save.loadSlot(slot);

    if (this.mode === 'new') {
      if (data) {
        this.audio.play('uiConfirm');
        this.openConfirm('overwrite', slot);
      } else {
        this.startNewGame(slot);
      }
      return;
    }

    if (!data) {
      this.audio.play('uiBack');
      this.toast?.show('빈 슬롯입니다');
      return;
    }

    this.audio.play('uiConfirm');
    this.exiting = true;
    this.scene.start('StageSelect', { slotId: slot });
  }

  private openConfirm(kind: ConfirmKind, slot: number): void {
    const data = this.save.loadSlot(slot);
    const overlay = this.confirmOverlay;
    if (!data || !overlay) return;

    this.confirmKind = kind;
    this.confirmSlot = slot;
    const cleared = getClearedStageCount(data.progress.clearedStages, ALL_STAGES);
    const label = stageLabelOf(data);

    if (kind === 'overwrite') {
      this.confirmTitle?.setText(`슬롯 ${slot}을(를) 덮어쓸까요?`);
      this.confirmSummary?.setText(
        `${label}\n클리어 ${cleared}/${ALL_STAGES.length} · 플레이 ${formatPlayTime(data.playTimeMs)}`,
      );
      this.confirmHint?.setText('Enter/A 덮어쓰기 · Esc/B 취소');
    } else {
      this.confirmTitle?.setText(`슬롯 ${slot}을(를) 삭제할까요?`);
      this.confirmSummary?.setText(
        `이 작업은 되돌릴 수 없습니다.\n${label} · 클리어 ${cleared}/${ALL_STAGES.length}`,
      );
      this.confirmHint?.setText('Enter/A 삭제 · Esc/B 취소');
    }
    overlay.setVisible(true);
  }

  private closeConfirm(): void {
    this.confirmKind = null;
    this.confirmSlot = null;
    this.confirmOverlay?.setVisible(false);
  }

  private startNewGame(slot: number): void {
    if (this.exiting) return;
    const data = this.save.createNewGame(slot);
    this.save.persistSlot(data);
    this.audio.play('uiConfirm');
    this.exiting = true;
    this.scene.start('StageSelect', { slotId: slot });
  }

  private deleteSlot(slot: number): void {
    if (this.exiting) return;
    const ok = this.save.deleteSlot(slot);
    this.audio.play('uiConfirm');
    this.refreshCards();
    this.toast?.show(ok ? `슬롯 ${slot} 삭제됨` : `슬롯 ${slot}을(를) 삭제하지 못했습니다`);
  }

  private returnToTitle(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.scene.start('Title');
  }

  // --- keyboard shortcuts (Phaser keyboard events, not bound in InputService) ---

  private readonly onExportKey = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    this.handleExport();
  };

  private readonly onImportKey = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    this.handleImport();
  };

  private readonly onDeleteKey = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    this.handleDelete();
  };

  private canUseShortcut(): boolean {
    return this.sys.isActive() && !this.exiting && this.confirmKind === null;
  }

  private handleDelete(): void {
    if (!this.canUseShortcut()) return;
    const slot = this.selected + 1;
    if (!this.save.hasSlot(slot)) return;
    this.audio.play('uiConfirm');
    this.openConfirm('delete', slot);
  }

  private handleExport(): void {
    if (!this.canUseShortcut()) return;
    const slot = this.selected + 1;
    const json = this.save.exportSlot(slot);
    if (json === null) {
      this.audio.play('uiBack');
      this.toast?.show('내보낼 세이브가 없습니다');
      return;
    }
    if (
      typeof document === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      this.audio.play('uiBack');
      this.toast?.show('내보내기를 지원하지 않는 환경입니다');
      return;
    }

    let objectUrl: string | null = null;
    try {
      const blob = new Blob([json], { type: 'application/json' });
      objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `webgame2-slot${slot}-${formatFileStamp(new Date())}.json`;
      link.style.display = 'none';
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
      }
      const urlToRevoke = objectUrl;
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(urlToRevoke);
        } catch {
          // Ignore revoke failures from a closed page.
        }
      }, 1000);
    } catch {
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore revoke failures.
        }
      }
      this.audio.play('uiBack');
      this.toast?.show('내보내기에 실패했습니다');
      return;
    }

    this.audio.play('uiConfirm');
    this.toast?.show(`슬롯 ${slot} 내보내기 완료`);
  }

  private handleImport(): void {
    if (!this.canUseShortcut()) return;
    if (typeof document === 'undefined') return;

    // Replace any picker left over from a cancelled earlier attempt.
    this.clearPendingImport();

    const slot = this.selected + 1;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.setAttribute('data-role', 'slot-import-input');
    picker.style.display = 'none';
    // No 'cancel' cleanup: headless/automated browsers fire cancel immediately
    // when no native file dialog is available, and tests still need to attach a
    // file to input[data-role="slot-import-input"]. The picker is removed after
    // a change, when I is pressed again, or on scene shutdown.
    picker.addEventListener('change', () => {
      void this.completeImport(picker, slot);
    });

    document.body.appendChild(picker);
    this.importInput = picker;
    try {
      picker.click();
    } catch {
      this.removeImportPicker(picker);
      this.audio.play('uiBack');
      this.toast?.show('가져오기 창을 열 수 없습니다');
    }
  }

  private async completeImport(picker: HTMLInputElement, slot: number): Promise<void> {
    const file = picker.files?.[0] ?? null;
    this.removeImportPicker(picker);
    if (!file) return;

    let text: string;
    try {
      text = await file.text();
    } catch {
      if (!this.sys.isActive() || this.exiting) return;
      this.audio.play('uiBack');
      this.toast?.show('파일을 읽을 수 없습니다');
      return;
    }
    if (!this.sys.isActive() || this.exiting) return;

    const result = this.save.importSlot(text, slot);
    if (result.ok) {
      this.audio.play('uiConfirm');
      this.refreshCards();
      this.toast?.show(`슬롯 ${slot}에 가져왔습니다`);
    } else {
      this.audio.play('uiBack');
      this.toast?.show(`가져오기 실패: ${result.error}`);
    }
  }

  private removeImportPicker(picker: HTMLInputElement): void {
    if (this.importInput === picker) this.importInput = null;
    picker.remove();
  }

  private clearPendingImport(): void {
    const picker = this.importInput;
    this.importInput = null;
    picker?.remove();
    // Also sweep stray pickers (e.g. left over from a cancelled dialog).
    document
      .querySelectorAll('input[data-role="slot-import-input"]')
      .forEach((element) => element.remove());
  }

  private readonly handleShutdown = (): void => {
    this.clearPendingImport();
    this.toast?.destroy();
    this.toast = null;

    const keyboard = this.input.keyboard;
    keyboard?.off('keydown-E', this.onExportKey);
    keyboard?.off('keydown-I', this.onImportKey);
    keyboard?.off('keydown-DELETE', this.onDeleteKey);
  };
}
