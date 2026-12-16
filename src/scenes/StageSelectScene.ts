import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import type { AudioService } from '../core/audio/AudioService';
import type { InputService } from '../core/input/InputService';
import { formatLocation, formatPlayTime } from '../core/save/format';
import type { SaveService } from '../core/save/SaveService';
import { MAX_SLOTS, type SaveSlotData } from '../core/save/types';
import { getServices } from '../core/services';
import {
  ALL_STAGES,
  CHAPTER1_LABEL,
  CHAPTERS,
  getChapterIndex,
  getClearedStageCount,
  getNextStageId,
  getStageDef,
  isChapterCleared,
  isStageUnlocked,
  type ChapterDef,
  type StageDef,
  type StageKind,
  type StageTheme,
} from '../gameplay/campaign/stages';
import { createRuinsBackdrop } from '../ui/backdrop';
import { drawCardFrame } from '../ui/card';
import { Menu } from '../ui/Menu';
import { css, palette } from '../ui/palette';
import { addDimOverlay, addStorageNotice, drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';
import { Toast } from '../ui/Toast';

const CARD_X = 32;
const CARD_Y = 64;
const CARD_W = 132;
const CARD_H = 126;
const CARD_GAP = 10;
const CARD_PAD_X = 10;
const CARD_INNER_W = CARD_W - CARD_PAD_X * 2;
const PAGE_LEFT = CARD_X;
const PAGE_RIGHT = GAME_WIDTH - CARD_X;
const DETAIL_Y = 196;
const TOAST_Y = 228;
const FOOTER_Y = 250;
const MISSING_MESSAGE = '슬롯 정보를 불러올 수 없습니다';

const KIND_LABEL: Record<StageKind, string> = {
  combat: '전투',
  swing: '스윙',
  boss: '보스',
  finale: '엔딩',
};
const KIND_COLOR: Record<StageKind, number> = {
  combat: palette.leaf,
  swing: palette.cyan,
  boss: palette.amber,
  finale: palette.paper,
};
const THEME_LABEL: Record<StageTheme, string> = {
  ruins: '폐허',
  canopy: '수관',
  core: '코어',
  surface: '지상',
  steel: '철골',
  tower: '타워',
  manager: '관리자',
};

interface StageCardView {
  code: Phaser.GameObjects.Text;
  kind: Phaser.GameObjects.Text;
  name: Phaser.GameObjects.Text;
  subtitle: Phaser.GameObjects.Text;
  status: Phaser.GameObjects.Text;
  note: Phaser.GameObjects.Text;
}

/** `CH.1-01` style code derived from the stage's chapter and id. */
function stageCodeOf(stage: StageDef): string {
  return formatLocation({ chapterId: stage.chapterId, stageId: stage.id });
}

/** `CH.1-01 이끼 깃든 회랑` → `이끼 깃든 회랑` (the code is shown on its own line). */
function stageTitleOf(stage: StageDef): string {
  const code = stageCodeOf(stage);
  if (stage.name.startsWith(code)) {
    const rest = stage.name.slice(code.length).trim();
    if (rest.length > 0) return rest;
  }
  return stage.name;
}

function rewardLabelOf(stage: StageDef): string {
  if (stage.kind === 'boss' || stage.kind === 'finale') return '챕터 클리어';
  const nextId = getNextStageId(stage.id);
  const next = nextId ? getStageDef(nextId) : undefined;
  return next ? `${stageCodeOf(next)} 해금` : '다음 스테이지 해금';
}

function stageRowLayout(count: number): { startX: number; rowWidth: number; rowRight: number } {
  const rowWidth = count * CARD_W + Math.max(0, count - 1) * CARD_GAP;
  const startX = Math.round((GAME_WIDTH - rowWidth) / 2);
  return { startX, rowWidth, rowRight: startX + rowWidth };
}

/**
 * Campaign stage select (chapter pages).
 *
 * init data: `{ slotId?: number }` (default 1, clamped to 1..3).
 * Left/Right selects an unlocked stage card; Up/Down switches chapters
 * (mouse users can click the ◀ / ▶ pager at the chapter line).
 * Confirm on an unlocked stage starts `Stage` with `{ slotId, stageId }`;
 * Back (or the `타이틀로` item when the slot is missing) starts `Title`.
 */
export class StageSelectScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private audio!: AudioService;

  private slotId = 1;
  private saveData: SaveSlotData | null = null;
  private missing = false;
  private exiting = false;
  private chapterIndex = 0;
  private selected = 0;
  private unlocked: boolean[] = [];

  private menu: Menu | null = null;
  private toast: Toast | null = null;
  private cardLayer: Phaser.GameObjects.Graphics | null = null;
  private cards: StageCardView[] = [];
  private cardObjects: Phaser.GameObjects.GameObject[] = [];
  private detailText: Phaser.GameObjects.Text | null = null;
  private chapterHeaderText: Phaser.GameObjects.Text | null = null;
  private chapterNoteText: Phaser.GameObjects.Text | null = null;
  private chapterPagerText: Phaser.GameObjects.Text | null = null;

  constructor() {
    super('StageSelect');
  }

  init(data?: { slotId?: number }): void {
    const raw = data?.slotId;
    const slotId = typeof raw === 'number' && Number.isInteger(raw) ? raw : 1;
    this.slotId = Math.min(MAX_SLOTS, Math.max(1, slotId));
    this.saveData = null;
    this.missing = false;
    this.exiting = false;
    this.chapterIndex = 0;
    this.selected = 0;
    this.unlocked = [];
    this.menu = null;
    this.toast = null;
    this.cardLayer = null;
    this.cards = [];
    this.cardObjects = [];
    this.detailText = null;
    this.chapterHeaderText = null;
    this.chapterNoteText = null;
    this.chapterPagerText = null;
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.audio = services.audio;

    this.exiting = false;
    this.menu = null;
    this.toast = null;
    this.cards = [];
    this.cardObjects = [];

    createRuinsBackdrop(this);
    addDimOverlay(this, 0.56);

    this.saveData = this.save.loadSlot(this.slotId);
    this.missing = this.saveData === null;

    if (this.missing || this.saveData === null) {
      this.buildMissingState(services.version);
    } else {
      this.buildStageSelect(this.saveData, services.version);
    }

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown);
    addStorageNotice(this, this.save.isPersistent);
    this.cameras.main.fadeIn(180, 5, 9, 11);
  }

  update(): void {
    if (!this.sys.isActive() || this.exiting) return;

    if (this.missing) {
      if (this.controls.wasPressed('back')) {
        this.audio.play('uiBack');
        this.returnToTitle();
        return;
      }
      this.menu?.update();
      return;
    }

    if (this.controls.wasPressed('back')) {
      this.audio.play('uiBack');
      this.returnToTitle();
      return;
    }

    const horizontal =
      (this.controls.wasPressed('moveRight') ? 1 : 0) - (this.controls.wasPressed('moveLeft') ? 1 : 0);
    const vertical =
      (this.controls.wasPressed('moveDown') ? 1 : 0) - (this.controls.wasPressed('moveUp') ? 1 : 0);
    if (vertical !== 0) {
      this.switchChapter(vertical);
    } else if (horizontal !== 0) {
      this.moveSelection(horizontal);
    }

    if (this.controls.wasPressed('confirm')) {
      this.startSelectedStage();
    }
  }

  // --- missing-slot state -------------------------------------------------

  private buildMissingState(version: string): void {
    this.add.text(CARD_X, 14, '스테이지 선택', pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }));
    this.add.text(CARD_X, 44, CHAPTER1_LABEL, pixelTextStyle(11, palette.paperDim));

    drawPanel(this, 70, 88, 340, 98);
    this.add
      .text(240, 102, MISSING_MESSAGE, pixelTextStyle(11, palette.amber, { fontStyle: 'bold' }))
      .setOrigin(0.5, 0);
    this.add
      .text(
        240,
        121,
        `슬롯 ${this.slotId}에 저장된 기록이 없습니다.`,
        pixelTextStyle(11, palette.paperDim),
      )
      .setOrigin(0.5, 0);

    this.menu = new Menu(this, this.controls, { x: 162, y: 152, width: 156, rowHeight: 20 });
    this.menu.setItems([
      {
        id: 'title',
        label: '타이틀로',
        activate: () => this.activateTitleItem(),
      },
    ]);

    // Let mouse players click anywhere on the highlighted row, not just the label.
    const titleRow = this.add
      .zone(162, 148, 156, 22)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true });
    titleRow.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) return;
      this.activateTitleItem();
    });

    this.add.text(14, FOOTER_Y, 'Enter/A 확인 · Esc/B 타이틀', pixelTextStyle(11, palette.paperMuted));
    this.add
      .text(GAME_WIDTH - 12, FOOTER_Y, `v${version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);
  }

  // --- stage select state -------------------------------------------------

  private buildStageSelect(data: SaveSlotData, version: string): void {
    const clearedStages = data.progress.clearedStages;
    const savedStage = getStageDef(data.progress.stageId);
    const savedChapterIndex = getChapterIndex(data.progress.chapterId);
    const stageChapterIndex = getChapterIndex(savedStage?.chapterId);
    this.chapterIndex =
      savedChapterIndex >= 0
        ? savedChapterIndex
        : stageChapterIndex >= 0
          ? stageChapterIndex
          : 0;
    if (this.chapterIndex >= CHAPTERS.length) this.chapterIndex = 0;
    // Legacy saves cleared a chapter's final stage before chapter pointers
    // advanced automatically: open the newly unlocked next chapter directly.
    const savedChapter = CHAPTERS[this.chapterIndex]!;
    if (
      savedStage &&
      savedStage.chapterId === savedChapter.id &&
      savedStage.index === savedChapter.stages.length - 1 &&
      isChapterCleared(savedChapter.id, clearedStages)
    ) {
      const nextChapter = CHAPTERS[this.chapterIndex + 1];
      if (nextChapter && isStageUnlocked(nextChapter.stages[0]!.id, clearedStages)) {
        this.chapterIndex += 1;
      }
    }

    const totalCleared = getClearedStageCount(clearedStages, ALL_STAGES);

    this.add.text(CARD_X, 14, '스테이지 선택', pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }));
    this.add
      .text(
        PAGE_RIGHT,
        22,
        `슬롯 ${this.slotId} · 클리어 ${totalCleared}/${ALL_STAGES.length} · 플레이 ${formatPlayTime(data.playTimeMs)}`,
        pixelTextStyle(11, palette.paperDim),
      )
      .setOrigin(1, 0);

    this.chapterHeaderText = this.add.text(
      PAGE_LEFT,
      44,
      CHAPTERS[this.chapterIndex]!.label,
      pixelTextStyle(11, palette.cyan),
    );
    this.chapterNoteText = this.add
      .text(PAGE_RIGHT - 84, 44, '', pixelTextStyle(11, palette.amber, { fontStyle: 'bold' }))
      .setOrigin(1, 0);

    // Chapter pager (keyboard/gamepad Up/Down or mouse click on the arrows).
    const pagerY = 44;
    this.add.text(PAGE_RIGHT - 62, pagerY, '◀', pixelTextStyle(11, palette.paperDim));
    this.chapterPagerText = this.add
      .text(PAGE_RIGHT - 36, pagerY, '', pixelTextStyle(11, palette.paperDim))
      .setOrigin(0.5, 0);
    this.add
      .text(PAGE_RIGHT, pagerY, '▶', pixelTextStyle(11, palette.paperDim))
      .setOrigin(1, 0);
    const prevZone = this.add
      .zone(PAGE_RIGHT - 68, 40, 22, 20)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true });
    const nextZone = this.add
      .zone(PAGE_RIGHT - 18, 40, 22, 20)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true });
    prevZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!pointer.rightButtonDown()) this.switchChapter(-1);
    });
    nextZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!pointer.rightButtonDown()) this.switchChapter(1);
    });

    this.cardLayer = this.add.graphics().setDepth(0);
    this.buildChapterCards(data);

    this.detailText = this.add
      .text(GAME_WIDTH / 2, DETAIL_Y, '', pixelTextStyle(11, palette.paperDim, { align: 'center' }))
      .setOrigin(0.5, 0);

    this.add.text(
      14,
      FOOTER_Y,
      '←→ 선택 · ↑↓ 챕터 · Enter/A 시작 · Esc/B 타이틀',
      pixelTextStyle(11, palette.paperMuted),
    );
    this.add
      .text(GAME_WIDTH - 12, FOOTER_Y, `v${version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0);

    this.toast = new Toast(this, TOAST_Y);
    this.refreshCards();
  }

  private currentChapter(): ChapterDef {
    return CHAPTERS[this.chapterIndex] ?? CHAPTERS[0]!;
  }

  /** Destroy the previous chapter's card objects and build the active chapter. */
  private buildChapterCards(data: SaveSlotData): void {
    for (const object of this.cardObjects) object.destroy();
    this.cardObjects = [];
    this.cards = [];
    this.cardLayer?.clear();

    const clearedStages = data.progress.clearedStages;
    const chapter = this.currentChapter();
    const stages = chapter.stages;
    this.unlocked = stages.map((stage) => isStageUnlocked(stage.id, clearedStages));
    this.selected = this.pickInitialStage(data, clearedStages, stages);

    const layout = stageRowLayout(stages.length);
    stages.forEach((stage, index) => {
      const x = layout.startX + index * (CARD_W + CARD_GAP);
      const textX = x + CARD_PAD_X;
      const unlocked = this.unlocked[index] === true;

      const code = this.add.text(
        textX,
        CARD_Y + 7,
        stageCodeOf(stage),
        pixelTextStyle(11, palette.cyan),
      );
      const kind = this.add
        .text(
          x + CARD_W - CARD_PAD_X,
          CARD_Y + 7,
          KIND_LABEL[stage.kind],
          pixelTextStyle(11, KIND_COLOR[stage.kind]),
        )
        .setOrigin(1, 0);
      const name = this.add.text(
        textX,
        CARD_Y + 22,
        stageTitleOf(stage),
        pixelTextStyle(11, palette.paper, {
          fontStyle: 'bold',
          wordWrap: { width: CARD_INNER_W, useAdvancedWrap: true },
        }),
      );
      const subtitle = this.add.text(
        textX,
        name.y + name.height + 2,
        stage.subtitle,
        pixelTextStyle(11, palette.paperDim, {
          wordWrap: { width: CARD_INNER_W, useAdvancedWrap: true },
          lineSpacing: 2,
        }),
      );
      const status = this.add.text(
        textX,
        CARD_Y + 94,
        '',
        pixelTextStyle(11, palette.paper, { fontStyle: 'bold' }),
      );
      const note = this.add.text(textX, CARD_Y + 108, '', pixelTextStyle(11, palette.paperDim));

      const zone = this.add.zone(x, CARD_Y, CARD_W, CARD_H).setOrigin(0, 0);
      if (unlocked) zone.setInteractive({ useHandCursor: true });
      else zone.setInteractive();

      zone.on('pointerover', () => {
        if (this.exiting) return;
        if (this.unlocked[index] === true) this.selectStage(index, true);
      });
      zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (pointer.rightButtonDown()) return;
        if (this.exiting) return;
        if (this.unlocked[index] !== true) {
          this.denyLocked();
          return;
        }
        this.selectStage(index, false);
        this.startSelectedStage();
      });

      this.cardObjects.push(code, kind, name, subtitle, status, note, zone);
      this.cards.push({ code, kind, name, subtitle, status, note });
    });
  }

  private pickInitialStage(
    data: SaveSlotData,
    clearedStages: readonly string[],
    stages: readonly StageDef[],
  ): number {
    const isOpen = (index: number): boolean => this.unlocked[index] === true;
    const savedIndex = stages.findIndex((stage) => stage.id === data.progress.stageId);
    if (savedIndex >= 0 && isOpen(savedIndex)) return savedIndex;

    const nextIndex = stages.findIndex(
      (stage, index) => isOpen(index) && !clearedStages.includes(stage.id),
    );
    if (nextIndex >= 0) return nextIndex;

    const firstOpen = stages.findIndex((_stage, index) => isOpen(index));
    return firstOpen >= 0 ? firstOpen : 0;
  }

  private refreshCards(): void {
    const data = this.saveData;
    const layer = this.cardLayer;
    if (!data || !layer) return;
    layer.clear();

    const clearedStages = data.progress.clearedStages;
    const currentStageId = data.progress.stageId;
    const chapter = this.currentChapter();
    const stages = chapter.stages;
    this.unlocked = stages.map((stage) => isStageUnlocked(stage.id, clearedStages));

    const chapterCleared = isChapterCleared(chapter.id, clearedStages);
    const anyUnlocked = this.unlocked.some((open) => open);
    this.chapterHeaderText?.setText(chapter.label);
    this.chapterPagerText?.setText(`${this.chapterIndex + 1}/${CHAPTERS.length}`);
    if (this.chapterNoteText) {
      this.chapterNoteText
        .setText(chapterCleared ? '챕터 클리어!' : anyUnlocked ? '' : '잠김')
        .setColor(css(chapterCleared ? palette.amber : palette.paperMuted));
    }

    const layout = stageRowLayout(stages.length);
    stages.forEach((stage, index) => {
      const card = this.cards[index];
      if (!card) return;

      const x = layout.startX + index * (CARD_W + CARD_GAP);
      const unlocked = this.unlocked[index] === true;
      const cleared = clearedStages.includes(stage.id);
      const isCurrent = currentStageId === stage.id;
      const selected = index === this.selected;

      drawCardFrame(layer, x, CARD_Y, CARD_W, CARD_H, { selected, dimmed: !unlocked });

      // Thin separator between the description and the status block.
      layer.fillStyle(palette.mossDark, unlocked ? 0.9 : 0.5);
      layer.fillRect(x + CARD_PAD_X, CARD_Y + 90, CARD_INNER_W, 1);

      card.code.setColor(css(!unlocked ? palette.paperMuted : selected ? palette.amber : palette.cyan));
      card.kind.setColor(css(unlocked ? KIND_COLOR[stage.kind] : palette.paperMuted));
      card.name.setColor(css(unlocked ? palette.paper : palette.paperMuted));
      card.subtitle.setColor(css(unlocked ? palette.paperDim : palette.paperMuted));

      if (!unlocked) {
        card.status.setText('잠김').setColor(css(palette.paperMuted));
        card.note.setText('');
      } else if (cleared) {
        card.status.setText('클리어').setColor(css(palette.cyan));
        if (isCurrent) {
          card.note.setText('현재 위치').setColor(css(palette.amber));
        } else {
          card.note.setText('재도전 가능').setColor(css(palette.paperMuted));
        }
      } else {
        card.status.setText('도전 가능').setColor(css(isCurrent ? palette.amber : palette.paper));
        card.note.setText('');
      }
    });

    const selectedStage = stages[this.selected];
    if (this.detailText && selectedStage) {
      const selectedUnlocked = this.unlocked[this.selected] === true;
      this.detailText.setText(this.detailLineFor(selectedStage, selectedUnlocked));
      this.detailText.setColor(css(selectedUnlocked ? palette.paperDim : palette.paperMuted));
    }
  }

  private detailLineFor(stage: StageDef, unlocked: boolean): string {
    if (!unlocked) {
      return '잠김 — 이전 스테이지를 클리어하면 해금됩니다';
    }
    return `${stage.name} · ${KIND_LABEL[stage.kind]} · 테마 ${THEME_LABEL[stage.theme]} · 보상: ${rewardLabelOf(stage)}`;
  }

  // --- actions ------------------------------------------------------------

  private moveSelection(delta: number): void {
    const count = this.currentChapter().stages.length;
    if (count === 0) return;
    const step = delta > 0 ? 1 : -1;
    for (let offset = 1; offset <= count; offset += 1) {
      const next = (((this.selected + step * offset) % count) + count) % count;
      if (this.unlocked[next] === true) {
        if (next !== this.selected) this.selectStage(next, true);
        return;
      }
    }
  }

  private selectStage(index: number, withSound: boolean): void {
    if (this.exiting) return;
    const count = this.currentChapter().stages.length;
    if (index < 0 || index >= count) return;
    if (this.unlocked[index] !== true) return;
    if (index === this.selected) return;
    this.selected = index;
    if (withSound) this.audio.play('uiMove');
    this.refreshCards();
  }

  private switchChapter(delta: number): void {
    if (this.exiting || CHAPTERS.length <= 1) return;
    const next = (((this.chapterIndex + delta) % CHAPTERS.length) + CHAPTERS.length) % CHAPTERS.length;
    if (next === this.chapterIndex) return;
    this.audio.play('uiMove');
    this.chapterIndex = next;
    if (this.saveData) {
      this.buildChapterCards(this.saveData);
      this.refreshCards();
    }
  }

  private startSelectedStage(): void {
    if (this.exiting || this.missing) return;
    const stage = this.currentChapter().stages[this.selected];
    if (!stage) return;
    if (this.unlocked[this.selected] !== true) {
      this.denyLocked();
      return;
    }
    this.audio.play('uiConfirm');
    this.exiting = true;
    this.scene.start('Stage', { slotId: this.slotId, stageId: stage.id });
  }

  private denyLocked(): void {
    if (this.exiting) return;
    this.audio.play('uiBack');
    this.toast?.show('잠긴 스테이지입니다 — 이전 스테이지를 먼저 클리어하세요');
  }

  private activateTitleItem(): void {
    if (this.exiting) return;
    this.audio.play('uiConfirm');
    this.returnToTitle();
  }

  private returnToTitle(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.scene.start('Title');
  }

  private readonly handleShutdown = (): void => {
    this.toast?.destroy();
    this.toast = null;
  };
}
