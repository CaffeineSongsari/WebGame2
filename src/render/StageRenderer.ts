import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import {
  ATTACKS,
  MOMENTUM_HEIGHT_BONUS,
  MOMENTUM_REACH_BONUS,
  MOMENTUM_WINDOW,
} from '../gameplay/combat/attacks';
import type { StageTheme } from '../gameplay/campaign/stages';
import {
  BOSS_CHARGE_HITBOX_EXTRA_HALF_W,
  BOSS_CHARGE_HITBOX_OFFSET_X,
  BOSS_INTRO_TIME,
  BOSS_PHASE_SHIFT_TIME,
  getBossDisplayName,
  type BossEntity,
} from '../gameplay/combat/boss';
import type { EnemyEntity } from '../gameplay/combat/enemies';
import type { ProjectileSnapshot, SimEvent } from '../gameplay/combat/state';
import { TileKind, type TileGrid } from '../gameplay/collision/TileGrid';
import { PLAYER_HALF_H, PLAYER_HALF_W, TILE_SIZE } from '../gameplay/constants';
import type { LevelData, LoreTrigger, ManagerDoorSpec } from '../gameplay/level/types';
import type { PlayerSnapshot } from '../gameplay/Simulation';
import { css, palette } from '../ui/palette';
import { drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';
import { CombatFx } from './CombatFx';
import { drawThemeBackdrop, getThemeColors, type ThemeColors } from './themes';

const COLORS = {
  background: 0x0b1418,
  checkerA: 0x0d171b,
  checkerB: 0x0f1a1f,
  gridLine: 0x142228,
  border: 0x1a2c33,
  tileBody: 0x263840,
  tileInset: 0x213239,
  tileInsetHi: 0x2d434d,
  tileShade: 0x1c2c33,
  tileEdgeLight: 0x6f8f99,
  tileEdge: 0x4d6a75,
  tileSide: 0x38525c,
  tileRivet: 0x334a54,
  hazardBright: 0xe0855a,
  hazardMid: 0xc0603f,
  hazardBody: 0x8f4732,
  hazardDark: 0x4e2a22,
  goalCore: 0x8ef0c8,
  goalGlow: 0xbffbe4,
  anchorCore: 0xffc857,
  anchorHot: 0xfff1c0,
  anchorFrame: 0x8a6a2f,
  checkpointOff: 0x3c545c,
  checkpointOffCore: 0x54707a,
  rope: 0xffd98a,
  playerBody: 0xdfe0d4,
  playerHood: 0xeceadc,
  playerShade: 0x8f9b98,
  playerShoe: 0x5f6f6e,
  visorFrame: 0x0c2a2e,
  visor: 0x74e0cf,
  belt: 0xffc857,
  beltDark: 0x8a6a2f,
  scarf: 0xc98a35,
  debugBox: 0x6fe08a,
  debugText: 0xa9e6c8,
  // M2 combat additions.
  enemyAccent: 0xff7a5c,
  hitRed: 0xff5a4a,
  turretMetal: 0x6f8582,
  turretLight: 0x9fb0a5,
  turretDark: 0x3c545c,
  hpBack: 0x1a2a2f,
  emptyHeart: 0x263a42,
  emptyHeartRim: 0x35505a,
  paleAmber: 0xfff1c0,
  paleCyan: 0xf2fffd,
  deepCyan: 0x1f6f7a,
  // M3 boss additions.
  bossIronDark: 0x2a3a40,
  bossIron: 0x46606a,
  bossIronLight: 0x7b98a1,
  bossRed: 0xff5a4a,
  bossRedHot: 0xffd6b8,
  bossEmber: 0xff7a4c,
  // M5 construction / steel theme accents.
  siteYellow: 0xe0a83c,
  siteYellowHot: 0xffd36b,
  droneRotor: 0x9fb0a5,
} as const;

const BOSS_DEATH_TIME = 1.1;
const BOSS_BAR_X = 128;
const BOSS_BAR_Y = 238;
const BOSS_BAR_W = 224;
const BOSS_BAR_H = 6;
const BOSS_VINE_X = [-23, -8, 10, 23] as const;
const BOSS_VINE_LEN = [9, 7, 10, 8] as const;

const DEFAULT_STAGE_LABEL = 'STAGE';
const SYSTEM_HINT = 'Esc/Start 일시정지 · R 리스폰 · F1 디버그';
const BOTTOM_HINT =
  'A/D 이동 · Space 점프 · Shift 대시 · J/좌클릭/X 공격 · K/우클릭/RT 후크 · W/S 릴';
/** Before the hook is found, the HUD only lists the actions the player can use. */
const BOTTOM_HINT_NO_HOOK = 'A/D 이동 · Space 점프 · Shift 대시 · J/좌클릭/X 공격';

const HEART_PATTERN: readonly string[] = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
const HEART_W = 7;
const HEART_H = 6;
const MAX_HEARTS = 8;
const MAX_DEBUG_ENEMIES = 10;

/** mm:ss.cc */
export function formatRunTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const totalCentis = Math.floor(clamped * 100);
  const minutes = Math.floor(totalCentis / 6000);
  const secs = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

/**
 * Static-edge styling helper: treats Breakable cells as open so a floor tile
 * hidden under roots already carries its top-edge highlight once they shatter.
 */
function isSolidKind(kind: TileKind): boolean {
  return kind === TileKind.Solid || kind === TileKind.Anchor;
}

/** Themes with illustrated backdrops + modern/industrial tile dressing. */
function isIndustrialTheme(theme: StageTheme): boolean {
  return theme === 'surface' || theme === 'steel' || theme === 'tower' || theme === 'manager';
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Crisp pixel rectangle helper. */
function fill(
  g: Phaser.GameObjects.Graphics,
  color: number,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 1,
): void {
  g.fillStyle(color, alpha);
  g.fillRect(x, y, w, h);
}

/**
 * Left x of a `w`-wide rect covering offsets [off, off + w - 1] measured from
 * `cx` toward the facing direction (positive = forward, negative = behind).
 */
function fwdX(cx: number, fx: 1 | -1, off: number, w: number): number {
  return fx === 1 ? cx + off : cx - off - w + 1;
}

function heartCount(maxHp: number): number {
  return Math.max(1, Math.min(MAX_HEARTS, Math.round(maxHp)));
}

/**
 * Draws the stage: static tiles, enemies, projectiles, player, rope/aim,
 * combat effects, HUD (hearts, timer, momentum chip), debug overlay, toasts
 * and the goal overlay. Purely visual: StageScene owns simulation, camera,
 * input, events and saving.
 */
export class StageRenderer {
  private readonly scene: Phaser.Scene;
  private readonly level: LevelData;

  private readonly dynamic: Phaser.GameObjects.Graphics;
  private readonly fx: CombatFx;
  private readonly debugGfx: Phaser.GameObjects.Graphics;
  private readonly debugBg: Phaser.GameObjects.Graphics;
  private readonly debugText: Phaser.GameObjects.Text;

  private readonly theme: ThemeColors;
  private readonly stageTheme: StageTheme;
  private readonly hudGfx: Phaser.GameObjects.Graphics;
  private readonly timerText: Phaser.GameObjects.Text;
  private readonly momentumText: Phaser.GameObjects.Text;
  private readonly bossHpText: Phaser.GameObjects.Text;
  private readonly bossNameText: Phaser.GameObjects.Text;
  private readonly bossPhaseText: Phaser.GameObjects.Text;
  private bossUiKey = '';
  private readonly noticeText: Phaser.GameObjects.Text;
  private readonly noticeBg: Phaser.GameObjects.Rectangle;
  private readonly toastText: Phaser.GameObjects.Text;
  private toastTween: Phaser.Tweens.Tween | null = null;

  // M5 environmental story panel (signs / maintenance terminals).
  private readonly loreBg: Phaser.GameObjects.Graphics;
  private readonly loreText: Phaser.GameObjects.Text;
  private loreTween: Phaser.Tweens.Tween | null = null;

  // M6 manager-only authentication door + announcement banner.
  private managerDoorLabel: Phaser.GameObjects.Text | null = null;
  private doorOpenedAt = -1;
  private lastDoorOpen = false;
  private readonly authBg: Phaser.GameObjects.Graphics;
  private readonly authText: Phaser.GameObjects.Text;
  private authTween: Phaser.Tweens.Tween | null = null;

  // M4 hook-less opening UI: bottom hint swaps with hook availability and the
  // short objective line appears under the top bar once the hook is collected.
  private readonly bottomHintText: Phaser.GameObjects.Text;
  private readonly objectiveText: Phaser.GameObjects.Text;
  private readonly objectiveBg: Phaser.GameObjects.Rectangle;
  private lastHasHook: boolean | null = null;
  private lastObjective: string | null = null;
  private hookLitAt = -1;
  /** Initially breakable cells, scanned once so dynamic drawing can skip broken ones. */
  private readonly breakableTiles: { tx: number; ty: number }[] = [];

  private readonly goalOverlay: Phaser.GameObjects.Container;
  private readonly goalTitleText: Phaser.GameObjects.Text;
  private readonly goalTimeText: Phaser.GameObjects.Text;
  private readonly goalHintText: Phaser.GameObjects.Text;
  private readonly timerPrefix: string;

  // HUD layout (measured from the actual font metrics once at creation).
  private readonly timerRight: number;
  private readonly hintLeft: number;
  private heartLayoutFor = -1;
  private heartCenterX = GAME_WIDTH / 2;
  private heartGap = 2;

  // Renderer clock: advances with real frame time so effects keep animating
  // while the simulation is frozen in hitstop.
  private lastNow: number;
  private clockSeconds = 0;
  private frameDt = 0;

  // Tracks when a dead enemy was first observed so it can flatten/fade out.
  private readonly enemyDeathAt = new Map<number, number>();

  // Latest projectile list from drawWorld, reused by drawDebug (whose contract
  // signature has no projectile parameter) to draw projectile outlines.
  private lastProjectiles: readonly ProjectileSnapshot[] = [];

  constructor(
    scene: Phaser.Scene,
    level: LevelData,
    stageLabel: string = DEFAULT_STAGE_LABEL,
    theme?: StageTheme,
  ) {
    this.scene = scene;
    this.level = level;
    this.lastNow = scene.time.now;
    this.stageTheme = theme ?? (level.boss ? 'core' : 'ruins');
    this.theme = getThemeColors(this.stageTheme);

    const grid = level.grid;
    for (let ty = 0; ty < grid.rows; ty += 1) {
      for (let tx = 0; tx < grid.cols; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Breakable) this.breakableTiles.push({ tx, ty });
      }
    }

    this.buildStaticLayer();

    this.dynamic = scene.add.graphics().setDepth(20);
    this.fx = new CombatFx(scene);

    // --- HUD bars -----------------------------------------------------------
    const hudBars = scene.add.graphics().setScrollFactor(0).setDepth(90);
    hudBars.fillStyle(palette.ink, 0.84);
    hudBars.fillRect(0, 0, GAME_WIDTH, 17);
    hudBars.fillStyle(palette.mossDark, 1);
    hudBars.fillRect(0, 17, GAME_WIDTH, 1);
    hudBars.fillStyle(palette.ink, 0.84);
    hudBars.fillRect(0, GAME_HEIGHT - 15, GAME_WIDTH, 15);
    hudBars.fillStyle(palette.mossDark, 0.8);
    hudBars.fillRect(0, GAME_HEIGHT - 16, GAME_WIDTH, 1);

    this.hudGfx = scene.add.graphics().setScrollFactor(0).setDepth(95);

    this.timerText = scene.add
      .text(8, 2, `${stageLabel}  ·  00:00.00`, pixelTextStyle(11, palette.paper))
      .setScrollFactor(0)
      .setDepth(100);
    const hintText = scene.add
      .text(GAME_WIDTH - 8, 2, SYSTEM_HINT, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(100);
    this.bottomHintText = scene.add
      .text(8, GAME_HEIGHT - 13, BOTTOM_HINT, pixelTextStyle(11, palette.paperDim))
      .setScrollFactor(0)
      .setDepth(100);

    // Keep the hearts between the timer and the system hint without overlap.
    this.timerPrefix = `${stageLabel}  ·  `;
    this.timerRight = 8 + Math.ceil(this.timerText.width);
    this.hintLeft = GAME_WIDTH - 8 - Math.ceil(hintText.width);

    this.momentumText = scene.add
      .text(0, 0, '', pixelTextStyle(11, palette.cyan))
      .setScrollFactor(0)
      .setDepth(96)
      .setVisible(false);

    // --- Objective line (left, under the top bar; shown after hook pickup) --
    this.objectiveBg = scene.add
      .rectangle(8, 20, 100, 17, palette.ink, 0.84)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(94)
      .setVisible(false);
    this.objectiveText = scene.add
      .text(12, 22, '', pixelTextStyle(11, palette.amber))
      .setScrollFactor(0)
      .setDepth(96)
      .setVisible(false);

    // --- Boss bar labels (hidden until a boss is present) --------------------
    this.bossHpText = scene.add
      .text(BOSS_BAR_X, 221, '', pixelTextStyle(11, palette.paperDim))
      .setScrollFactor(0)
      .setDepth(100)
      .setVisible(false);
    this.bossNameText = scene.add
      .text(GAME_WIDTH / 2, 221, '', pixelTextStyle(11, palette.paper))
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(100)
      .setVisible(false);
    this.bossPhaseText = scene.add
      .text(BOSS_BAR_X + BOSS_BAR_W, 221, 'PHASE 2', pixelTextStyle(11, COLORS.bossEmber, { fontStyle: 'bold' }))
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(100)
      .setVisible(false);

    // --- Notice strip (storage unavailable / save failed) -------------------
    this.noticeBg = scene.add
      .rectangle(GAME_WIDTH / 2, 20, 100, 17, palette.ink, 0.92)
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(99)
      .setVisible(false);
    this.noticeText = scene.add
      .text(GAME_WIDTH / 2, 22, '', pixelTextStyle(11, palette.amber))
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(100)
      .setVisible(false);

    // --- Toast -------------------------------------------------------------
    this.toastText = scene.add
      .text(GAME_WIDTH / 2, 44, '', pixelTextStyle(11, palette.cyan, { backgroundColor: '#0a1317' }))
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(105)
      .setAlpha(0);

    // --- Story panel (sign / terminal line above the bottom controls hint) --
    this.loreBg = scene.add.graphics().setScrollFactor(0).setDepth(106).setVisible(false);
    this.loreText = scene.add
      .text(0, 0, '', pixelTextStyle(11, palette.cyan))
      .setScrollFactor(0)
      .setDepth(107)
      .setVisible(false);

    // --- Manager-door authentication banner --------------------------------
    this.authBg = scene.add.graphics().setScrollFactor(0).setDepth(108).setVisible(false);
    this.authText = scene.add
      .text(0, 0, '', pixelTextStyle(22, COLORS.paleCyan, { fontStyle: 'bold' }))
      .setScrollFactor(0)
      .setDepth(109)
      .setVisible(false);

    // World-space sign above the manager-only door (if the level has one).
    const doorSpec = level.managerDoor;
    if (doorSpec) {
      const floorY = Math.round(doorSpec.y + PLAYER_HALF_H);
      this.managerDoorLabel = scene.add
        .text(
          Math.round(doorSpec.x),
          floorY - 56,
          doorSpec.label ?? '관리자 전용',
          pixelTextStyle(11, palette.amber, {
            fontStyle: 'bold',
            backgroundColor: '#081218',
          }),
        )
        .setOrigin(0.5, 1)
        .setDepth(21);
    }

    // --- Debug overlay (hidden by default) ----------------------------------
    this.debugGfx = scene.add.graphics().setDepth(30).setVisible(false);
    this.debugBg = scene.add.graphics().setScrollFactor(0).setDepth(39).setVisible(false);
    this.debugText = scene.add
      .text(8, 24, '', pixelTextStyle(11, COLORS.debugText))
      .setScrollFactor(0)
      .setDepth(40)
      .setVisible(false);
    // Galmuri11 reports a ~15px line box at 11px; tighten it so the full
    // player + 8-enemy readout fits on the 270px canvas.
    this.debugText.setLineSpacing(-5);

    // --- Goal overlay --------------------------------------------------------
    const dim = scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, palette.ink, 0.68).setOrigin(0, 0);
    const panel = drawPanel(scene, 88, 78, 304, 114);
    this.goalTitleText = scene.add
      .text(GAME_WIDTH / 2, 90, '스테이지 클리어!', pixelTextStyle(22, palette.amber, { fontStyle: 'bold' }))
      .setOrigin(0.5, 0);
    this.goalTimeText = scene.add
      .text(GAME_WIDTH / 2, 124, '', pixelTextStyle(11, palette.cyan))
      .setOrigin(0.5, 0);
    this.goalHintText = scene.add
      .text(GAME_WIDTH / 2, 140, '', pixelTextStyle(11, palette.paperDim))
      .setOrigin(0.5, 0);
    const goalExtra = scene.add
      .text(GAME_WIDTH / 2, 160, 'R 재도전  ·  Esc/Start 스테이지 선택', pixelTextStyle(11, palette.paperMuted))
      .setOrigin(0.5, 0);
    this.goalOverlay = scene.add
      .container(0, 0, [dim, panel, this.goalTitleText, this.goalTimeText, this.goalHintText, goalExtra])
      .setScrollFactor(0)
      .setDepth(110)
      .setVisible(false);
  }

  /**
   * Show the stage-clear overlay. `options.title` / `options.hint` let the
   * campaign flow customize the headline (e.g. chapter clear) and the next-step hint.
   */
  showGoal(time: number, options: { title?: string; hint?: string; timeLabel?: string } = {}): void {
    this.goalTitleText.setText(options.title ?? '스테이지 클리어!');
    this.goalTimeText.setText(`${options.timeLabel ?? '기록'}  ${formatRunTime(time)}`);
    this.goalHintText.setText(options.hint ?? '');
    this.goalOverlay.setVisible(true);
  }

  hideGoal(): void {
    this.goalOverlay.setVisible(false);
  }

  showToast(message: string): void {
    this.toastTween?.stop();
    this.toastText.setText(message).setAlpha(1);
    this.toastTween = this.scene.tweens.add({
      targets: this.toastText,
      alpha: 0,
      delay: 850,
      duration: 450,
      ease: 'Linear',
    });
  }

  /** Show one environmental story line (signpost or maintenance terminal). */
  showLore(text: string, kind: 'sign' | 'log' = 'log'): void {
    this.loreTween?.stop();
    const label = kind === 'log' ? '단말기' : '표지판';
    const color = kind === 'log' ? palette.cyan : palette.amber;
    this.loreText.setText(`${label} · ${text}`).setColor(css(color)).setAlpha(1).setVisible(true);
    const width = Math.min(GAME_WIDTH - 20, Math.ceil(this.loreText.width) + 20);
    const height = 21;
    const x = Math.round((GAME_WIDTH - width) / 2);
    // Boss stages reserve the bottom band for the boss HP bar.
    const y = this.level.boss ? 160 : 214;
    const g = this.loreBg;
    g.clear();
    fill(g, palette.ink, x, y, width, height, 0.94);
    fill(g, 0x0d181d, x + 1, y + 1, width - 2, height - 2, 0.95);
    fill(g, color, x, y, width, 1, 0.95);
    fill(g, color, x, y + height - 1, width, 1, 0.95);
    fill(g, color, x, y, 1, height, 0.8);
    fill(g, color, x + width - 1, y, 1, height, 0.8);
    fill(g, color, x + 3, y + 3, 2, 2, 0.85);
    g.setAlpha(1).setVisible(true);
    this.loreText.setPosition(Math.round((GAME_WIDTH - this.loreText.width) / 2), y + 4);
    this.loreTween = this.scene.tweens.add({
      targets: [this.loreBg, this.loreText],
      alpha: 0,
      delay: 4300,
      duration: 450,
      ease: 'Linear',
      onComplete: () => {
        this.loreBg.setVisible(false);
        this.loreText.setVisible(false);
      },
    });
  }

  /** Center-screen announcement when the manager-only door recognizes the player. */
  showAuth(message: string): void {
    this.authTween?.stop();
    this.authText.setText(message).setAlpha(1).setVisible(true);
    const width = Math.min(GAME_WIDTH - 16, Math.ceil(this.authText.width) + 58);
    const height = 36;
    const x = Math.round((GAME_WIDTH - width) / 2);
    const y = 66;
    const g = this.authBg;
    g.clear();
    fill(g, palette.ink, x, y, width, height, 0.94);
    fill(g, 0x0a2229, x + 1, y + 1, width - 2, height - 2, 0.96);
    fill(g, palette.cyan, x, y, width, 1, 0.95);
    fill(g, palette.cyan, x, y + height - 1, width, 1, 0.95);
    fill(g, palette.cyan, x, y, 1, height, 0.9);
    fill(g, palette.cyan, x + width - 1, y, 1, height, 0.9);
    fill(g, COLORS.paleCyan, x + 6, y + 6, 3, 3, 0.9);
    fill(g, COLORS.paleCyan, x + 7, y + 9, 1, 6, 0.9);
    fill(g, COLORS.paleCyan, x + 9, y + 14, 5, 1, 0.9);
    fill(g, COLORS.paleCyan, x + 13, y + 12, 1, 3, 0.9);
    fill(g, COLORS.paleCyan, x + width - 15, y + 12, 9, 1, 0.8);
    fill(g, palette.cyan, x + width - 15, y + 16, 6, 1, 0.65);
    fill(g, palette.cyan, x + width - 15, y + 20, 4, 1, 0.55);
    g.setAlpha(1).setVisible(true);
    this.authText.setPosition(Math.round((GAME_WIDTH - this.authText.width) / 2) + 8, y + 3);
    this.authTween = this.scene.tweens.add({
      targets: [this.authBg, this.authText],
      alpha: 0,
      delay: 2600,
      duration: 450,
      ease: 'Linear',
      onComplete: () => {
        this.authBg.setVisible(false);
        this.authText.setVisible(false);
      },
    });
  }

  setNotice(message: string | null): void {
    const wasVisible = this.noticeText.visible;
    if (!message) {
      this.noticeText.setVisible(false);
      this.noticeBg.setVisible(false);
      if (wasVisible) this.layoutDebugPosition();
      return;
    }
    this.noticeText.setText(message).setVisible(true);
    const width = Math.ceil(this.noticeText.width) + 14;
    this.noticeBg.setSize(width, 17).setVisible(true);
    if (!wasVisible) this.layoutDebugPosition();
  }

  private layoutDebugPosition(): void {
    this.debugText.setY(this.noticeText.visible ? 42 : 24);
  }

  /** Show/hide the short "목표 · …" HUD line driven by the simulation snapshot. */
  private syncObjective(s: Readonly<PlayerSnapshot>): void {
    const text = s.hasHook && !s.finished ? s.objective : null;
    if (text === this.lastObjective) return;
    this.lastObjective = text;
    if (!text) {
      this.objectiveText.setVisible(false);
      this.objectiveBg.setVisible(false);
      return;
    }
    this.objectiveText.setText(`목표 · ${text}`).setVisible(true);
    const width = Math.ceil(this.objectiveText.width) + 8;
    this.objectiveBg.setSize(width, 17).setVisible(true);
  }

  // --- Opening set dressing: anchors, robot wreck, hook part, roots ---------

  /** Lit overlay drawn over the static dark anchor frame once the hook is held. */
  private drawAnchorActive(
    g: Phaser.GameObjects.Graphics,
    tx: number,
    ty: number,
    ts: number,
    pulse: number,
    activationFlash: number,
  ): void {
    const x = tx * ts;
    const y = ty * ts;
    fill(g, 0x2c2418, x + 1, y + 1, ts - 2, ts - 2, 1);
    fill(g, COLORS.anchorFrame, x + 1, y + 1, ts - 2, 1, 1);
    fill(g, COLORS.anchorFrame, x + 1, y + ts - 2, ts - 2, 1, 1);
    fill(g, COLORS.anchorFrame, x + 1, y + 1, 1, ts - 2, 1);
    fill(g, COLORS.anchorFrame, x + ts - 2, y + 1, 1, ts - 2, 1);
    fill(g, 0x4a3a1e, x + 3, y + 3, ts - 6, ts - 6, 1);

    // Amber diamond core (same silhouette as the static M1 anchor).
    fill(g, COLORS.anchorCore, x + 7, y + 3, 2, 2, 1);
    fill(g, COLORS.anchorCore, x + 5, y + 5, 6, 2, 1);
    fill(g, COLORS.anchorCore, x + 3, y + 7, 10, 2, 1);
    fill(g, COLORS.anchorCore, x + 5, y + 9, 6, 2, 1);
    fill(g, COLORS.anchorCore, x + 7, y + 11, 2, 2, 1);

    // Breathing pulse.
    fill(g, COLORS.anchorHot, x + 6, y + 6, 4, 4, 0.16 + 0.26 * pulse);
    fill(g, COLORS.anchorHot, x + 7, y + 7, 2, 2, 0.7 + 0.3 * pulse);

    // One-shot activation wave when the hook part is picked up.
    if (activationFlash > 0.01) {
      const grow = Math.round((1 - activationFlash) * 10);
      const ex = x - 2 - grow;
      const ey = y - 2 - grow;
      const ew = ts + 4 + grow * 2;
      const a = activationFlash * 0.8;
      fill(g, COLORS.anchorHot, ex, ey, ew, 1, a);
      fill(g, COLORS.anchorHot, ex, ey + ew - 1, ew, 1, a);
      fill(g, COLORS.anchorHot, ex, ey, 1, ew, a);
      fill(g, COLORS.anchorHot, ex + ew - 1, ey, 1, ew, a);
      fill(g, 0xffffff, x + 5, y + 5, 6, 6, activationFlash * 0.5);
    }
  }

  /** Wrecked underground maintenance robot lying left of the hook pickup. */
  private drawRobotWreck(
    g: Phaser.GameObjects.Graphics,
    pickupX: number,
    floorY: number,
    elapsed: number,
  ): void {
    const x = Math.round(pickupX) - 29;
    const y = Math.round(floorY);
    // Contact shadow.
    fill(g, palette.ink, x + 1, y - 2, 31, 3, 0.45);
    // Torso on its side, one shoulder socket torn open.
    fill(g, palette.ink, x, y - 11, 19, 10, 1);
    fill(g, COLORS.bossIron, x + 1, y - 10, 17, 8, 1);
    fill(g, COLORS.bossIronLight, x + 1, y - 10, 17, 1, 0.85);
    fill(g, COLORS.bossIronDark, x + 1, y - 4, 17, 2, 1);
    // Exposed chest vent + rust.
    fill(g, palette.ink, x + 4, y - 7, 7, 2, 0.85);
    fill(g, palette.rust, x + 12, y - 8, 4, 2, 0.85);
    fill(g, palette.rustDark, x + 1, y - 3, 9, 1, 0.9);
    // Missing arm socket with two dangling wires.
    fill(g, palette.ink, x + 17, y - 9, 5, 7, 1);
    fill(g, 0x142024, x + 18, y - 8, 3, 4, 1);
    fill(g, palette.rust, x + 19, y - 4, 4, 1, 0.9);
    fill(g, palette.rust, x + 22, y - 3, 2, 2, 0.8);
    // Moss creeping over the hull.
    fill(g, palette.mossDark, x + 2, y - 10, 8, 2, 0.95);
    fill(g, palette.moss, x + 3, y - 10, 5, 1, 0.9);
    // Detached head resting to the right, visor barely flickering.
    fill(g, palette.ink, x + 21, y - 8, 11, 8, 1);
    fill(g, COLORS.bossIron, x + 22, y - 7, 9, 6, 1);
    fill(g, COLORS.bossIronLight, x + 22, y - 7, 9, 1, 0.8);
    fill(g, 0x0c2a2e, x + 24, y - 5, 6, 2, 1);
    const flicker = Math.sin(elapsed * 2.6) > -0.55 ? 0.55 : 0.18;
    fill(g, COLORS.visor, x + 26, y - 5, 2, 1, flicker);
    fill(g, palette.mossDark, x + 28, y - 3, 4, 3, 0.9);
    // Small sprout growing from a seam.
    fill(g, palette.leaf, x + 24, y - 10, 1, 2, 0.95);
    fill(g, palette.mossLight, x + 25, y - 11, 1, 1, 0.9);
  }

  /** Fallen hook part waiting on the floor; bobs and glows until collected. */
  private drawHookPart(
    g: Phaser.GameObjects.Graphics,
    pickupX: number,
    pickupY: number,
    elapsed: number,
  ): void {
    const cx = Math.round(pickupX);
    const bob = Math.round(Math.sin(elapsed * 3.2) * 2);
    const cy = Math.round(pickupY) - 4 + bob;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
    // Floor glow below the device.
    fill(g, palette.cyan, cx - 9, Math.round(pickupY) + 9, 18, 1, 0.18 + 0.22 * pulse);
    fill(g, COLORS.anchorHot, cx - 4, Math.round(pickupY) + 9, 8, 1, 0.35 + 0.35 * pulse);
    // Hovering halo.
    fill(g, palette.cyan, cx - 8, cy - 7, 16, 1, 0.2 + 0.3 * pulse);
    fill(g, palette.cyan, cx - 8, cy + 6, 16, 1, 0.2 + 0.3 * pulse);
    // Device body: amber casing + cyan core, with a hook prong on the right.
    fill(g, palette.ink, cx - 6, cy - 4, 12, 8, 1);
    fill(g, COLORS.anchorCore, cx - 4, cy - 3, 8, 6, 1);
    fill(g, COLORS.anchorHot, cx - 3, cy - 3, 5, 1, 0.9);
    fill(g, palette.cyan, cx - 1, cy - 1, 3, 2, 0.9 + 0.1 * pulse);
    fill(g, 0xffffff, cx, cy - 1, 1, 1, 0.9);
    // Prong / hook shape.
    fill(g, palette.ink, cx + 4, cy - 2, 7, 3, 1);
    fill(g, COLORS.anchorCore, cx + 5, cy - 1, 5, 1, 1);
    fill(g, palette.ink, cx + 8, cy + 1, 3, 6, 1);
    fill(g, COLORS.anchorCore, cx + 8, cy + 1, 1, 4, 1);
    fill(g, palette.ink, cx + 6, cy + 4, 4, 2, 1);
    fill(g, COLORS.anchorCore, cx + 6, cy + 4, 2, 1, 1);
    // Twinkling dust motes.
    const tw = (elapsed * 1.7) % 1;
    fill(g, 0xffffff, cx - 10, cy - 8 - Math.round(tw * 4), 1, 1, (1 - tw) * 0.8);
    fill(g, COLORS.anchorHot, cx + 7, cy - 9 + Math.round(tw * 3), 1, 1, (1 - tw) * 0.65);
  }

  /** Site signpost (amber) or maintenance terminal (cyan) for a lore trigger. */
  private drawLoreProp(
    g: Phaser.GameObjects.Graphics,
    trigger: LoreTrigger,
    elapsed: number,
  ): void {
    const x = Math.round(trigger.x);
    const floorY = Math.round(trigger.y + PLAYER_HALF_H);
    const blink = Math.sin(elapsed * 5 + x * 0.07) > 0.15 ? 1 : 0.35;
    if (trigger.kind === 'sign') {
      // Wooden/steel site signpost slightly behind the walking line.
      fill(g, palette.ink, x - 1, floorY - 25, 3, 25, 0.95);
      fill(g, palette.rustDark, x - 2, floorY - 3, 5, 3, 1);
      fill(g, palette.ink, x - 10, floorY - 30, 21, 11, 0.95);
      fill(g, 0x5a4a2c, x - 9, floorY - 29, 19, 9, 1);
      fill(g, COLORS.anchorFrame, x - 9, floorY - 29, 19, 1, 0.9);
      fill(g, palette.amberDim, x - 7, floorY - 26, 11, 1, 0.9);
      fill(g, palette.amberDim, x - 7, floorY - 23, 7, 1, 0.7);
      fill(g, COLORS.siteYellow, x + 5, floorY - 26, 2, 2, blink);
      fill(g, palette.rust, x - 8, floorY - 20, 3, 1, 0.7);
    } else {
      // Maintenance terminal pedestal with a softly glowing cyan screen.
      fill(g, palette.ink, x - 6, floorY - 4, 13, 4, 0.95);
      fill(g, COLORS.bossIronDark, x - 5, floorY - 3, 11, 3, 1);
      fill(g, palette.ink, x - 3, floorY - 13, 6, 10, 1);
      fill(g, COLORS.bossIron, x - 2, floorY - 12, 4, 8, 1);
      fill(g, palette.ink, x - 8, floorY - 25, 16, 13, 0.95);
      fill(g, COLORS.bossIronDark, x - 7, floorY - 24, 14, 11, 1);
      fill(g, 0x0c2a2e, x - 5, floorY - 22, 10, 6, 1);
      fill(g, palette.cyan, x - 4, floorY - 21, 6, 1, 0.45 + 0.4 * blink);
      fill(g, palette.cyan, x - 4, floorY - 19, 8, 1, 0.3 + 0.3 * blink);
      fill(g, palette.cyan, x - 4, floorY - 17, 4, 1, 0.3 + 0.3 * blink);
      fill(g, COLORS.visor, x + 3, floorY - 21, 1, 1, blink);
      fill(g, palette.ink, x + 4, floorY - 30, 1, 6, 0.9);
      fill(g, palette.amber, x + 3, floorY - 31, 3, 2, 0.5 + 0.4 * blink);
    }
  }

  /** Manager-only sliding door: locked panels part with cyan light on authentication. */
  private drawManagerDoor(
    g: Phaser.GameObjects.Graphics,
    door: ManagerDoorSpec,
    open: boolean,
    elapsed: number,
  ): void {
    const x = Math.round(door.x);
    const floorY = Math.round(door.y + PLAYER_HALF_H);
    const w = 48;
    const h = 50;
    const left = x - w / 2;
    const top = floorY - h;
    const k = open
      ? this.doorOpenedAt >= 0
        ? clamp01((this.clockSeconds - this.doorOpenedAt) / 0.4)
        : 1
      : 0;

    // Door frame / lintel.
    fill(g, palette.ink, left - 5, top - 5, w + 10, h + 5, 0.95);
    fill(g, this.theme.tileEdgeLight, left - 3, top - 3, w + 6, 2, 0.9);
    fill(g, this.theme.tileEdge, left - 3, top - 1, 2, h + 1, 0.85);
    fill(g, this.theme.tileEdge, left + w + 1, top - 1, 2, h + 1, 0.85);
    fill(g, this.theme.tileShade, left - 1, top - 1, w + 2, 2, 0.9);

    // Recessed doorway + inner light spilling out as it opens.
    fill(g, 0x061319, left, top, w, h, 1);
    if (k > 0) {
      fill(g, palette.cyan, left + 3, top + 2, w - 6, h - 2, 0.1 + 0.16 * k);
      fill(g, COLORS.paleCyan, x - 4, top + 4, 8, h - 4, 0.2 * k);
    }

    // Two sliding panels retreat toward the frame edges.
    const gap = Math.round(k * (w / 2 + 2));
    const panelH = h - 4;
    const leftW = x - gap - left;
    if (leftW > 0) {
      fill(g, 0x8ba7a8, left, top + 2, leftW, panelH, 1);
      fill(g, 0xdcebe6, left, top + 2, leftW, 1, 0.9);
      fill(g, 0x547377, left, top + 2, 2, panelH, 0.9);
      fill(g, 0x6c898c, left + 2, top + 4, Math.max(0, leftW - 4), 1, 0.55);
      if (leftW > 9) {
        const insX = left + leftW - 7;
        fill(g, 0x3f5d62, insX, top + 9, 4, panelH - 18, 0.9);
        fill(g, palette.cyan, insX + 1, top + 13, 2, 10, 0.45 + 0.25 * Math.sin(elapsed * 4));
      }
    }
    const rightStart = x + gap;
    const rightW = left + w - rightStart;
    if (rightW > 0) {
      fill(g, 0x8ba7a8, rightStart, top + 2, rightW, panelH, 1);
      fill(g, 0xdcebe6, rightStart, top + 2, rightW, 1, 0.9);
      fill(g, 0x547377, rightStart, top + 2, 2, panelH, 0.9);
      fill(g, 0x6c898c, rightStart + 2, top + 4, Math.max(0, rightW - 4), 1, 0.55);
      if (rightW > 9) {
        fill(g, 0x3f5d62, rightStart + 3, top + 9, 4, panelH - 18, 0.9);
        fill(g, palette.cyan, rightStart + 4, top + 13, 2, 10, 0.45 + 0.25 * Math.sin(elapsed * 4 + 1));
      }
    }

    // Center seam + authentication lock lamp while mostly closed.
    if (k < 0.55) {
      fill(g, palette.ink, x - 1, top + 4, 2, h - 6, 0.45);
      fill(g, palette.ink, x - 4, top + 23, 8, 9, 0.92);
      const lamp = open ? palette.cyan : Math.sin(elapsed * 5) > 0.1 ? palette.amber : 0x8a6a2f;
      fill(g, lamp, x - 3, top + 24, 6, 7, 0.95);
      fill(g, palette.ink, x - 1, top + 26, 2, 3, 0.75);
      fill(g, 0xffffff, x - 2, top + 25, 1, 1, 0.8);
    }

    // Threshold strip.
    fill(g, open ? palette.cyan : palette.amber, left + 2, floorY - 1, w - 4, 1, open ? 0.85 : 0.45);
  }

  /** Intact mossy roots / corroded gate covering a Breakable cell. */
  private drawBreakableTile(
    g: Phaser.GameObjects.Graphics,
    tx: number,
    ty: number,
    ts: number,
    elapsed: number,
  ): void {
    const grid = this.level.grid;
    const x = tx * ts;
    const y = ty * ts;
    if (isIndustrialTheme(this.stageTheme)) {
      this.drawBreakableBarricadeTile(g, tx, ty, ts, elapsed);
      return;
    }
    const up = grid.tileAt(tx, ty - 1) === TileKind.Breakable;
    const down = grid.tileAt(tx, ty + 1) === TileKind.Breakable;
    const left = grid.tileAt(tx - 1, ty) === TileKind.Breakable;
    const right = grid.tileAt(tx + 1, ty) === TileKind.Breakable;
    const seed = (tx * 7 + ty * 13) & 3;

    // Corroded plate body under the roots.
    fill(g, 0x18221d, x, y, ts, ts, 1);
    fill(g, 0x263229, x + 1, y + 1, ts - 2, ts - 2, 1);
    fill(g, 0x304035, x + 3, y + 3, ts - 6, ts - 6, 0.85);
    // Old warning stripe remnants on the plate.
    fill(g, palette.rustDark, x + 4 + seed, y + 11, 5, 2, 0.75);
    fill(g, palette.rust, x + 10 - seed, y + 11, 2, 2, 0.7);

    // Thick vines weaving across the cell.
    fill(g, palette.mossDark, x + 3, y + 1, 2, ts - 2, 0.95);
    fill(g, palette.moss, x + 4, y + 2, 1, ts - 5, 0.95);
    fill(g, palette.mossDark, x + ts - 6, y + 1, 2, ts - 2, 0.95);
    fill(g, palette.moss, x + ts - 6, y + 4, 1, ts - 6, 0.9);
    fill(g, palette.mossDark, x + 6, y + 5 + seed, ts - 12, 3, 0.9);
    fill(g, palette.moss, x + 7, y + 5 + seed, ts - 14, 1, 0.95);
    fill(g, palette.mossDark, x + 5, y + ts - 6, ts - 11, 2, 0.9);
    fill(g, palette.moss, x + 6, y + ts - 6, ts - 14, 1, 0.85);

    // Cracks read as "hit me".
    fill(g, palette.ink, x + 7, y + 2, 2, 1, 0.6);
    fill(g, palette.ink, x + 8, y + 3, 1, 3, 0.55);
    fill(g, palette.ink, x + 11, y + 9, 1, 3, 0.55);
    fill(g, palette.ink, x + 9, y + 11, 2, 1, 0.55);

    // Leaf highlights with a tiny sway.
    const sway = Math.sin(elapsed * 2.4 + tx * 1.3 + ty) > 0.2 ? 1 : 0;
    fill(g, palette.mossLight, x + 5 + sway, y + 4, 2, 1, 0.9);
    fill(g, palette.leaf, x + 9 - sway, y + 8, 1, 2, 0.85);
    fill(g, palette.mossLight, x + 2, y + 10, 1, 2, 0.8);

    // Framing: lit top/left outer edges, dark bottom/right outer edges.
    if (!up) {
      fill(g, 0x5d7c62, x, y, ts, 1, 0.95);
      fill(g, 0x3f5945, x, y + 1, ts, 1, 0.9);
    }
    if (!down) fill(g, 0x0e1511, x, y + ts - 1, ts, 1, 0.95);
    if (!left) fill(g, 0x415d49, x, y, 1, ts, 0.95);
    if (!right) fill(g, 0x0e1511, x + ts - 1, y, 1, ts, 0.95);
  }

  /** Corrugated construction barricade / rusted plate covering a Breakable cell. */
  private drawBreakableBarricadeTile(
    g: Phaser.GameObjects.Graphics,
    tx: number,
    ty: number,
    ts: number,
    elapsed: number,
  ): void {
    const grid = this.level.grid;
    const x = tx * ts;
    const y = ty * ts;
    const up = grid.tileAt(tx, ty - 1) === TileKind.Breakable;
    const down = grid.tileAt(tx, ty + 1) === TileKind.Breakable;
    const left = grid.tileAt(tx - 1, ty) === TileKind.Breakable;
    const right = grid.tileAt(tx + 1, ty) === TileKind.Breakable;
    const seed = (tx * 5 + ty * 11) & 3;

    // Dark steel backing + corrugated sheet ridges.
    fill(g, palette.ink, x, y, ts, ts, 0.95);
    fill(g, 0x343d44, x + 1, y + 1, ts - 2, ts - 2, 1);
    fill(g, 0x48545b, x + 2, y + 2, ts - 4, ts - 4, 1);
    for (let i = 0; i < 4; i += 1) {
      const rx = x + 3 + i * 3;
      fill(g, 0x596970, rx, y + 2, 1, ts - 4, 0.85);
      fill(g, 0x2a3338, rx + 1, y + 2, 1, ts - 4, 0.8);
    }
    // Rust bloom + mended plate patch.
    fill(g, palette.rustDark, x + 2 + seed, y + ts - 7, 6, 4, 0.9);
    fill(g, palette.rust, x + 3 + seed, y + ts - 7, 3, 1, 0.9);
    fill(g, palette.rust, x + ts - 6, y + 3, 3, 2, 0.8);
    fill(g, 0x263035, x + 5, y + 4 + (seed & 1), 5, 4, 0.9);
    // Hazard stripe edges: yellow/ink ticks read as a breakable site gate.
    const blink = Math.sin(elapsed * 3 + tx * 1.7 + ty) > 0.3 ? 1 : 0.7;
    if (!left) {
      for (let i = 0; i < 4; i += 1) {
        fill(g, COLORS.siteYellow, x, y + 1 + i * 4, 2, 2, 0.85 * blink);
        fill(g, palette.ink, x, y + 3 + i * 4, 2, 2, 0.9);
      }
    }
    if (!right) {
      for (let i = 0; i < 4; i += 1) {
        const yy = y + 1 + i * 4;
        const on = ((Math.floor(elapsed * 2.5) + i + seed) & 1) === 0;
        fill(g, on ? COLORS.siteYellow : 0x7a6226, x + ts - 2, yy, 2, 2, 0.8);
        fill(g, palette.ink, x + ts - 2, yy + 2, 2, 2, 0.9);
      }
    }
    if (!up) {
      fill(g, 0x7c8b8f, x, y, ts, 1, 0.95);
      fill(g, COLORS.siteYellowHot, x + 2, y, 3, 1, 0.8);
      fill(g, COLORS.siteYellowHot, x + ts - 5, y, 3, 1, 0.8);
    }
    if (!down) fill(g, 0x141b1f, x, y + ts - 1, ts, 1, 0.95);
  }

  // --- Combat effects (forwarded to CombatFx) -------------------------------

  /** Damage popup, sparks and status text for a player hit event. */
  spawnHitEffect(event: Extract<SimEvent, { type: 'hit' }>): void {
    this.fx.spawnHitEffect(event);
  }

  /** Pixel burst when a spore projectile breaks. */
  spawnProjectileBurst(x: number, y: number, hitPlayer: boolean): void {
    this.fx.spawnProjectileBurst(x, y, hitPlayer);
  }

  /** Boss wall-charge crash / slam landing: sparks, dust puffs and debris. */
  spawnBossImpact(kind: 'chargeWall' | 'slamLand', x: number, y: number): void {
    this.fx.spawnBossImpact(kind, x, y);
  }

  /** Large explosion sparks + flash when the boss is defeated. */
  spawnBossDefeated(x: number, y: number): void {
    this.fx.spawnBossDefeated(x, y);
  }

  /** Moss/rust debris burst when a breakable root or gate shatters. */
  spawnObstacleBreak(x: number, y: number): void {
    this.fx.spawnObstacleBreak(x, y);
  }

  // --- World rendering -------------------------------------------------------

  private advanceClock(): void {
    const now = this.scene.time.now;
    const dt = Math.min(0.05, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.frameDt = dt;
    this.clockSeconds += dt;
  }

  /** Redraw world-space dynamic elements and refresh the HUD. */
  drawWorld(
    s: Readonly<PlayerSnapshot>,
    enemies: readonly EnemyEntity[],
    projectiles: readonly ProjectileSnapshot[],
    boss: BossEntity | null,
    position: { x: number; y: number },
    elapsed: number,
  ): void {
    this.advanceClock();
    this.lastProjectiles = projectiles;
    const g = this.dynamic;
    g.clear();

    const grid = this.level.grid;
    const anchorPulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);
    const px = Math.round(position.x);
    const py = Math.round(position.y);

    // Hook availability: swap the bottom hint line, flash anchors on pickup.
    const prevHasHook = this.lastHasHook;
    if (prevHasHook !== s.hasHook) {
      this.lastHasHook = s.hasHook;
      this.bottomHintText.setText(s.hasHook ? BOTTOM_HINT : BOTTOM_HINT_NO_HOOK);
      if (s.hasHook && prevHasHook === false) this.hookLitAt = this.clockSeconds;
      if (!s.hasHook) this.hookLitAt = -1;
    }
    this.syncObjective(s);

    // Lit anchor cores pulse; the targeted anchor gets a marked ring. Before
    // the hook is collected the static dark anchor frames simply stay off.
    if (s.hasHook) {
      const litAge = this.hookLitAt >= 0 ? this.clockSeconds - this.hookLitAt : Infinity;
      const activationFlash = litAge >= 0 && litAge < 0.9 ? 1 - litAge / 0.9 : 0;
      for (const anchor of grid.anchors) {
        this.drawAnchorActive(g, anchor.tx, anchor.ty, grid.tileSize, anchorPulse, activationFlash);
        const targeted = s.target?.kind === 'anchor' && s.target.tx === anchor.tx && s.target.ty === anchor.ty;
        if (targeted) {
          g.fillStyle(palette.cyan, 0.75);
          g.fillRect(anchor.x - 10, anchor.y, 3, 1);
          g.fillRect(anchor.x + 7, anchor.y, 3, 1);
          g.fillRect(anchor.x, anchor.y - 10, 1, 3);
          g.fillRect(anchor.x, anchor.y + 7, 1, 3);
        }
      }
    }

    // Goal beacon pulse (dimmed while a boss still blocks the goal).
    const goal = this.level.goalTile;
    const goalPulse = 0.5 + 0.5 * Math.sin(elapsed * 3.4);
    const goalLocked = boss !== null && boss.alive;
    const goalK = goalLocked ? 0.3 : 1;
    g.fillStyle(COLORS.goalCore, (0.16 + 0.2 * goalPulse) * goalK);
    g.fillRect(goal.x - 7, goal.y - 7, 14, 14);
    g.fillStyle(COLORS.goalGlow, (0.55 + 0.4 * goalPulse) * goalK);
    g.fillRect(goal.x - 2, goal.y - 2, 4, 4);
    g.fillStyle(COLORS.goalGlow, (0.5 + 0.3 * goalPulse) * goalK);
    g.fillRect(goal.x - 12, goal.y, 3, 1);
    g.fillRect(goal.x + 9, goal.y, 3, 1);
    g.fillRect(goal.x, goal.y - 12, 1, 3);
    g.fillRect(goal.x, goal.y + 9, 1, 3);

    // Checkpoint beacons.
    for (let i = 0; i < this.level.checkpoints.length; i += 1) {
      const cp = this.level.checkpoints[i]!;
      const groundTop = cp.y + PLAYER_HALF_H;
      const active = i <= s.checkpointIndex;
      const current = i === s.checkpointIndex;
      const poleColor = active ? palette.cyan : COLORS.checkpointOff;
      const lamp = active ? COLORS.visor : COLORS.checkpointOffCore;
      g.fillStyle(palette.ink, 0.9);
      g.fillRect(cp.x - 4, groundTop - 1, 8, 1);
      g.fillStyle(poleColor, 1);
      g.fillRect(cp.x - 1, groundTop - 12, 2, 11);
      g.fillStyle(palette.ink, 1);
      g.fillRect(cp.x - 3, groundTop - 18, 6, 6);
      g.fillStyle(lamp, active ? 1 : 0.75);
      g.fillRect(cp.x - 2, groundTop - 17, 4, 4);
      g.fillStyle(active ? 0xffffff : COLORS.checkpointOff, active ? 0.9 : 0.6);
      g.fillRect(cp.x - 1, groundTop - 16, 1, 1);
      if (current) {
        g.fillStyle(palette.cyan, 0.25 + 0.35 * anchorPulse);
        g.fillRect(cp.x - 5, groundTop - 20, 10, 1);
        g.fillRect(cp.x - 5, groundTop - 13, 10, 1);
      }
    }

    // Hook-less opening set dressing: wrecked maintenance robot with the
    // fallen hook part, plus intact mossy root barriers (until attacked).
    const pickup = this.level.hookPickup;
    if (pickup) {
      this.drawRobotWreck(g, pickup.x, pickup.y + PLAYER_HALF_H, elapsed);
      if (!s.hasHook) this.drawHookPart(g, pickup.x, pickup.y, elapsed);
    }
    if (this.level.lore) {
      for (const trigger of this.level.lore) {
        this.drawLoreProp(g, trigger, elapsed);
      }
    }
    const doorSpec = this.level.managerDoor;
    if (doorSpec) {
      if (this.lastDoorOpen !== s.authDoorOpen) {
        this.lastDoorOpen = s.authDoorOpen;
        if (s.authDoorOpen) {
          this.doorOpenedAt = this.clockSeconds;
          this.managerDoorLabel?.setColor(css(palette.cyan));
        }
      }
      if (!s.authDoorOpen) this.doorOpenedAt = -1;
      this.drawManagerDoor(g, doorSpec, s.authDoorOpen, elapsed);
    }
    for (const tile of this.breakableTiles) {
      if (grid.tileAt(tile.tx, tile.ty) === TileKind.Breakable) {
        this.drawBreakableTile(g, tile.tx, tile.ty, grid.tileSize, elapsed);
      }
    }

    // Enemies, boss, projectiles, then the player and their slash arcs.
    this.drawEnemies(g, enemies);
    if (boss) this.drawBoss(g, boss);
    this.drawProjectiles(g, projectiles);

    // Aim preview: dotted line + reticle at the snapped hook point.
    if (!s.rope.attached && s.target && !s.finished) {
      const tx = Math.round(s.target.x);
      const ty = Math.round(s.target.y);
      const color =
        s.target.kind === 'anchor'
          ? palette.cyan
          : s.target.kind === 'enemy'
            ? COLORS.enemyAccent
            : COLORS.anchorCore;
      const dx = tx - px;
      const dy = ty - py;
      const dist = Math.hypot(dx, dy);
      if (dist > 8) {
        const ux = dx / dist;
        const uy = dy / dist;
        g.fillStyle(color, 0.36);
        for (let d = 9; d < dist - 5; d += 6) {
          g.fillRect(Math.round(px + ux * d), Math.round(py + uy * d), 1, 1);
        }
      }
      const blink = 0.65 + 0.35 * Math.sin(elapsed * 8);
      g.fillStyle(color, blink);
      g.fillRect(tx - 6, ty, 3, 1);
      g.fillRect(tx + 4, ty, 3, 1);
      g.fillRect(tx, ty - 6, 1, 3);
      g.fillRect(tx, ty + 4, 1, 3);
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(tx, ty, 1, 1);
      if (s.target.kind === 'anchor' || s.target.kind === 'enemy') {
        g.fillStyle(color, blink * 0.85);
        g.fillRect(tx - 3, ty - 3, 2, 1);
        g.fillRect(tx + 2, ty - 3, 2, 1);
        g.fillRect(tx - 3, ty + 3, 2, 1);
        g.fillRect(tx + 2, ty + 3, 2, 1);
      }
      if (s.target.kind === 'enemy') {
        // Inner lock-on bracket pixels for enemy hooks.
        g.fillStyle(color, blink * 0.7);
        g.fillRect(tx - 2, ty - 2, 1, 1);
        g.fillRect(tx + 2, ty - 2, 1, 1);
        g.fillRect(tx - 2, ty + 2, 1, 1);
        g.fillRect(tx + 2, ty + 2, 1, 1);
      }
    }

    // Rope.
    if (s.rope.attached) {
      const handX = px + s.facing * 3;
      const handY = py - 4;
      const ax = Math.round(s.rope.anchorX);
      const ay = Math.round(s.rope.anchorY);
      const direct = Math.hypot(ax - handX, ay - handY);
      const slack = Math.max(0, s.rope.length - direct);
      const midX = Math.round((handX + ax) / 2);
      const midY = Math.round((handY + ay) / 2 + Math.min(10, slack * 0.4));
      g.lineStyle(3, 0x070d0f, 0.8);
      g.lineBetween(handX, handY, midX, midY);
      g.lineBetween(midX, midY, ax, ay);
      g.lineStyle(1, COLORS.rope, 1);
      g.lineBetween(handX, handY, midX, midY);
      g.lineBetween(midX, midY, ax, ay);
      // Hook head at the anchor: a small diamond that leaves the surface readable.
      const hookColor =
        s.rope.targetKind === 'anchor'
          ? palette.cyan
          : s.rope.targetKind === 'enemy'
            ? COLORS.enemyAccent
            : COLORS.anchorCore;
      g.fillStyle(palette.ink, 0.92);
      g.fillRect(ax - 3, ay - 1, 7, 3);
      g.fillRect(ax - 1, ay - 3, 3, 7);
      g.fillStyle(hookColor, 1);
      g.fillRect(ax - 2, ay - 1, 5, 3);
      g.fillRect(ax - 1, ay - 2, 3, 5);
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(ax, ay, 1, 1);
      if (s.rope.targetKind === 'enemy') {
        g.fillStyle(COLORS.enemyAccent, 0.7);
        g.fillRect(ax - 5, ay - 5, 2, 1);
        g.fillRect(ax + 4, ay - 5, 2, 1);
        g.fillRect(ax - 5, ay + 5, 2, 1);
        g.fillRect(ax + 4, ay + 5, 2, 1);
      }
      // Small hand pixel toward the rope.
      g.fillStyle(COLORS.rope, 1);
      g.fillRect(handX, handY, 2, 2);
    }

    this.drawPlayer(g, s, px, py);

    this.timerText.setText(`${this.timerPrefix}${formatRunTime(elapsed)}`);
    this.drawHud(s, boss);

    // Transient sparks and popups sit above the world layer (depth 25/26).
    this.fx.update(this.frameDt);
  }

  // --- HUD -------------------------------------------------------------------

  private layoutHearts(count: number): void {
    const pad = 4;
    const leftLimit = this.timerRight + pad;
    const rightLimit = this.hintLeft - pad;
    for (const gap of [2, 1]) {
      const total = count * HEART_W + (count - 1) * gap;
      const half = total / 2;
      const minCenter = leftLimit + half;
      const maxCenter = rightLimit - half;
      if (minCenter <= maxCenter) {
        // Hug the timer with a small gap so the hearts never crowd the system hint.
        const preferred = minCenter + 4;
        const cx = Math.min(Math.max(preferred, minCenter), maxCenter);
        this.heartCenterX = Math.round(cx);
        this.heartGap = gap;
        return;
      }
    }
    this.heartCenterX = Math.round(GAME_WIDTH / 2);
    this.heartGap = 1;
  }

  private drawHud(s: Readonly<PlayerSnapshot>, boss: Readonly<BossEntity> | null): void {
    const g = this.hudGfx;
    g.clear();
    const clock = this.clockSeconds;

    // --- Hearts -------------------------------------------------------------
    const maxHp = heartCount(s.maxHp);
    if (this.heartLayoutFor !== maxHp) {
      this.heartLayoutFor = maxHp;
      this.layoutHearts(maxHp);
    }
    const gap = this.heartGap;
    const total = maxHp * HEART_W + (maxHp - 1) * gap;
    let hx = this.heartCenterX - Math.floor(total / 2);
    const hy = 5;
    const hp = Math.max(0, Math.min(maxHp, Math.round(s.hp)));
    const critical = hp > 0 && hp <= 1 && maxHp > 1;
    const criticalPulse = Math.sin(clock * 12) > 0;
    for (let i = 0; i < maxHp; i += 1) {
      const full = i < hp;
      const fullColor = critical && criticalPulse ? palette.amber : palette.danger;
      for (let row = 0; row < HEART_H; row += 1) {
        const line = HEART_PATTERN[row]!;
        for (let col = 0; col < HEART_W; col += 1) {
          if (line[col] !== '#') continue;
          fill(g, full ? fullColor : COLORS.emptyHeart, hx + col, hy + row, 1, 1, 1);
        }
      }
      if (full) {
        fill(g, 0xffc2b3, hx + 1, hy + 1, 1, 1, 0.95);
        fill(g, 0xffc2b3, hx + 1, hy + 2, 1, 1, 0.55);
        fill(g, 0x9c3b32, hx + 3, hy + 4, 2, 1, 0.55);
      } else {
        fill(g, COLORS.emptyHeartRim, hx + 1, hy + 1, 1, 1, 0.7);
      }
      hx += HEART_W + gap;
    }

    // --- Momentum-ready chip (below the top bar, right aligned) -------------
    const ready = s.momentum.ready && s.state !== 'dead';
    this.momentumText.setVisible(ready);
    if (ready) {
      const bonus = Math.max(0, Math.round(s.momentum.bonus));
      const label = `MOMENTUM +${bonus}`;
      if (this.momentumText.text !== label) this.momentumText.setText(label);
      const w = Math.ceil(this.momentumText.width) + 10;
      const x = GAME_WIDTH - 8 - w;
      const y = 21;
      const h = 19;
      this.momentumText.setPosition(x + 5, y + 2);
      fill(g, palette.ink, x, y, w, h, 0.88);
      const frac = clamp01(s.momentum.timeLeft / MOMENTUM_WINDOW);
      const urgent = frac < 0.3 && Math.sin(clock * 26) > 0;
      const border = urgent ? 0xffffff : palette.cyan;
      fill(g, border, x, y, w, 1, 0.85);
      fill(g, border, x, y + h - 1, w, 1, 0.85);
      fill(g, border, x, y, 1, h, 0.85);
      fill(g, border, x + w - 1, y, 1, h, 0.85);
      fill(g, 0x123236, x + 1, y + 15, w - 2, 2, 1);
      const fillW = Math.round((w - 2) * frac);
      if (fillW > 0) fill(g, palette.cyan, x + 1, y + 15, fillW, 2, 1);
    }

    // --- Boss bar (bottom center, just above the controls hint) -------------
    const showBoss = boss !== null && (boss.alive || boss.stateTimer > 0);
    this.bossHpText.setVisible(showBoss);
    this.bossNameText.setVisible(showBoss);
    this.bossPhaseText.setVisible(showBoss && boss !== null && boss.phase === 2);
    if (boss && showBoss) {
      this.drawBossBar(g, boss, clock);
    } else {
      this.bossUiKey = '';
    }
  }

  private drawBossBar(
    g: Phaser.GameObjects.Graphics,
    boss: Readonly<BossEntity>,
    clock: number,
  ): void {
    const bx = BOSS_BAR_X;
    const by = BOSS_BAR_Y;
    const bw = BOSS_BAR_W;
    const bh = BOSS_BAR_H;
    const phase2 = boss.phase === 2;
    const broken = boss.guardBrokenTimer > 0;
    const flash = boss.hurtFlash > 0;
    const ratio = clamp01(boss.hp / Math.max(1, boss.maxHp));
    const fillW = ratio > 0 ? Math.max(1, Math.round(bw * ratio)) : 0;

    // Labels: update text/colors only when the displayed state changes.
    const uiKey = `${Math.ceil(boss.hp)}/${boss.maxHp}|${boss.phase}|${boss.kind}|${boss.alive ? 1 : 0}`;
    if (this.bossUiKey !== uiKey) {
      this.bossUiKey = uiKey;
      this.bossHpText.setText(`${Math.ceil(boss.hp)}/${boss.maxHp}`);
      this.bossHpText.setColor(css(phase2 ? COLORS.bossRedHot : palette.paperDim));
      this.bossNameText
        .setText(getBossDisplayName(boss.kind))
        .setColor(css(!boss.alive ? palette.paperMuted : phase2 ? COLORS.bossRedHot : palette.paper));
    }

    // Dark backing + phase-colored frame with end caps.
    fill(g, palette.ink, bx - 4, by - 3, bw + 8, bh + 6, 0.9);
    const frame = phase2 ? COLORS.bossEmber : palette.amberDim;
    fill(g, frame, bx - 2, by - 1, bw + 4, 1, 0.95);
    fill(g, frame, bx - 2, by + bh, bw + 4, 1, 0.95);
    fill(g, frame, bx - 2, by, 1, bh, 0.95);
    fill(g, frame, bx + bw + 1, by, 1, bh, 0.95);
    const cap = phase2 ? palette.danger : palette.amber;
    fill(g, cap, bx - 4, by + 1, 2, bh - 2, 0.9);
    fill(g, cap, bx + bw + 2, by + 1, 2, bh - 2, 0.9);

    // Track.
    fill(g, 0x1a1416, bx, by, bw, bh, 1);
    fill(g, 0x2a2022, bx, by + 1, bw, bh - 2, 0.7);

    if (fillW > 0) {
      if (broken) {
        // Guard-broken: dimmed cyan hazard-stripe pattern.
        const pulse = 0.65 + 0.25 * Math.sin(clock * 14);
        fill(g, 0x123236, bx, by, fillW, bh, 1);
        for (let x = 0; x < fillW; x += 2) {
          if (((x >> 1) & 1) === 0) {
            fill(g, palette.cyan, bx + x, by, Math.min(2, fillW - x), bh, 0.25 + 0.5 * pulse);
          }
        }
        fill(g, palette.cyan, bx, by, fillW, 1, 0.3 + 0.45 * pulse);
        fill(g, palette.cyan, bx, by + bh - 1, fillW, 1, 0.25 + 0.3 * pulse);
      } else {
        const main = phase2 ? COLORS.bossRed : palette.amber;
        const hi = phase2 ? COLORS.bossRedHot : COLORS.paleAmber;
        const lo = phase2 ? 0xa8352c : palette.amberDim;
        fill(g, lo, bx, by, fillW, bh, 1);
        fill(g, main, bx, by, fillW, bh - 1, 1);
        fill(g, hi, bx, by, fillW, 1, 0.8);
        if (phase2 && fillW > 3) {
          fill(g, 0xfff1e0, bx + fillW - 2, by, 2, bh, 0.55 + 0.35 * Math.sin(clock * 16));
        }
      }
      if (flash) {
        fill(g, 0xffffff, bx, by, fillW, bh, 0.45 + 0.25 * Math.sin(clock * 40));
      }
    }

    // Phase-threshold tick at 50%.
    const tickX = bx + Math.round(bw * 0.5);
    fill(g, palette.ink, tickX, by - 2, 1, bh + 4, 0.95);
    fill(g, phase2 ? COLORS.bossEmber : palette.paperDim, tickX - 1, by - 3, 3, 1, 0.95);
    fill(g, phase2 ? COLORS.bossEmber : palette.paperDim, tickX - 1, by + bh + 2, 3, 1, 0.95);

    if (flash) {
      fill(g, 0xffffff, bx - 3, by - 2, bw + 6, 1, 0.5);
      fill(g, 0xffffff, bx - 3, by + bh + 1, bw + 6, 1, 0.5);
    }
  }

  // --- Debug overlay ---------------------------------------------------------

  private debugEnemyColor(e: Readonly<EnemyEntity>): number {
    if (e.state === 'staggered') return palette.cyan;
    if (e.state === 'hurt') return 0xffffff;
    if (e.state === 'windup' || e.state === 'lunge') return COLORS.enemyAccent;
    if (e.guarded && e.guardBrokenTimer > 0) return palette.cyan;
    if (e.type === 'crawler') return palette.amber;
    if (e.type === 'turret') return palette.paperDim;
    if (e.type === 'drone') return palette.cyan;
    return palette.leaf;
  }

  drawDebug(
    visible: boolean,
    s: Readonly<PlayerSnapshot>,
    enemies: readonly EnemyEntity[],
    boss: BossEntity | null,
    position: { x: number; y: number },
    fps: number,
    steps: number,
  ): void {
    this.debugGfx.setVisible(visible);
    this.debugBg.setVisible(visible);
    this.debugText.setVisible(visible);
    this.debugGfx.clear();
    this.debugBg.clear();
    if (!visible) return;

    this.layoutDebugPosition();

    const g = this.debugGfx;
    const px = Math.round(position.x);
    const py = Math.round(position.y);

    // Player AABB and velocity vector.
    g.lineStyle(1, COLORS.debugBox, 0.95);
    g.strokeRect(px - PLAYER_HALF_W + 0.5, py - PLAYER_HALF_H + 0.5, PLAYER_HALF_W * 2, PLAYER_HALF_H * 2);
    g.lineStyle(1, palette.cyan, 0.9);
    g.lineBetween(px, py, Math.round(px + s.vx * 0.12), Math.round(py + s.vy * 0.12));

    // Rope reach circle and target tile.
    if (s.rope.attached) {
      g.lineStyle(1, COLORS.anchorCore, 0.35);
      g.strokeCircle(s.rope.anchorX, s.rope.anchorY, s.rope.length);
      g.fillStyle(COLORS.anchorCore, 1);
      g.fillRect(Math.round(s.rope.anchorX) - 1, Math.round(s.rope.anchorY) - 1, 3, 3);
    }
    if (s.target) {
      g.lineStyle(1, COLORS.anchorCore, 0.45);
      g.lineBetween(px, py, Math.round(s.target.x), Math.round(s.target.y));
      g.lineStyle(1, palette.cyan, 0.85);
      g.strokeRect(s.target.tx * TILE_SIZE - 0.5, s.target.ty * TILE_SIZE - 0.5, TILE_SIZE + 1, TILE_SIZE + 1);
    }

    // Player attack hitbox (active phase).
    const hb = s.attack.hitbox;
    if (hb) {
      g.fillStyle(COLORS.hitRed, 0.16);
      g.fillRect(hb.x - hb.halfW, hb.y - hb.halfH, hb.halfW * 2, hb.halfH * 2);
      g.lineStyle(1, COLORS.hitRed, 0.95);
      g.strokeRect(hb.x - hb.halfW + 0.5, hb.y - hb.halfH + 0.5, hb.halfW * 2, hb.halfH * 2);
    }

    // Enemy hurtboxes with type/state colors.
    for (const e of enemies) {
      if (!e.alive) {
        g.lineStyle(1, palette.paperMuted, 0.4);
        g.strokeRect(e.x - e.halfW + 0.5, e.y - e.halfH + 0.5, e.halfW * 2, e.halfH * 2);
        continue;
      }
      const color = this.debugEnemyColor(e);
      g.lineStyle(1, color, 0.9);
      g.strokeRect(e.x - e.halfW + 0.5, e.y - e.halfH + 0.5, e.halfW * 2, e.halfH * 2);
      g.fillStyle(color, 0.95);
      g.fillRect(Math.round(e.x) - 1, Math.round(e.y) - 1, 2, 2);
      const faceX = Math.round(e.x + e.facing * (e.halfW + 2));
      g.fillRect(faceX - 1, Math.round(e.y) - 1, 2, 2);
      if (e.guarded && e.guardBrokenTimer > 0) {
        g.lineStyle(1, palette.cyan, 0.85);
        g.lineBetween(Math.round(e.x) - 3, Math.round(e.y) - 3, Math.round(e.x) + 3, Math.round(e.y) + 3);
        g.lineBetween(Math.round(e.x) + 3, Math.round(e.y) - 3, Math.round(e.x) - 3, Math.round(e.y) + 3);
      }
    }

    // Boss AABB, facing marker, guard-break cross and active charge hitbox.
    if (boss) {
      const windingUp =
        boss.state === 'windupVolley' || boss.state === 'windupCharge' || boss.state === 'windupSlam';
      const bColor = !boss.alive
        ? palette.paperMuted
        : boss.invulnTimer > 0
          ? COLORS.paleCyan
          : boss.state === 'staggered' || boss.state === 'chargeStun' || boss.guardBrokenTimer > 0
            ? palette.cyan
            : boss.state === 'charge'
              ? COLORS.hitRed
              : windingUp
                ? COLORS.enemyAccent
                : boss.phase === 2
                  ? COLORS.bossEmber
                  : palette.amber;
      g.lineStyle(1, bColor, boss.alive ? 0.95 : 0.45);
      g.strokeRect(
        boss.x - boss.halfW + 0.5,
        boss.y - boss.halfH + 0.5,
        boss.halfW * 2,
        boss.halfH * 2,
      );
      if (boss.alive) {
        g.fillStyle(bColor, 0.95);
        g.fillRect(Math.round(boss.x) - 1, Math.round(boss.y) - 1, 3, 3);
        const faceX = Math.round(boss.x + boss.facing * (boss.halfW + 3));
        g.fillRect(faceX - 1, Math.round(boss.y) - 2, 2, 4);
        if (boss.guardBrokenTimer > 0) {
          g.lineStyle(1, palette.cyan, 0.9);
          g.lineBetween(boss.x - 5, boss.y - 5, boss.x + 5, boss.y + 5);
          g.lineBetween(boss.x + 5, boss.y - 5, boss.x - 5, boss.y + 5);
        }
        if (boss.state === 'charge') {
          const chx = boss.x + boss.facing * BOSS_CHARGE_HITBOX_OFFSET_X;
          const chw = boss.halfW + BOSS_CHARGE_HITBOX_EXTRA_HALF_W;
          g.fillStyle(COLORS.hitRed, 0.12);
          g.fillRect(chx - chw, boss.y - boss.halfH, chw * 2, boss.halfH * 2);
          g.lineStyle(1, COLORS.hitRed, 0.95);
          g.strokeRect(chx - chw + 0.5, boss.y - boss.halfH + 0.5, chw * 2, boss.halfH * 2);
        }
      }
    }

    // Projectile outlines + velocity ticks (shockwaves use a wide ground box).
    for (const p of this.lastProjectiles) {
      if (p.kind === 'shockwave') {
        g.lineStyle(1, COLORS.bossEmber, 0.9);
        g.strokeRect(p.x - 9.5, p.y - 6.5, 19, 13);
        g.lineStyle(1, palette.amber, 0.5);
        g.lineBetween(p.x, p.y, Math.round(p.x + p.vx * 0.12), Math.round(p.y + p.vy * 0.12));
      } else {
        g.lineStyle(1, p.kind === 'bolt' ? palette.cyan : palette.leaf, 0.85);
        g.strokeCircle(p.x, p.y, p.radius + 0.5);
        g.lineStyle(1, palette.amber, 0.45);
        g.lineBetween(p.x, p.y, Math.round(p.x + p.vx * 0.12), Math.round(p.y + p.vy * 0.12));
      }
    }

    // Checkpoint + lore trigger boxes.
    g.lineStyle(1, palette.cyan, 0.35);
    for (const cp of this.level.checkpoints) {
      g.strokeRect(cp.x - 6 + 0.5, cp.y - 12 + 0.5, 12, 24);
    }
    if (this.level.lore) {
      for (const trigger of this.level.lore) {
        g.lineStyle(1, trigger.kind === 'log' ? palette.cyan : palette.amber, 0.45);
        g.strokeRect(trigger.x - 24 + 0.5, trigger.y - 24 + 0.5, 48, 48);
      }
    }

    // --- Text readout -------------------------------------------------------
    const targetLabel = s.target
      ? s.target.kind === 'enemy'
        ? `enemy#${s.target.enemyId ?? '?'}`
        : s.target.kind
      : 'none';
    const targetText = s.target
      ? `${targetLabel} d${s.target.distance.toFixed(0)} @${s.target.tx},${s.target.ty}`
      : 'none';
    const ropeTarget =
      s.rope.targetKind === 'enemy' && s.rope.enemyId !== null
        ? `enemy#${s.rope.enemyId}`
        : (s.rope.targetKind ?? '?');
    const ropeText = s.rope.attached
      ? `${ropeTarget} len ${s.rope.length.toFixed(0)}${s.rope.taut ? ' taut' : ''}`
      : 'off';
    const atk = s.attack;
    const atkStep = atk.step === 0 ? '-' : String(atk.step);
    const lines = [
      `state ${s.state}  gnd ${s.grounded ? 'Y' : 'N'}  face ${s.facing > 0 ? 'R' : 'L'}`,
      `pos ${s.x.toFixed(1)}, ${s.y.toFixed(1)}`,
      `vel ${s.vx.toFixed(1)}, ${s.vy.toFixed(1)}  spd ${Math.hypot(s.vx, s.vy).toFixed(0)}`,
      `coyote ${s.coyote.toFixed(2)} buf ${s.jumpBuffer.toFixed(2)} airDash ${s.airDashAvailable ? 'Y' : 'N'}  hook ${s.hasHook ? 'Y' : 'N'}`,
      `dash cd ${s.dashCooldown.toFixed(2)} left ${s.dashTimeLeft.toFixed(2)}`,
      `rope ${ropeText}`,
      `target ${targetText}`,
      `cp ${s.checkpointIndex}  time ${s.elapsed.toFixed(2)}  steps ${steps}  fps ${fps.toFixed(0)}`,
      `hp ${s.hp}/${s.maxHp} inv ${s.invuln.toFixed(2)} hurt ${s.hurtTimer.toFixed(2)} dead ${s.deadTimer.toFixed(2)}`,
      `atk ${atkStep} ${atk.phase} ${atk.timer.toFixed(2)}/${atk.total.toFixed(2)}${atk.momentum ? ' MOM' : ''}  hs ${s.hitstop.toFixed(3)}`,
      `mom ${s.momentum.ready ? 'READY' : 'off'} spd ${s.momentum.speed.toFixed(0)} left ${s.momentum.timeLeft.toFixed(2)} bonus +${s.momentum.bonus}`,
    ];
    if (boss) {
      lines.push(`boss ${boss.state} ${boss.hp}/${boss.maxHp} p${boss.phase} pat ${boss.patternIndex}`);
      lines.push(
        `boss inv ${boss.invulnTimer.toFixed(2)} gb ${boss.guardBrokenTimer.toFixed(2)} cd ${boss.actionCooldown.toFixed(2)} st ${boss.stateTimer.toFixed(2)}`,
      );
    }
    const shown = Math.min(enemies.length, MAX_DEBUG_ENEMIES);
    for (let i = 0; i < shown; i += 1) {
      const e = enemies[i]!;
      const dist = Math.hypot(e.x - px, e.y - py);
      lines.push(
        `e${e.id} ${e.type} ${e.hp}/${e.maxHp} ${e.state} ${Math.round(e.x)},${Math.round(e.y)} d${Math.round(dist)}${e.guardBrokenTimer > 0 ? ' GB' : ''}`,
      );
    }
    if (enemies.length > shown) lines.push(`... +${enemies.length - shown} more`);

    this.debugText.setText(lines.join('\n'));
    const x = 4;
    const y = this.debugText.y - 4;
    const width = Math.ceil(this.debugText.width) + 10;
    const height = Math.ceil(this.debugText.height) + 8;
    this.debugBg.fillStyle(palette.ink, 0.82);
    this.debugBg.fillRect(x, y, width, height);
    this.debugBg.fillStyle(palette.mossDark, 1);
    this.debugBg.fillRect(x, y, width, 1);
    this.debugBg.fillRect(x, y + height - 1, width, 1);
    this.debugBg.fillRect(x, y, 1, height);
    this.debugBg.fillRect(x + width - 1, y, 1, height);
  }

  // --- Enemies ----------------------------------------------------------------

  private drawEnemies(g: Phaser.GameObjects.Graphics, enemies: readonly EnemyEntity[]): void {
    const seen = new Set<number>();
    for (const e of enemies) {
      seen.add(e.id);
      if (e.alive) {
        this.enemyDeathAt.delete(e.id);
      } else if (!this.enemyDeathAt.has(e.id)) {
        this.enemyDeathAt.set(e.id, this.clockSeconds);
      }
    }
    // Drop records for enemies that no longer exist (e.g. after a reset).
    for (const id of this.enemyDeathAt.keys()) {
      if (!seen.has(id)) this.enemyDeathAt.delete(id);
    }

    for (const e of enemies) {
      const ex = Math.round(e.x);
      const ey = Math.round(e.y);
      if (!e.alive) {
        const deadAt = this.enemyDeathAt.get(e.id) ?? this.clockSeconds;
        const t = this.clockSeconds - deadAt;
        if (t > 0.55) continue;
        const k = clamp01(t / 0.55);
        const alpha = Math.max(0, 1 - k * k) * 0.95;
        this.drawEnemyDead(g, e, ex, ey, k, alpha);
        continue;
      }

      switch (e.type) {
        case 'crawler':
          this.drawCrawler(g, e, ex, ey);
          break;
        case 'turret':
          this.drawTurret(g, e, ex, ey);
          break;
        case 'moth':
          this.drawMoth(g, e, ex, ey);
          break;
        case 'drone':
          this.drawDrone(g, e, ex, ey);
          break;
        default: {
          const unreachable: never = e.type;
          void unreachable;
        }
      }

      if (e.state === 'staggered') this.drawStunSparks(g, e, ex, ey);
      this.drawEnemyHpBar(g, e, ex, ey);
    }
  }

  private drawStunSparks(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
  ): void {
    const t = this.clockSeconds;
    const tint = 0.16 + 0.1 * Math.sin(t * 18 + e.id);
    fill(g, palette.cyan, ex - e.halfW, ey - e.halfH, e.halfW * 2, e.halfH * 2, tint);
    for (let i = 0; i < 4; i += 1) {
      const ang = t * 9 + i * (Math.PI / 2);
      const sx = Math.round(ex + Math.cos(ang) * (e.halfW + 2));
      const sy = Math.round(ey - e.halfH - 3 + Math.sin(ang) * 2.5);
      fill(g, palette.cyan, sx, sy, 2, 1, 0.95);
      if (i === 0) fill(g, 0xffffff, sx, sy, 1, 1, 0.9);
    }
  }

  private drawEnemyHpBar(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
  ): void {
    if (!(e.hp < e.maxHp || e.type === 'turret')) return;
    const w = Math.max(14, Math.round(e.halfW * 2));
    const x = ex - Math.floor(w / 2);
    const y = ey - e.halfH - (e.type === 'turret' ? 9 : 8);
    fill(g, palette.ink, x - 1, y - 1, w + 2, 5, 0.9);
    fill(g, COLORS.hpBack, x, y, w, 3, 1);
    const ratio = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
    const fillW = ratio > 0 ? Math.max(1, Math.round(w * ratio)) : 0;
    const broken = e.guarded && e.guardBrokenTimer > 0;
    if (fillW > 0) {
      const color = broken ? palette.cyan : e.guarded ? palette.amber : palette.danger;
      fill(g, color, x, y, fillW, 3, 1);
      fill(g, 0xffffff, x, y, fillW, 1, 0.35);
      if (broken && Math.sin(this.clockSeconds * 22) > 0.2) {
        fill(g, 0xffffff, x, y, fillW, 1, 0.75);
      }
    }
    // Per-HP segment ticks keep the small bar readable.
    for (let i = 1; i < e.maxHp; i += 1) {
      const tx = x + Math.round((w * i) / e.maxHp);
      fill(g, palette.ink, tx, y + 1, 1, 2, 0.6);
    }
  }

  private drawEnemyDead(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
    k: number,
    alpha: number,
  ): void {
    const w = e.halfW * 2;
    const flatH = Math.max(2, Math.round(e.halfH * 2 * (1 - k * 0.72)));
    const y = Math.round(ey + e.halfH - flatH);
    const bodyColor =
      e.type === 'crawler'
        ? palette.moss
        : e.type === 'turret'
          ? COLORS.turretMetal
          : e.type === 'drone'
            ? COLORS.bossIron
            : palette.mossLight;
    const rimColor =
      e.type === 'crawler'
        ? palette.mossLight
        : e.type === 'turret'
          ? COLORS.turretLight
          : e.type === 'drone'
            ? COLORS.droneRotor
            : palette.leaf;

    fill(g, palette.ink, ex - e.halfW, y - 1, w, flatH + 2, alpha * 0.8);
    fill(g, bodyColor, ex - e.halfW + 1, y, w - 2, flatH, alpha);
    if (flatH >= 2) fill(g, rimColor, ex - e.halfW + 2, y, w - 4, 1, alpha * 0.8);

    if (e.type === 'turret') {
      const coreH = Math.max(1, Math.min(2, flatH - 1));
      fill(g, palette.ink, ex - 2, y + Math.min(1, flatH - 1), 4, coreH, alpha * 0.9);
    } else {
      const eyeY = y + Math.max(0, Math.min(flatH - 2, 1));
      fill(g, palette.amber, ex - 3, eyeY, 1, 1, alpha);
      fill(g, palette.amber, ex + 2, eyeY, 1, 1, alpha);
    }

    // Dissipating spores drifting up from the wreck.
    const t = this.clockSeconds;
    for (let i = 0; i < 3; i += 1) {
      const phase = (t * 1.7 + i * 0.33) % 1;
      fill(
        g,
        i === 1 ? palette.cyan : palette.leaf,
        ex - 4 + i * 4,
        Math.round(y - 3 - phase * 8),
        1,
        1,
        (1 - phase) * 0.8 * alpha,
      );
    }
  }

  private drawCrawler(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
  ): void {
    const fx = e.facing;
    const windup = e.state === 'windup';
    const lunge = e.state === 'lunge';
    const recover = e.state === 'recover';
    const pulse = 0.5 + 0.5 * Math.sin(this.clockSeconds * 28 + e.id);
    const bx = ex + (lunge ? fx * 2 : 0);

    // Ground shadow.
    fill(g, palette.ink, ex - 6, ey + 6, 12, 2, 0.5);

    // Lunge motion streaks trailing behind.
    if (lunge) {
      fill(g, palette.mossLight, fwdX(bx, fx, -13, 5), ey - 3, 5, 1, 0.6);
      fill(g, palette.amber, fwdX(bx, fx, -15, 4), ey, 4, 1, 0.5);
      fill(g, palette.mossLight, fwdX(bx, fx, -12, 4), ey + 3, 4, 1, 0.4);
    }

    // Four stubby crab legs.
    fill(g, palette.rust, ex - 7, ey + 1, 1, 3);
    fill(g, palette.rustDark, ex - 6, ey + 4, 2, 1);
    fill(g, palette.rust, ex + 6, ey + 1, 1, 3);
    fill(g, palette.rustDark, ex + 4, ey + 4, 2, 1);
    fill(g, palette.rustDark, ex - 4, ey + 5, 2, 1);
    fill(g, palette.rustDark, ex + 2, ey + 5, 2, 1);

    // Shell silhouette (ink) then mossy carapace.
    fill(g, palette.ink, bx - 6, ey - 5, 12, 9);
    fill(g, palette.ink, bx - 5, ey - 6, 10, 1);
    fill(g, palette.ink, bx - 5, ey + 4, 10, 1);
    fill(g, palette.moss, bx - 5, ey - 5, 10, 8);
    fill(g, palette.moss, bx - 4, ey - 6, 8, 1);
    fill(g, palette.moss, bx - 4, ey + 3, 8, 1);
    fill(g, palette.mossLight, bx - 4, ey - 6, 6, 1);
    fill(g, palette.mossLight, bx - 5, ey - 5, 2, 2);
    fill(g, palette.leaf, bx - 3, ey - 4, 1, 1, 0.9);
    fill(g, palette.mossDark, bx - 2, ey + 2, 3, 1, 0.9);
    // Rusty shell patch on the rear side.
    fill(g, palette.rust, fwdX(bx, fx, -4, 2), ey - 3, 2, 4);
    fill(g, palette.rustDark, fwdX(bx, fx, -3, 1), ey - 1, 1, 2);
    fill(g, palette.rust, fwdX(bx, fx, -1, 1), ey - 5, 1, 1, 0.85);

    // Antennae + front mandible pixels.
    fill(g, palette.leaf, fwdX(bx, fx, 1, 1), ey - 8, 1, 2, 0.95);
    fill(g, palette.amber, fwdX(bx, fx, 2, 1), ey - 9, 1, 1, 0.95);
    fill(g, palette.mossLight, fwdX(bx, fx, -2, 1), ey - 7, 1, 1, 0.8);
    fill(g, palette.rust, fwdX(bx, fx, 4, 2), ey + 1, 2, 2);
    fill(g, palette.amberDim, fwdX(bx, fx, 5, 1), ey + 2, 1, 1, 0.9);

    // Two glowing eyes on the facing side.
    const eyeColor = windup
      ? pulse > 0.5
        ? 0xffffff
        : COLORS.enemyAccent
      : lunge
        ? COLORS.paleAmber
        : palette.amber;
    fill(g, eyeColor, fwdX(bx, fx, 0, 2), ey - 3, 2, 2);
    fill(g, eyeColor, fwdX(bx, fx, 3, 2), ey - 3, 2, 2);
    fill(g, 0xffffff, fwdX(bx, fx, 1, 1), ey - 3, 1, 1, windup ? 1 : 0.8);

    // Windup telegraph: body pulse + bright glow at the front.
    if (windup) {
      fill(g, COLORS.enemyAccent, bx - 5, ey - 5, 10, 8, 0.1 + 0.22 * pulse);
      fill(g, COLORS.enemyAccent, fwdX(bx, fx, 5, 2), ey - 4, 2, 5, 0.35 + 0.5 * pulse);
      fill(g, COLORS.paleAmber, fwdX(bx, fx, 5, 1), ey - 5 - Math.round(pulse * 2), 1, 1, 0.9);
    }

    if (recover) {
      fill(g, palette.ink, bx - 7, ey - 8, 14, 13, 0.36);
    }
    if (e.hurtFlash > 0) {
      fill(g, 0xffffff, bx - 5, ey - 6, 10, 9, 0.85);
      fill(g, 0xffffff, bx - 6, ey - 4, 12, 6, 0.55);
    }
  }

  private drawTurret(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
  ): void {
    const fx = e.facing;
    const broken = e.guardBrokenTimer > 0;
    const windup = e.state === 'windup' && !broken;
    const recover = e.state === 'recover';
    const guarded = e.guarded && !broken;
    const t = this.clockSeconds;
    const pulse = 0.5 + 0.5 * Math.sin(t * 26 + e.id);
    const flicker = broken && Math.sin(t * 44 + e.id * 1.7) > 0.15;
    const mx = ex + fx * 8;
    const my = ey - 2;

    // Shadow.
    fill(g, palette.ink, ex - 8, ey + 8, 16, 2, 0.5);

    // Metal footing / base frame.
    fill(g, palette.ink, ex - 8, ey + 3, 16, 7);
    fill(g, palette.rustDark, ex - 7, ey + 4, 14, 5);
    fill(g, palette.mossDark, ex - 6, ey + 5, 12, 3);
    fill(g, palette.rust, ex - 7, ey + 4, 14, 1, 0.8);
    fill(g, palette.ink, ex - 8, ey + 8, 4, 2);
    fill(g, palette.ink, ex + 4, ey + 8, 4, 2);
    fill(g, palette.rust, ex - 7, ey + 8, 2, 1);
    fill(g, palette.rust, ex + 5, ey + 8, 2, 1);
    fill(g, broken ? COLORS.turretDark : palette.amberDim, ex - 6, ey + 6, 1, 1);
    fill(g, broken ? COLORS.turretDark : palette.amberDim, ex + 5, ey + 6, 1, 1);

    // Armoured dome (metal shell, darker when cracked).
    const domeMain = broken ? (flicker ? 0x4f605e : 0x394847) : COLORS.turretMetal;
    const domeLight = broken ? 0x738588 : COLORS.turretLight;
    const domeDark = broken ? 0x273434 : COLORS.turretDark;
    fill(g, palette.ink, ex - 5, ey - 9, 10, 3);
    fill(g, palette.ink, ex - 6, ey - 7, 12, 10);
    fill(g, domeMain, ex - 4, ey - 8, 8, 2);
    fill(g, domeMain, ex - 5, ey - 6, 10, 8);
    fill(g, domeDark, ex - 5, ey + 1, 10, 1);
    fill(g, domeLight, ex - 4, ey - 8, 5, 1);
    fill(g, domeLight, ex - 5, ey - 6, 2, 3);
    fill(g, domeDark, ex - 5, ey - 2, 10, 1, 0.8);

    // Spore barrel toward facing (muzzle around ex + fx*8, ey - 2).
    fill(g, palette.ink, fwdX(ex, fx, 2, 8), ey - 5, 8, 6);
    fill(g, palette.rustDark, fwdX(ex, fx, 3, 6), ey - 4, 6, 4);
    fill(g, palette.rust, fwdX(ex, fx, 3, 6), ey - 4, 6, 1, broken ? 0.5 : 0.95);
    fill(g, palette.ink, fwdX(ex, fx, 7, 2), ey - 3, 2, 3);
    if (!broken) {
      fill(g, guarded ? palette.amberDim : palette.leaf, fwdX(ex, fx, 4, 1), ey - 3, 1, 3, 0.9);
    }

    // Weak-point core at the dome front.
    const coreX = fwdX(ex, fx, 0, 4);
    if (broken) {
      fill(g, palette.ink, coreX, ey - 4, 4, 4);
      fill(g, palette.rustDark, coreX + 1, ey - 3, 2, 2);
      fill(g, palette.ink, coreX + 1, ey - 2, 2, 1);
    } else {
      const coreGlow = windup ? (pulse > 0.45 ? 0xffffff : palette.amber) : palette.amber;
      fill(g, palette.amber, coreX - 1, ey - 5, 6, 6, 0.16 + (windup ? 0.3 * pulse : 0.08 * pulse));
      fill(g, palette.ink, coreX, ey - 4, 4, 4);
      fill(g, coreGlow, coreX + 1, ey - 3, 2, 2);
      fill(g, 0xffffff, coreX + 1, ey - 3, 1, 1, windup ? 1 : 0.75);
    }

    if (windup) {
      // Charge ring + rays at the muzzle.
      const r = 2 + Math.round(pulse * 2);
      fill(g, palette.amber, ex - 5, ey - 6, 10, 8, 0.1 + 0.16 * pulse);
      fill(g, COLORS.paleAmber, mx - 1, my - 1, 2, 2, 0.95);
      fill(g, palette.amber, mx - r, my, 2, 1, 0.9);
      fill(g, palette.amber, mx + r - 1, my, 2, 1, 0.9);
      fill(g, palette.amber, mx, my - r, 1, 2, 0.9);
      fill(g, palette.amber, mx, my + r - 1, 1, 2, 0.9);
      fill(g, COLORS.paleAmber, mx - r + 1, my - r + 1, 1, 1, 0.55 + 0.35 * pulse);
      fill(g, COLORS.paleAmber, mx + r - 1, my - r + 1, 1, 1, 0.55 + 0.35 * pulse);
      fill(g, COLORS.paleAmber, mx - r + 1, my + r - 1, 1, 1, 0.55 + 0.35 * pulse);
      fill(g, COLORS.paleAmber, mx + r - 1, my + r - 1, 1, 1, 0.55 + 0.35 * pulse);
    }

    if (broken) {
      // Crack lines + armor flicker (no core glow while guard is broken).
      fill(g, palette.ink, ex - 3, ey - 8, 1, 2, 0.95);
      fill(g, palette.ink, ex - 2, ey - 6, 2, 1, 0.95);
      fill(g, palette.ink, ex, ey - 5, 1, 2, 0.95);
      fill(g, palette.ink, ex + 1, ey - 3, 2, 1, 0.95);
      fill(g, palette.ink, ex - 1, ey - 1, 1, 2, 0.8);
      if (flicker) {
        fill(g, 0xffe9c0, ex - 4, ey - 7, 1, 1, 0.9);
        fill(g, palette.cyan, ex + 4, ey - 7, 1, 2, 0.85);
        fill(g, palette.amber, ex + 3, ey - 6, 1, 1, 0.8);
        fill(g, palette.cyan, coreX + (fx === 1 ? 4 : -1), ey - 4 - Math.round(pulse * 2), 1, 1, 0.8);
      }
    }

    if (recover) {
      fill(g, palette.ink, ex - 6, ey - 9, 12, 13, 0.34);
      fill(g, palette.ink, fwdX(ex, fx, 2, 8), ey - 5, 8, 6, 0.34);
      // Muzzle smoke pixels.
      const smoke = (t * 2.4) % 1;
      fill(
        g,
        palette.paperDim,
        mx + fx * (2 + Math.round(smoke * 3)),
        my - 3 - Math.round(smoke * 3),
        1,
        1,
        (1 - smoke) * 0.6,
      );
      fill(
        g,
        palette.paperMuted,
        mx + fx * (1 + Math.round(smoke * 2)),
        my - 5 - Math.round(smoke * 4),
        1,
        1,
        (1 - smoke) * 0.45,
      );
    }
    if (e.hurtFlash > 0) {
      fill(g, 0xffffff, ex - 5, ey - 8, 10, 10, 0.85);
      fill(g, 0xffffff, fwdX(ex, fx, 3, 6), ey - 4, 6, 4, 0.72);
      fill(g, 0xffffff, ex - 6, ey + 4, 12, 4, 0.35);
    }
  }

  private drawMoth(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
  ): void {
    const fx = e.facing;
    const flap = Math.sin(e.age * 20 + e.id * 0.6);
    const cy = ey + Math.round(Math.sin(e.age * 5.2 + e.id) * 1);
    const up = Math.round(flap * 2); // +2 = upstroke, -2 = downstroke
    const innerY = -4 - Math.round(up / 2);
    const outerY = -4 - up;
    const lobeY = flap > 0 ? -1 : 0;

    const wingBlock = (
      side: -1 | 1,
      inner: number,
      outer: number,
      yOff: number,
      h: number,
      color: number,
      alpha = 1,
    ): void => {
      const x = side === 1 ? ex + inner : ex - outer;
      fill(g, color, x, cy + yOff, outer - inner + 1, h, alpha);
    };

    // Soft wing glow.
    const glowPulse = 0.5 + 0.5 * flap;
    fill(g, palette.cyan, ex - 5, cy - 2, 10, 5, 0.05 + 0.06 * glowPulse);

    // Flapping wings: a two-segment forewing that lifts on the upstroke plus a
    // small glowing hindwing lobe (both sides of the body).
    for (const side of [-1, 1] as const) {
      // Inner forewing.
      wingBlock(side, 2, 4, innerY, 2, palette.mossLight, 0.96);
      wingBlock(side, 2, 3, innerY, 1, palette.leaf, 0.95);
      // Outer forewing (leads the flap).
      wingBlock(side, 4, 6, outerY - 1, 3, palette.mossLight, 0.92);
      wingBlock(side, 4, 5, outerY - 1, 2, palette.paperDim, 0.85);
      wingBlock(side, 5, 6, outerY, 1, palette.cyan, 0.9);
      wingBlock(side, 6, 6, outerY - 1, 1, palette.cyan, 0.8);
      // Hindwing lobe.
      wingBlock(side, 2, 4, lobeY, 2, palette.moss, 0.95);
      wingBlock(side, 3, 3, lobeY + 1, 1, palette.cyan, 0.85);
    }

    // Body (ink outline + pale core) with abdomen glow.
    fill(g, palette.ink, ex - 2, cy - 6, 4, 10);
    fill(g, palette.paperDim, ex - 1, cy - 5, 2, 8);
    fill(g, palette.paper, ex - 1, cy - 5, 2, 2, 0.9);
    fill(g, palette.mossDark, ex - 1, cy - 1, 2, 1);
    fill(g, palette.cyan, ex - 1, cy + 1, 2, 2, 0.9);
    fill(g, 0xffffff, ex - 1, cy + 1, 1, 1, 0.85);

    // Glowing eye on the facing side.
    const eyeX = fx === 1 ? ex : ex - 1;
    fill(g, palette.cyan, eyeX, cy - 5, 2, 2);
    fill(g, 0xffffff, eyeX + (fx === 1 ? 1 : 0), cy - 5, 1, 1, 0.9);

    // Antennae.
    fill(g, palette.leaf, fwdX(ex, fx, 1, 1), cy - 8, 1, 2, 0.95);
    fill(g, palette.amber, fwdX(ex, fx, 2, 1), cy - 9, 1, 1, 0.9);
    fill(g, palette.mossLight, fwdX(ex, fx, -1, 1), cy - 7, 1, 1, 0.85);

    if (e.hurtFlash > 0) {
      fill(g, 0xffffff, ex - 2, cy - 6, 4, 10, 0.85);
      for (const side of [-1, 1] as const) {
        wingBlock(side, 2, 4, innerY, 2, 0xffffff, 0.7);
        wingBlock(side, 4, 6, outerY - 1, 3, 0xffffff, 0.7);
      }
    }
  }

  /** Hovering security drone: twin rotors, armored pod, cyan eye, amber emitter. */
  private drawDrone(
    g: Phaser.GameObjects.Graphics,
    e: Readonly<EnemyEntity>,
    ex: number,
    ey: number,
  ): void {
    const t = this.clockSeconds;
    const fx = e.facing;
    const bob = Math.round(Math.sin(e.age * 6 + e.id) * 1.4);
    const cy = ey + bob;
    const pulse = 0.5 + 0.5 * Math.sin(t * 26 + e.id);
    const windup = e.state === 'windup';
    const recover = e.state === 'recover';

    // Hover glow + tiny under-thrusters.
    fill(g, palette.cyan, ex - 8, cy - 4, 16, 8, 0.05 + (windup ? 0.08 : 0.03) * pulse);
    fill(g, palette.cyan, ex - 3, cy + 5, 1, 1 + Math.round(pulse), 0.65);
    fill(g, palette.cyan, ex + 2, cy + 5, 1, 1 + Math.round(1 - pulse), 0.65);

    // Rotor bar and spinning rotor discs.
    fill(g, palette.ink, ex - 12, cy - 8, 24, 2, 0.95);
    fill(g, COLORS.droneRotor, ex - 10, cy - 8, 5, 1, 0.85);
    fill(g, COLORS.droneRotor, ex + 5, cy - 8, 5, 1, 0.85);
    for (const side of [-1, 1] as const) {
      const rx = ex + side * 9;
      const phase = Math.floor((t * 30 + e.id * 7 + (side === 1 ? 2 : 0)) % 4);
      fill(g, palette.ink, rx - 3, cy - 10, 6, 2, 0.95);
      fill(g, phase < 2 ? COLORS.droneRotor : palette.paperDim, rx - 3, cy - 10, 5 - phase, 1, 0.85);
      fill(g, palette.cyan, rx - 1, cy - 9, 2, 1, 0.7);
    }

    // Armored central pod + side fins.
    fill(g, palette.ink, ex - 6, cy - 6, 12, 10, 0.98);
    fill(g, palette.ink, ex - 8, cy - 2, 2, 4, 0.95);
    fill(g, palette.ink, ex + 6, cy - 2, 2, 4, 0.95);
    fill(g, COLORS.turretMetal, ex - 5, cy - 5, 10, 8, 1);
    fill(g, COLORS.turretLight, ex - 4, cy - 5, 7, 1, 0.85);
    fill(g, COLORS.turretDark, ex - 5, cy + 2, 10, 2, 1);
    fill(g, palette.rust, ex - 5, cy + 1, 3, 2, 0.85);

    // Visor slit / eye toward the facing side.
    fill(g, 0x0c2228, ex - 4, cy - 3, 8, 3, 1);
    const eyeColor = windup ? (pulse > 0.45 ? 0xffffff : COLORS.enemyAccent) : palette.cyan;
    fill(g, eyeColor, ex - 2 + fx, cy - 3, 4, 2, 1);
    fill(g, 0xffffff, ex - 1 + fx, cy - 3, 1, 1, 0.9);

    // Underslung bolt emitter.
    fill(g, palette.ink, fwdX(ex, fx, 3, 5), cy + 1, 5, 3, 1);
    fill(g, COLORS.turretMetal, fwdX(ex, fx, 4, 4), cy + 1, 4, 1, 0.95);
    fill(g, COLORS.enemyAccent, fwdX(ex, fx, 7, 2), cy + 2, 2, 1, 0.65 + 0.35 * pulse);

    // Antenna beacon.
    fill(g, palette.ink, ex + 3, cy - 11, 1, 4, 0.9);
    fill(g, windup ? 0xffffff : COLORS.enemyAccent, ex + 3, cy - 12, 1, 1, 0.55 + 0.45 * pulse);

    if (windup) {
      fill(g, palette.amber, ex - 6, cy - 5, 12, 9, 0.12 + 0.2 * pulse);
      const mx = ex + fx * 8;
      const r = 2 + Math.round(pulse * 2);
      fill(g, COLORS.paleAmber, mx - 1, cy + 1, 2, 2, 0.95);
      fill(g, palette.amber, mx - r, cy + 2, 2, 1, 0.9);
      fill(g, palette.amber, mx + r - 1, cy + 2, 2, 1, 0.9);
      fill(g, palette.amber, mx, cy + 2 - r, 1, 2, 0.9);
      fill(g, palette.amber, mx, cy + 2 + r - 1, 1, 2, 0.9);
    }
    if (recover) {
      const smoke = (t * 3.1) % 1;
      fill(g, palette.paperDim, ex + fx * (5 + Math.round(smoke * 3)), cy + 1 - Math.round(smoke * 3), 1, 1, (1 - smoke) * 0.65);
      fill(g, palette.paperMuted, ex + fx * (3 + Math.round(smoke * 2)), cy - 1 - Math.round(smoke * 4), 1, 1, (1 - smoke) * 0.45);
    }
    if (e.hurtFlash > 0) {
      fill(g, 0xffffff, ex - 5, cy - 5, 10, 8, 0.85);
      fill(g, 0xffffff, ex - 9, cy - 8, 18, 2, 0.55);
    }
  }

  // --- Boss (chapter 1 "Moss Guardian" / chapter 2 "Steel Supervisor") ---------

  private drawBoss(g: Phaser.GameObjects.Graphics, boss: Readonly<BossEntity>): void {
    const ex = Math.round(boss.x);
    const ey = Math.round(boss.y);
    const fx = boss.facing;
    if (!boss.alive || boss.state === 'dead') {
      this.drawBossDead(g, boss, ex, ey);
      return;
    }

    const t = this.clockSeconds;
    const state = boss.state;
    const phase2 = boss.phase === 2;
    const fy = Math.round(boss.floorY);
    const airH = Math.max(0, fy - (boss.y + boss.halfH));
    const pulse = 0.5 + 0.5 * Math.sin(t * 18);
    const fastPulse = 0.5 + 0.5 * Math.sin(t * 30);
    const broken = boss.guardBrokenTimer > 0 || state === 'chargeStun' || state === 'staggered';
    const shielding = boss.invulnTimer > 0;
    const windupVolley = state === 'windupVolley';
    const windupCharge = state === 'windupCharge';
    const charging = state === 'charge';
    const windupSlam = state === 'windupSlam';
    const slamJump = state === 'slamJump';
    const recoverSlam = state === 'recoverSlam';
    const intro = state === 'intro';
    const phaseShift = state === 'phaseShift';
    const stunned = state === 'chargeStun';
    const staggered = state === 'staggered';

    // Core / eye colors: amber in phase 1, red-orange in phase 2.
    const coreMain = phase2 ? COLORS.bossRed : palette.amber;
    const coreHot = phase2 ? COLORS.bossRedHot : COLORS.paleAmber;
    const coreGlow = phase2 ? COLORS.bossEmber : palette.amber;

    // --- Ground shadow (shrinks while airborne during slamJump) -------------
    const shadowW = Math.max(22, Math.round(58 - airH * 0.24));
    fill(g, palette.ink, ex - Math.floor(shadowW / 2), fy - 2, shadowW, 4, 0.5 - Math.min(0.25, airH * 0.003));
    fill(g, palette.ink, ex - Math.floor(shadowW / 2) - 4, fy, shadowW + 8, 2, 0.28);

    // --- Floor telegraphs ----------------------------------------------------
    if (windupCharge) {
      // Chevrons + lane dashes showing the locked charge direction.
      for (let i = 0; i < 4; i += 1) {
        const off = 40 + i * 16;
        const a = 0.3 + 0.65 * (0.5 + 0.5 * Math.sin(t * 18 - i * 1.1));
        const c = i === 0 ? 0xffffff : COLORS.enemyAccent;
        fill(g, palette.ink, fwdX(ex, fx, off - 1, 9), fy - 11, 9, 11, 0.35 * a);
        fill(g, c, fwdX(ex, fx, off, 3), fy - 10, 3, 3, a);
        fill(g, c, fwdX(ex, fx, off + 3, 3), fy - 7, 3, 3, a);
        fill(g, c, fwdX(ex, fx, off, 3), fy - 4, 3, 3, a);
      }
      fill(g, COLORS.enemyAccent, fwdX(ex, fx, 34, 6), fy - 2, 6, 2, 0.35 + 0.35 * pulse);
      fill(g, COLORS.enemyAccent, fwdX(ex, fx, 44, 10), fy - 2, 10, 2, 0.2 + 0.25 * pulse);
      fill(g, COLORS.paleAmber, fwdX(ex, fx, 36, 2), fy - 2, 2, 2, 0.45 + 0.3 * pulse);
    }
    if (slamJump) {
      // Landing tick under the airborne boss.
      fill(g, COLORS.enemyAccent, ex - 8, fy - 2, 16, 2, 0.35 + 0.35 * pulse);
      fill(g, 0xffffff, ex - 3, fy - 2, 6, 2, 0.35 + 0.35 * pulse);
    }

    // --- Intro / phase-shift aura rings (behind the body) --------------------
    if (intro || phaseShift) {
      const total = intro ? BOSS_INTRO_TIME : BOSS_PHASE_SHIFT_TIME;
      const prog = clamp01(1 - boss.stateTimer / total);
      const aura = phase2 ? COLORS.bossEmber : palette.amber;
      for (let ring = 0; ring < 2; ring += 1) {
        const p = (prog + ring * 0.5) % 1;
        const rad = 34 + p * 34;
        const a = (1 - p) * 0.7;
        for (let i = 0; i < 12; i += 1) {
          const ang = (i / 12) * Math.PI * 2 + t * 0.7;
          const ax = Math.round(ex + Math.cos(ang) * rad);
          const ay = Math.round(ey - 2 + Math.sin(ang) * rad * 0.72);
          fill(g, i % 3 === 0 ? 0xffffff : aura, ax - 1, ay - 1, 3, 2, a);
        }
      }
      fill(g, aura, ex - 30, ey - 26, 60, 52, 0.06 + 0.06 * pulse);
    }

    // --- Pose offsets (lean / crouch / slump) --------------------------------
    let upperDy = 0;
    let headDx = 0;
    let headExtraDy = 0;
    let lean = 0;
    if (windupSlam) upperDy = 4 + Math.round(pulse * 2);
    else if (recoverSlam) upperDy = Math.round(clamp01(boss.stateTimer / 0.35) * 4);
    else if (stunned) {
      upperDy = 5;
      headDx = fx * 4;
      headExtraDy = 2;
    } else if (staggered) {
      upperDy = 3;
      headDx = fx * 2;
      headExtraDy = 1;
    }
    if (windupCharge) {
      lean = fx * 2;
      headDx += fx;
    } else if (charging) {
      lean = fx * 3;
      headDx += fx;
    }
    const bx = ex + lean;
    const uy = upperDy;
    const headX = bx + fx * 4 + headDx;
    const headY = ey - 22 + uy + headExtraDy;

    // --- Hip block + heavy feet (stay planted) --------------------------------
    const fy0 = slamJump ? -(3 + Math.round(Math.min(6, airH * 0.05))) : 0;
    fill(g, palette.ink, bx - 26, ey + 8 + fy0, 52, 9);
    fill(g, COLORS.bossIronDark, bx - 24, ey + 9 + fy0, 48, 7);
    fill(g, palette.ink, bx - 18, ey + 11 + fy0, 7, 2);
    fill(g, palette.ink, bx + 11, ey + 11 + fy0, 7, 2);
    if (phase2) {
      fill(g, COLORS.bossEmber, bx - 16, ey + 11 + fy0, 3, 2, 0.55 + 0.4 * pulse);
      fill(g, COLORS.bossEmber, bx + 13, ey + 11 + fy0, 3, 2, 0.55 + 0.4 * pulse);
    } else {
      fill(g, palette.amberDim, bx - 15, ey + 12 + fy0, 1, 1, 0.7);
      fill(g, palette.amberDim, bx + 14, ey + 12 + fy0, 1, 1, 0.7);
    }
    for (const side of [-1, 1] as const) {
      const fx0 = side === -1 ? bx - 30 : bx + 11;
      fill(g, palette.ink, fx0, ey + 13 + fy0, 19, 13);
      fill(g, COLORS.bossIron, fx0 + 2, ey + 15 + fy0, 15, 9);
      fill(g, COLORS.bossIronLight, fx0 + 2, ey + 15 + fy0, 15, 1, 0.85);
      fill(g, palette.rustDark, fx0 + 2, ey + 22 + fy0, 15, 2);
      fill(g, palette.rust, fx0 + 4, ey + 17 + fy0, 2, 2);
      fill(g, palette.rust, fx0 + 12, ey + 17 + fy0, 2, 2);
      fill(g, palette.ink, fx0 + 8, ey + 18 + fy0, 2, 6, 0.55);
    }

    // --- Torso + chest plate ---------------------------------------------------
    fill(g, palette.ink, bx - 26, ey - 15 + uy, 52, 27);
    fill(g, COLORS.bossIron, bx - 24, ey - 14 + uy, 48, 24);
    fill(g, COLORS.bossIronLight, bx - 24, ey - 14 + uy, 48, 2, 0.9);
    fill(g, COLORS.bossIronDark, bx - 24, ey + 4 + uy, 48, 6);
    fill(g, COLORS.bossIronDark, bx - 24, ey - 3 + uy, 48, 1, 0.7);
    fill(g, palette.rust, bx - 22, ey - 12 + uy, 2, 2, 0.85);
    fill(g, palette.rust, bx + 20, ey - 12 + uy, 2, 2, 0.85);
    fill(g, palette.ink, bx - 18, ey - 10 + uy, 36, 19);
    fill(g, COLORS.bossIronDark, bx - 17, ey - 9 + uy, 34, 17);
    fill(g, COLORS.bossIron, bx - 15, ey - 9 + uy, 30, 2, 0.55);
    fill(g, COLORS.bossIronLight, bx - 16, ey - 8 + uy, 2, 2, 0.9);
    fill(g, COLORS.bossIronLight, bx + 14, ey - 8 + uy, 2, 2, 0.9);
    fill(g, COLORS.bossIronLight, bx - 16, ey + 5 + uy, 2, 2, 0.9);
    fill(g, COLORS.bossIronLight, bx + 14, ey + 5 + uy, 2, 2, 0.9);

    // --- Rear arm (far side, darker) -------------------------------------------
    fill(g, palette.ink, fwdX(bx, fx, -31, 7), ey - 7 + uy, 7, 10);
    fill(g, COLORS.bossIron, fwdX(bx, fx, -30, 5), ey - 6 + uy, 5, 8);
    fill(g, COLORS.bossIronDark, fwdX(bx, fx, -30, 5), ey + 1 + uy, 5, 1, 0.8);
    fill(g, palette.ink, fwdX(bx, fx, -31, 11), ey + 2 + uy, 11, 9);
    fill(g, COLORS.bossIronDark, fwdX(bx, fx, -30, 9), ey + 3 + uy, 9, 7);
    fill(g, palette.rust, fwdX(bx, fx, -30, 9), ey + 3 + uy, 9, 2, 0.95);

    // --- Front arm: piston upper arm + heavy hammer fist ------------------------
    fill(g, palette.ink, fwdX(bx, fx, 22, 9), ey - 4 + uy, 9, 10);
    fill(g, COLORS.bossIron, fwdX(bx, fx, 23, 7), ey - 3 + uy, 7, 8);
    fill(g, COLORS.bossIronLight, fwdX(bx, fx, 23, 7), ey - 3 + uy, 7, 1, 0.8);
    fill(g, palette.rust, fwdX(bx, fx, 23, 7), ey + 2 + uy, 7, 2, 0.9);
    fill(g, palette.ink, fwdX(bx, fx, 15, 17), ey + 4 + uy, 17, 11);
    fill(g, COLORS.bossIronDark, fwdX(bx, fx, 16, 15), ey + 5 + uy, 15, 9);
    fill(g, COLORS.bossIron, fwdX(bx, fx, 16, 15), ey + 5 + uy, 15, 2, 0.85);
    fill(g, palette.rustDark, fwdX(bx, fx, 16, 15), ey + 12 + uy, 15, 2);
    fill(g, palette.rust, fwdX(bx, fx, 28, 3), ey + 7 + uy, 3, 5);
    fill(g, palette.rust, fwdX(bx, fx, 18, 2), ey + 8 + uy, 2, 2, 0.9);
    fill(g, palette.rust, fwdX(bx, fx, 22, 2), ey + 8 + uy, 2, 2, 0.9);

    // --- Shoulder pauldrons ------------------------------------------------------
    fill(g, palette.ink, fwdX(bx, fx, -31, 15), ey - 18 + uy, 15, 13);
    fill(g, COLORS.bossIron, fwdX(bx, fx, -30, 13), ey - 17 + uy, 13, 11);
    fill(g, COLORS.bossIronLight, fwdX(bx, fx, -30, 13), ey - 17 + uy, 13, 2, 0.9);
    fill(g, palette.rustDark, fwdX(bx, fx, -30, 13), ey - 8 + uy, 13, 2);
    fill(g, palette.rust, fwdX(bx, fx, -27, 2), ey - 13 + uy, 2, 2, 0.9);
    fill(g, palette.ink, fwdX(bx, fx, 16, 16), ey - 18 + uy, 16, 13);
    fill(g, COLORS.bossIron, fwdX(bx, fx, 17, 14), ey - 17 + uy, 14, 11);
    fill(g, COLORS.bossIronLight, fwdX(bx, fx, 17, 14), ey - 17 + uy, 14, 2, 0.9);
    fill(g, palette.rustDark, fwdX(bx, fx, 17, 14), ey - 8 + uy, 14, 2);
    fill(g, palette.rust, fwdX(bx, fx, 19, 2), ey - 13 + uy, 2, 2, 0.9);
    fill(g, palette.rust, fwdX(bx, fx, 27, 2), ey - 13 + uy, 2, 2, 0.9);

    // --- Head, visor and horns ---------------------------------------------------
    fill(g, palette.ink, headX - 11, headY, 22, 10);
    fill(g, COLORS.bossIron, headX - 9, headY + 1, 18, 8);
    fill(g, COLORS.bossIronLight, headX - 9, headY + 1, 18, 2, 0.9);
    fill(g, palette.rustDark, headX - 9, headY + 7, 18, 2);
    fill(g, palette.ink, fwdX(headX, fx, 0, 9), headY + 3, 9, 4);
    const eyeCol = broken
      ? COLORS.bossIronDark
      : windupVolley || charging || windupCharge || windupSlam
        ? coreHot
        : coreMain;
    fill(g, broken ? COLORS.bossIronDark : coreMain, fwdX(headX, fx, 1, 7), headY + 4, 7, 2, broken ? 0.7 : 1);
    if (!broken) {
      fill(g, eyeCol, fwdX(headX, fx, 5, 3), headY + 4, 3, 2, 0.95);
      fill(g, 0xffffff, fwdX(headX, fx, 6, 1), headY + 4, 1, 1, 0.9);
    } else if (Math.sin(t * 26) > 0.4) {
      fill(g, palette.cyan, fwdX(headX, fx, 5, 2), headY + 4, 2, 1, 0.8);
    }
    fill(g, broken ? COLORS.bossIronDark : coreMain, fwdX(headX, fx, -7, 2), headY + 4, 2, 2, broken ? 0.5 : 0.8);
    // Rear horn (sweeps back) and front horn (hooks forward).
    fill(g, palette.ink, fwdX(headX, fx, -13, 6), headY - 2, 6, 4);
    fill(g, palette.rust, fwdX(headX, fx, -12, 4), headY - 2, 4, 2);
    fill(g, palette.ink, fwdX(headX, fx, -11, 4), headY - 4, 4, 2);
    fill(g, COLORS.bossIronLight, fwdX(headX, fx, -10, 2), headY - 4, 2, 1);
    fill(g, palette.ink, fwdX(headX, fx, 8, 7), headY - 2, 7, 4);
    fill(g, palette.rust, fwdX(headX, fx, 9, 5), headY - 2, 5, 2);
    fill(g, palette.ink, fwdX(headX, fx, 10, 5), headY - 3, 5, 2);
    fill(g, COLORS.bossIronLight, fwdX(headX, fx, 11, 3), headY - 3, 3, 1);

    // --- Chapter 2 variant trim: hard hat, hazard stripes and site beacons -------
    if (boss.kind === 'steelSupervisor') {
      fill(g, palette.ink, headX - 12, headY - 5, 24, 5);
      fill(g, COLORS.siteYellow, headX - 10, headY - 6, 20, 4);
      fill(g, COLORS.siteYellowHot, headX - 8, headY - 6, 13, 1, 0.9);
      fill(g, COLORS.siteYellow, fwdX(headX, fx, 7, 6), headY - 4, 6, 2);
      fill(g, palette.ink, fwdX(headX, fx, -8, 2), headY - 7, 2, 4);
      for (let i = 0; i < 5; i += 1) {
        fill(g, i % 2 === 0 ? COLORS.siteYellow : palette.ink, bx - 16 + i * 6, ey - 8 + uy, 3, 2, 0.95);
      }
      fill(g, COLORS.siteYellow, bx - 16, ey + 5 + uy, 32, 2, 0.9);
      fill(g, palette.ink, bx - 10, ey + 5 + uy, 4, 2, 0.95);
      fill(g, palette.ink, bx, ey + 5 + uy, 4, 2, 0.95);
      fill(g, palette.ink, bx + 10, ey + 5 + uy, 4, 2, 0.95);
      fill(g, COLORS.siteYellow, fwdX(bx, fx, -27, 4), ey - 15 + uy, 4, 2, 0.9);
      fill(g, COLORS.siteYellow, fwdX(bx, fx, 20, 4), ey - 15 + uy, 4, 2, 0.9);
      fill(g, COLORS.siteYellowHot, fwdX(bx, fx, 22, 2), ey - 15 + uy, 2, 1, 0.55 + 0.4 * pulse);
      fill(g, COLORS.siteYellowHot, fwdX(bx, fx, -25, 2), ey - 15 + uy, 2, 1, 0.55 + 0.4 * pulse);
    }

    // --- Moss overgrowth + hanging vines -----------------------------------------
    fill(g, palette.moss, fwdX(bx, fx, -28, 9), ey - 19 + uy, 9, 2);
    fill(g, palette.mossLight, fwdX(bx, fx, -26, 5), ey - 19 + uy, 5, 1);
    fill(g, palette.leaf, fwdX(bx, fx, -24, 2), ey - 19 + uy, 2, 1, 0.95);
    fill(g, palette.moss, fwdX(bx, fx, 19, 9), ey - 19 + uy, 9, 2);
    fill(g, palette.mossLight, fwdX(bx, fx, 21, 5), ey - 19 + uy, 5, 1);
    fill(g, palette.leaf, fwdX(bx, fx, 25, 2), ey - 19 + uy, 2, 1, 0.95);
    fill(g, palette.moss, bx - 24, ey - 14 + uy, 9, 2, 0.95);
    fill(g, palette.mossLight, bx - 22, ey - 14 + uy, 5, 1, 0.95);
    fill(g, palette.mossDark, bx + 14, ey + 1 + uy, 8, 5);
    fill(g, palette.moss, bx + 15, ey + 2 + uy, 6, 3);
    fill(g, palette.leaf, bx + 17, ey + 2 + uy, 2, 1, 0.9);
    fill(g, palette.moss, headX - 8, headY, 6, 2);
    fill(g, palette.mossLight, headX - 6, headY, 3, 1);
    for (let i = 0; i < BOSS_VINE_X.length; i += 1) {
      const vx = BOSS_VINE_X[i]!;
      const len = BOSS_VINE_LEN[i]!;
      const sway = Math.round(Math.sin(t * 1.8 + i * 1.3) * 1.2);
      for (let j = 0; j < len; j += 1) {
        const sx = bx + vx + (j > len - 3 ? (j > len - 1 ? sway * 2 : sway) : 0);
        const col = j % 3 === 2 ? palette.leaf : j % 2 === 0 ? palette.mossLight : palette.moss;
        fill(g, col, sx, ey - 13 + uy + j, 2, 1, j > len - 2 ? 0.8 : 0.95);
      }
      fill(g, palette.leaf, bx + vx + (i % 2 === 0 ? -2 : 2) + sway, ey - 10 + uy + (i % 3), 1, 1, 0.9);
    }

    // --- Glowing core (cracked / dim while guard-broken) --------------------------
    const coreCX = bx + fx * 3;
    const coreCY = ey - 3 + uy;
    const coreFlicker = broken && Math.sin(t * 34) > 0.2;
    const haloBoost = windupVolley
      ? 0.3 + 0.25 * fastPulse
      : charging
        ? 0.42
        : shielding
          ? 0.32
          : phase2
            ? 0.18 + 0.08 * pulse
            : 0.1 + 0.06 * pulse;
    if (!broken || coreFlicker) {
      fill(g, coreGlow, coreCX - 12, coreCY - 12, 24, 24, haloBoost * 0.55);
      fill(g, coreGlow, coreCX - 8, coreCY - 8, 16, 16, haloBoost * 0.7);
    }
    fill(g, palette.ink, coreCX - 7, coreCY - 5, 14, 10);
    fill(g, palette.ink, coreCX - 5, coreCY - 7, 10, 14);
    fill(g, COLORS.bossIronLight, coreCX - 5, coreCY - 4, 10, 8);
    fill(g, COLORS.bossIronLight, coreCX - 4, coreCY - 5, 8, 10);
    if (broken) {
      fill(g, COLORS.bossIronDark, coreCX - 4, coreCY - 3, 8, 6);
      fill(g, COLORS.bossIronDark, coreCX - 3, coreCY - 4, 6, 8);
      fill(g, palette.ink, coreCX - 3, coreCY - 3, 2, 1);
      fill(g, palette.ink, coreCX - 1, coreCY - 2, 1, 3);
      fill(g, palette.ink, coreCX, coreCY + 1, 2, 1);
      fill(g, palette.ink, coreCX + 2, coreCY - 2, 1, 2);
      if (coreFlicker) {
        fill(g, palette.cyan, coreCX - 2, coreCY - 2, 2, 2, 0.85);
        fill(g, 0xffffff, coreCX - 2, coreCY - 2, 1, 1, 0.9);
      }
    } else {
      const bright = windupVolley ? fastPulse > 0.45 : charging || shielding;
      fill(g, coreMain, coreCX - 4, coreCY - 3, 8, 6);
      fill(g, coreMain, coreCX - 3, coreCY - 4, 6, 8);
      fill(g, bright ? coreHot : coreMain, coreCX - 3, coreCY - 2, 6, 4);
      fill(g, bright ? coreHot : coreMain, coreCX - 2, coreCY - 3, 4, 6);
      fill(g, bright ? 0xffffff : coreHot, coreCX - 2, coreCY - 2, 4, 4);
      fill(g, 0xffffff, coreCX - 1, coreCY - 2, 2, 1, 0.95);
    }

    // Volley windup: pulsing charge ring around the core + muzzle glow.
    if (windupVolley) {
      const r = 13 + Math.round(fastPulse * 4);
      const ringCol = fastPulse > 0.5 ? 0xffffff : coreGlow;
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2 + t * 3;
        const rx = Math.round(coreCX + Math.cos(ang) * r);
        const ry = Math.round(coreCY + Math.sin(ang) * r * 0.9);
        fill(g, ringCol, rx - 1, ry - 1, 3, 2, 0.6 + 0.35 * fastPulse);
      }
      fill(g, coreHot, ex - 2, ey - 9 + uy, 4, 2, 0.7 + 0.3 * fastPulse);
      fill(g, 0xffffff, ex - 1, ey - 9 + uy, 2, 2, 0.85);
    }
    if (windupCharge) {
      fill(g, 0xffffff, bx - 24, ey - 14 + uy, 48, 24, 0.05 + 0.09 * fastPulse);
      fill(g, COLORS.enemyAccent, coreCX - 9, coreCY - 9, 18, 18, 0.12 + 0.2 * fastPulse);
      fill(g, COLORS.enemyAccent, fwdX(bx, fx, 30, 4), ey - 6 + uy, 4, 10, 0.35 + 0.45 * fastPulse);
    }
    if (charging) {
      // Angry bright core + motion streaks trailing behind.
      fill(g, coreGlow, coreCX - 10, coreCY - 10, 20, 20, 0.22 + 0.15 * fastPulse);
      fill(g, 0xffffff, bx - 24, ey - 14 + uy, 48, 24, 0.08);
      for (let i = 0; i < 5; i += 1) {
        const len = 14 + ((i * 7) % 12);
        const sy = ey - 16 + i * 9;
        const back = 36 + i * 2;
        fill(g, i % 2 === 0 ? coreHot : coreGlow, fwdX(bx, fx, -back - len, len), sy, len, 2, 0.45 + 0.2 * fastPulse);
        fill(g, 0xffffff, fwdX(bx, fx, -back - 2, 3), sy, 3, 2, 0.75);
      }
    }

    // Hurt flash overlay (white blocks over the main body plates).
    if (boss.hurtFlash > 0) {
      fill(g, 0xffffff, bx - 24, ey - 14 + uy, 48, 24, 0.72);
      fill(g, 0xffffff, bx - 25, ey + 15 + fy0, 50, 9, 0.6);
      fill(g, 0xffffff, headX - 9, headY + 1, 18, 8, 0.78);
      fill(g, 0xffffff, fwdX(bx, fx, 17, 14), ey - 17 + uy, 14, 11, 0.68);
      fill(g, 0xffffff, fwdX(bx, fx, -30, 13), ey - 17 + uy, 13, 11, 0.6);
      fill(g, 0xffffff, fwdX(bx, fx, 16, 15), ey + 5 + uy, 15, 9, 0.68);
    }

    // Slam windup glow under the feet.
    if (windupSlam) {
      fill(g, coreGlow, ex - 26, fy - 3, 52, 2, 0.35 + 0.4 * fastPulse);
      for (let i = 0; i < 4; i += 1) {
        fill(g, coreHot, ex - 21 + i * 14, fy - 4 - Math.round(fastPulse * 2), 2, 2, 0.5 + 0.4 * fastPulse);
      }
    }
    // Falling trail during slamJump descent.
    if (slamJump && boss.vy > 0) {
      for (let i = 0; i < 4; i += 1) {
        fill(g, coreGlow, ex - 22 + i * 12, ey - 30 - (i % 2) * 4, 3, 6, 0.35);
        fill(g, coreHot, ex - 20 + i * 12, ey - 36, 2, 4, 0.3);
      }
    }
    // Landing recovery: dust puffs + floor cracks.
    if (recoverSlam) {
      const k = clamp01(boss.stateTimer / 0.5);
      for (let i = 0; i < 6; i += 1) {
        const side = i % 2 === 0 ? -1 : 1;
        const tier = Math.floor(i / 2);
        const dist = 30 + tier * 10;
        const puffY = fy - 4 - tier * 3;
        fill(g, palette.paperDim, ex + side * dist - 3, puffY, 6 - tier, 3, 0.55 * k);
        fill(g, palette.paperMuted, ex + side * (dist + 4) - 2, puffY - 2, 4, 2, 0.4 * k);
      }
      fill(g, palette.ink, ex - 16, fy - 1, 4, 2, 0.6 * k);
      fill(g, palette.ink, ex - 10, fy, 3, 2, 0.6 * k);
      fill(g, palette.ink, ex + 7, fy, 3, 2, 0.6 * k);
      fill(g, palette.ink, ex + 12, fy - 1, 4, 2, 0.6 * k);
    }

    // Guard-broken / wall-stun: cyan tint, cracks, orbiting sparks + head stars.
    if (stunned || staggered) {
      fill(g, palette.cyan, bx - 25, ey - 15 + uy, 50, 27, 0.1 + 0.06 * Math.sin(t * 18));
      fill(g, palette.ink, bx - 20, ey - 11 + uy, 1, 4, 0.9);
      fill(g, palette.ink, bx - 19, ey - 7 + uy, 3, 1, 0.9);
      fill(g, palette.ink, bx + 17, ey - 6 + uy, 1, 5, 0.9);
      fill(g, palette.ink, bx + 15, ey - 1 + uy, 2, 1, 0.9);
      fill(g, palette.ink, coreCX + 9, coreCY + 2, 3, 1, 0.9);
      const orbits = stunned ? 6 : 4;
      for (let i = 0; i < orbits; i += 1) {
        const ang = t * (stunned ? 7 : 5) + i * ((Math.PI * 2) / orbits);
        const ox = Math.round(ex + Math.cos(ang) * 38);
        const oy = Math.round(ey - 10 + Math.sin(ang) * 16);
        const col = i % 2 === 0 ? palette.cyan : i % 3 === 0 ? palette.amber : 0xffffff;
        fill(g, col, ox - 1, oy - 1, 3, 2, 0.9);
      }
      if (stunned) {
        for (let i = 0; i < 3; i += 1) {
          const ang = t * 6 + i * 2.1;
          fill(
            g,
            i === 0 ? palette.amber : palette.cyan,
            Math.round(headX + Math.cos(ang) * 12),
            Math.round(headY - 8 + Math.sin(ang) * 3),
            2,
            2,
            0.9,
          );
        }
      }
    }

    // Phase 2: rising embers around the overheating machine.
    if (phase2) {
      for (let i = 0; i < 6; i += 1) {
        const phase = (t * 0.8 + i * 0.19) % 1;
        const ex2 = ex - 24 + i * 9 + Math.round(Math.sin(t * 3 + i) * 3);
        const ey2 = ey - 6 - phase * 26;
        fill(g, i % 2 === 0 ? COLORS.bossEmber : palette.amber, ex2, Math.round(ey2), 2, 2, (1 - phase) * 0.75);
      }
    }

    // Invulnerability shield shimmer (intro / phase shift).
    if (shielding) {
      const blink = 0.45 + 0.35 * Math.sin(t * 14);
      fill(g, palette.cyan, bx - 30, ey - 24, 60, 46, 0.06 + 0.04 * pulse);
      const sx0 = bx - 33;
      const sx1 = bx + 32;
      const sy0 = ey - 27;
      const sy1 = ey + 24;
      for (let x = sx0; x <= sx1; x += 4) {
        const a = blink * (0.5 + 0.5 * Math.abs(Math.sin(x * 0.35 + t * 3)));
        fill(g, COLORS.paleCyan, x, sy0, 2, 1, a);
        fill(g, palette.cyan, x, sy1, 2, 1, a);
      }
      for (let y = sy0; y <= sy1; y += 4) {
        const a = blink * (0.5 + 0.5 * Math.abs(Math.cos(y * 0.35 + t * 3)));
        fill(g, COLORS.paleCyan, sx0, y, 1, 2, a);
        fill(g, palette.cyan, sx1, y, 1, 2, a);
      }
    }
  }

  private drawBossDead(g: Phaser.GameObjects.Graphics, boss: Readonly<BossEntity>, ex: number, ey: number): void {
    const t = this.clockSeconds;
    const fx = boss.facing;
    const fy = Math.round(boss.floorY);
    const k = clamp01(1 - boss.stateTimer / BOSS_DEATH_TIME); // 0 at death -> 1 when timer expires
    const dying = boss.stateTimer > 0;
    const collapse = dying ? k : 1;
    const uy = Math.round(collapse * 12);
    const headDx = fx * (4 + Math.round(collapse * 7));
    const headExtraDy = Math.round(collapse * 5);
    const bx = ex;
    const headX = bx + fx * 4 + headDx;
    const headY = ey - 22 + uy + headExtraDy;
    const phase2 = boss.phase === 2;
    const coreGlow = phase2 ? COLORS.bossEmber : palette.amber;

    // Ground shadow + scorch mark.
    fill(g, palette.ink, ex - 34, fy - 2, 68, 4, 0.5);
    fill(g, palette.ink, ex - 26, fy, 52, 2, 0.35);

    // Feet / hip (stay planted).
    fill(g, palette.ink, bx - 26, ey + 8, 52, 9);
    fill(g, COLORS.bossIronDark, bx - 24, ey + 9, 48, 7);
    for (const side of [-1, 1] as const) {
      const fx0 = side === -1 ? bx - 30 : bx + 11;
      fill(g, palette.ink, fx0, ey + 13, 19, 13);
      fill(g, COLORS.bossIron, fx0 + 2, ey + 15, 15, 9);
      fill(g, COLORS.bossIronLight, fx0 + 2, ey + 15, 15, 1, 0.8);
      fill(g, palette.rustDark, fx0 + 2, ey + 22, 15, 2);
    }
    // Collapsed torso + chest plate.
    fill(g, palette.ink, bx - 26, ey - 15 + uy, 52, 27);
    fill(g, COLORS.bossIron, bx - 24, ey - 14 + uy, 48, 24);
    fill(g, COLORS.bossIronLight, bx - 24, ey - 14 + uy, 48, 2, 0.75);
    fill(g, COLORS.bossIronDark, bx - 24, ey + 4 + uy, 48, 6);
    fill(g, palette.ink, bx - 18, ey - 10 + uy, 36, 19);
    fill(g, COLORS.bossIronDark, bx - 17, ey - 9 + uy, 34, 17);
    // Limp arms.
    fill(g, palette.ink, fwdX(bx, fx, -31, 7), ey - 7 + uy + 3, 7, 10);
    fill(g, COLORS.bossIron, fwdX(bx, fx, -30, 5), ey - 6 + uy + 3, 5, 8);
    fill(g, palette.ink, fwdX(bx, fx, 15, 17), ey + 4 + uy + 2, 17, 11);
    fill(g, COLORS.bossIronDark, fwdX(bx, fx, 16, 15), ey + 5 + uy + 2, 15, 9);
    fill(g, palette.rustDark, fwdX(bx, fx, 16, 15), ey + 12 + uy + 2, 15, 2);
    // Pauldrons.
    fill(g, palette.ink, fwdX(bx, fx, -31, 15), ey - 18 + uy, 15, 13);
    fill(g, COLORS.bossIron, fwdX(bx, fx, -30, 13), ey - 17 + uy, 13, 11);
    fill(g, palette.rustDark, fwdX(bx, fx, -30, 13), ey - 8 + uy, 13, 2);
    fill(g, palette.ink, fwdX(bx, fx, 16, 16), ey - 18 + uy, 16, 13);
    fill(g, COLORS.bossIron, fwdX(bx, fx, 17, 14), ey - 17 + uy, 14, 11);
    fill(g, COLORS.bossIronLight, fwdX(bx, fx, 17, 14), ey - 17 + uy, 14, 2, 0.7);
    fill(g, palette.rustDark, fwdX(bx, fx, 17, 14), ey - 8 + uy, 14, 2);
    // Fallen head with a dead visor.
    fill(g, palette.ink, headX - 11, headY, 22, 10);
    fill(g, COLORS.bossIron, headX - 9, headY + 1, 18, 8);
    fill(g, COLORS.bossIronLight, headX - 9, headY + 1, 18, 2, 0.7);
    fill(g, palette.rustDark, headX - 9, headY + 7, 18, 2);
    fill(g, palette.ink, fwdX(headX, fx, 0, 9), headY + 3, 9, 4);
    fill(g, COLORS.bossIronDark, fwdX(headX, fx, 1, 7), headY + 4, 7, 2);
    // Horns.
    fill(g, palette.ink, fwdX(headX, fx, -13, 6), headY - 2, 6, 4);
    fill(g, palette.rust, fwdX(headX, fx, -12, 4), headY - 2, 4, 2, 0.8);
    fill(g, palette.ink, fwdX(headX, fx, 8, 7), headY - 2, 7, 4);
    fill(g, palette.rust, fwdX(headX, fx, 9, 5), headY - 2, 5, 2, 0.8);
    // Moss clinging to the wreck.
    fill(g, palette.moss, fwdX(bx, fx, 19, 9), ey - 19 + uy, 9, 2, 0.9);
    fill(g, palette.moss, bx - 24, ey - 14 + uy, 9, 2, 0.85);
    fill(g, palette.mossDark, bx + 14, ey + 1 + uy, 8, 5, 0.9);
    fill(g, palette.moss, bx + 15, ey + 2 + uy, 6, 3, 0.8);
    for (let i = 0; i < BOSS_VINE_X.length; i += 1) {
      const vx = BOSS_VINE_X[i]!;
      const len = BOSS_VINE_LEN[i]!;
      fill(g, palette.mossDark, bx + vx, ey - 13 + uy, 2, len, 0.8);
      fill(g, palette.moss, bx + vx, ey - 13 + uy, 1, len, 0.8);
    }
    // Dead, cracked core.
    const coreCX = bx + fx * 3;
    const coreCY = ey - 3 + uy;
    fill(g, palette.ink, coreCX - 7, coreCY - 5, 14, 10);
    fill(g, palette.ink, coreCX - 5, coreCY - 7, 10, 14);
    fill(g, COLORS.bossIronDark, coreCX - 5, coreCY - 4, 10, 8, 0.9);
    fill(g, COLORS.bossIronDark, coreCX - 4, coreCY - 5, 8, 10, 0.9);
    fill(g, palette.ink, coreCX - 3, coreCY - 3, 2, 1);
    fill(g, palette.ink, coreCX - 1, coreCY - 2, 1, 3);
    fill(g, palette.ink, coreCX, coreCY + 1, 2, 1);
    fill(g, palette.ink, coreCX + 2, coreCY - 2, 1, 2);

    if (dying) {
      // Rapid white/ember flicker over the collapsing machine.
      const flicker = Math.sin(k * 52 + boss.age * 3) > 0;
      const flicker2 = Math.sin(k * 37 + 1.3) > 0.3;
      if (flicker) {
        fill(g, 0xffffff, bx - 24, ey - 14 + uy, 48, 24, 0.5 * (1 - k));
        fill(g, 0xffffff, headX - 9, headY + 1, 18, 8, 0.55 * (1 - k));
        fill(g, 0xffffff, fwdX(bx, fx, 17, 14), ey - 17 + uy, 14, 11, 0.45 * (1 - k));
      } else if (flicker2) {
        fill(g, COLORS.bossEmber, bx - 24, ey - 14 + uy, 48, 24, 0.4 * (1 - k));
        fill(g, palette.amber, headX - 9, headY + 1, 18, 8, 0.4 * (1 - k));
      }
      // Expanding white-hot detonation around the core.
      const burstA = clamp01((k - 0.05) / 0.2) * (1 - clamp01((k - 0.35) / 0.3));
      if (burstA > 0.01) {
        const r = Math.round(6 + k * 26);
        fill(g, 0xffffff, ex - r, ey - 8 - r, r * 2, r * 2, burstA * 0.55);
        fill(g, coreGlow, ex - r - 4, ey - 8 - r - 2, r * 2 + 8, r * 2 + 4, burstA * 0.25);
      }
      // Explosion wisps flying outward (deterministic angles).
      const e = 1 - k;
      for (let i = 0; i < 16; i += 1) {
        const ang = i * 2.399 + 0.4;
        const speed = 34 + (i % 5) * 16;
        const dist = e * speed * 1.6;
        const px2 = Math.round(ex + Math.cos(ang) * dist);
        const py2 = Math.round(ey - 6 + Math.sin(ang) * dist * 0.8 - e * 6);
        const size = i % 4 === 0 ? 3 : i % 3 === 0 ? 2 : 1;
        const col =
          i % 4 === 0 ? 0xffffff : i % 4 === 1 ? COLORS.bossEmber : i % 4 === 2 ? palette.amber : COLORS.paleAmber;
        fill(g, col, px2, py2, size, size, Math.max(0, 0.95 - k * 0.9));
      }
      // Rising smoke.
      for (let i = 0; i < 5; i += 1) {
        const rise = e * (18 + i * 5);
        fill(g, palette.paperMuted, ex - 20 + i * 10, Math.round(ey - 16 - rise), 5, 4, (1 - k) * 0.5);
        fill(g, palette.paperDim, ex - 18 + i * 10, Math.round(ey - 18 - rise), 3, 2, (1 - k) * 0.35);
      }
    } else {
      // Permanent wreck husk: dimmed, cracked, one smoldering ember.
      fill(g, palette.ink, bx - 31, ey - 8, 63, 36, 0.32);
      if (Math.sin(t * 3) > 0.3) {
        fill(g, COLORS.bossEmber, coreCX - 1, coreCY, 2, 1, 0.6);
        fill(g, palette.paperMuted, ex - 4, Math.round(fy - 8 - ((t * 5) % 10)), 2, 2, 0.3);
      } else {
        fill(g, palette.amberDim, coreCX - 1, coreCY, 1, 1, 0.5);
      }
    }
  }

  // --- Projectiles --------------------------------------------------------------

  private drawProjectiles(
    g: Phaser.GameObjects.Graphics,
    projectiles: readonly ProjectileSnapshot[],
  ): void {
    const t = this.clockSeconds;
    for (const p of projectiles) {
      if (p.kind === 'shockwave') {
        this.drawShockwave(g, p, t);
        continue;
      }
      if (p.kind === 'bolt') {
        this.drawBolt(g, p, t);
        continue;
      }
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const speed = Math.hypot(p.vx, p.vy);
      const ux = speed > 1e-3 ? p.vx / speed : 1;
      const uy = speed > 1e-3 ? p.vy / speed : 0;

      // Trail pixels behind the orb along its velocity.
      for (let i = 4; i >= 1; i -= 1) {
        const d = i * 2.6;
        const tx = Math.round(x - ux * d);
        const ty = Math.round(y - uy * d);
        const size = i <= 2 ? 2 : 1;
        const half = size >> 1;
        fill(
          g,
          i % 2 === 0 ? palette.mossLight : palette.amberDim,
          tx - half,
          ty - half,
          size,
          size,
          Math.max(0.08, 0.5 - i * 0.09),
        );
      }

      // Pulsing spore glow.
      const glow = 0.14 + 0.1 * Math.sin(t * 16 + p.id);
      fill(g, palette.amber, x - 4, y - 4, 8, 8, glow);

      // Orb: dark 1-2px outline + amber/green body + hot core.
      fill(g, palette.ink, x - 3, y - 2, 6, 4);
      fill(g, palette.ink, x - 2, y - 3, 4, 6);
      fill(g, palette.mossLight, x - 2, y - 2, 4, 4);
      fill(g, palette.amber, x - 2, y - 1, 4, 2);
      fill(g, COLORS.paleAmber, x - 1, y - 1, 2, 2);
      fill(g, 0xffffff, x - 1 + Math.round(ux), y - 1 + Math.round(uy), 1, 1, 0.9);
    }
  }

  /** Drone security bolt: fast cyan/white dart with a short amber tail. */
  private drawBolt(
    g: Phaser.GameObjects.Graphics,
    p: Readonly<ProjectileSnapshot>,
    t: number,
  ): void {
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    const speed = Math.hypot(p.vx, p.vy);
    const ux = speed > 1e-3 ? p.vx / speed : 1;
    const uy = speed > 1e-3 ? p.vy / speed : 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 32 + p.id);
    for (let i = 4; i >= 1; i -= 1) {
      const d = i * 2.8;
      const tx = Math.round(x - ux * d);
      const ty = Math.round(y - uy * d);
      const size = i <= 2 ? 2 : 1;
      const half = size >> 1;
      fill(
        g,
        i % 2 === 0 ? palette.cyan : palette.amberDim,
        tx - half,
        ty - half,
        size,
        size,
        Math.max(0.08, 0.55 - i * 0.1),
      );
    }
    fill(g, palette.cyan, x - 4, y - 4, 8, 8, 0.1 + 0.12 * pulse);
    fill(g, palette.ink, x - 2, y - 2, 4, 4, 0.95);
    fill(g, palette.cyan, x - 1, y - 1, 2, 2, 0.95);
    fill(g, 0xffffff, x - 1 + Math.round(ux), y - 1 + Math.round(uy), 1, 1, 0.95);
    fill(g, COLORS.paleCyan, x - 1 - Math.round(ux), y - 1 - Math.round(uy), 1, 1, 0.7);
  }

  /** Low jagged ground wave for the boss slam shockwave (amber -> rust, bright crest). */
  private drawShockwave(
    g: Phaser.GameObjects.Graphics,
    p: Readonly<ProjectileSnapshot>,
    t: number,
  ): void {
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    const dir: 1 | -1 = p.vx >= 0 ? 1 : -1;
    const pulse = 0.5 + 0.5 * Math.sin(t * 24 + p.id);
    const lift = pulse > 0.6 ? 1 : 0;

    // Soft ember glow + ground ink base.
    fill(g, COLORS.bossEmber, x - 10, y - 5, 20, 10, 0.08 + 0.06 * pulse);
    fill(g, palette.ink, x - 8, y + 3, 16, 2, 0.85);
    // Trailing dust pixel behind the wave.
    fill(g, palette.paperMuted, fwdX(x, dir, -13, 3), y + 3, 3, 1, 0.45);

    // Tail -> body gradient (rust to amber) with a curling bright crest.
    fill(g, palette.rustDark, fwdX(x, dir, -11, 4), y, 4, 3, 0.95);
    fill(g, palette.rustDark, fwdX(x, dir, -8, 15), y + 1, 15, 3);
    fill(g, palette.rust, fwdX(x, dir, -6, 13), y, 13, 3);
    fill(g, palette.amberDim, fwdX(x, dir, -4, 10), y - 2, 10, 3);
    fill(g, palette.amber, fwdX(x, dir, -2, 8), y - 4, 8, 3);
    fill(g, palette.amber, fwdX(x, dir, 0, 6), y - 6, 6, 2);
    fill(g, COLORS.paleAmber, fwdX(x, dir, 1, 4), y - 7 - lift, 4, 2);
    fill(g, 0xffffff, fwdX(x, dir, 2, 2), y - 8 - lift, 2, 1, 0.95);

    // Foam pixels flicking off the crest + inner dark curl.
    fill(g, COLORS.paleAmber, fwdX(x, dir, 4, 2), y - 5 + lift, 2, 1, 0.85 - 0.3 * pulse);
    fill(g, palette.amber, fwdX(x, dir, -1, 2), y - 9 - lift, 2, 1, 0.7);
    fill(g, palette.rustDark, fwdX(x, dir, -3, 3), y - 1, 3, 2, 0.85);
    fill(g, palette.amberDim, fwdX(x, dir, -6, 2), y - 2, 2, 2, 0.6);
  }

  // --- Player -------------------------------------------------------------------

  private drawPlayer(
    g: Phaser.GameObjects.Graphics,
    s: Readonly<PlayerSnapshot>,
    px: number,
    py: number,
  ): void {
    if (s.state === 'dead') {
      this.drawPlayerDead(g, s, px, py);
      return;
    }
    if (s.momentum.ready) this.drawMomentumAura(g, px, py);

    // Invulnerability blink; keep a faint ghost on the off frames.
    const blinkOff = s.invuln > 0 && Math.floor(s.invuln * 16) % 2 === 0;
    if (blinkOff) {
      fill(g, COLORS.playerBody, px - 5, py - 10, 10, 15, 0.16);
      fill(g, COLORS.visor, px - 3, py - 8, 5, 2, 0.2);
    } else {
      this.drawPlayerBody(g, s, px, py);
    }

    if (!blinkOff && (s.state === 'hurt' || s.hurtTimer > 0)) {
      this.drawPlayerHurtFlash(g, px, py);
    }
    this.drawPlayerAttack(g, s, px, py);
  }

  private drawPlayerBody(
    g: Phaser.GameObjects.Graphics,
    s: Readonly<PlayerSnapshot>,
    px: number,
    py: number,
  ): void {
    // Dash afterimages.
    if (s.state === 'dashing') {
      const dir = s.vx >= 0 ? 1 : -1;
      g.fillStyle(COLORS.visor, 0.14);
      g.fillRect(px - 5 - dir * 11, py - 11, 10, 22);
      g.fillStyle(COLORS.visor, 0.26);
      g.fillRect(px - 5 - dir * 6, py - 11, 10, 22);
    }

    // Scarf trailing behind the facing direction (longer at speed).
    const speed = Math.abs(s.vx);
    const scarfLen = speed > 140 ? 6 : 4;
    g.fillStyle(COLORS.scarf, 1);
    if (s.facing === 1) {
      g.fillRect(px - 5 - scarfLen, py - 1, scarfLen, 2);
      g.fillRect(px - 5 - scarfLen - 2, py, 2, 1);
      if (speed > 140) g.fillRect(px - 5 - scarfLen - 1, py - 2, 1, 1);
    } else {
      g.fillRect(px + 5, py - 1, scarfLen, 2);
      g.fillRect(px + 5 + scarfLen, py, 2, 1);
      if (speed > 140) g.fillRect(px + 5 + scarfLen, py - 2, 1, 1);
    }

    // Legs.
    g.fillStyle(COLORS.playerShade, 1);
    g.fillRect(px - 5, py + 5, 4, 5);
    g.fillRect(px + 1, py + 5, 4, 5);
    g.fillStyle(COLORS.playerShoe, 1);
    g.fillRect(px - 5, py + 9, 4, 2);
    g.fillRect(px + 1, py + 9, 4, 2);

    // Torso + hood.
    g.fillStyle(COLORS.playerBody, 1);
    g.fillRect(px - 5, py - 6, 10, 11);
    g.fillStyle(COLORS.playerHood, 1);
    g.fillRect(px - 5, py - 11, 10, 6);
    g.fillStyle(0xffffff, 0.35);
    g.fillRect(px - 5, py - 11, 10, 1);

    // Visor on the facing side.
    const visorX = s.facing === 1 ? px + 1 : px - 4;
    g.fillStyle(COLORS.visorFrame, 1);
    g.fillRect(visorX - 1, py - 9, 5, 4);
    g.fillStyle(COLORS.visor, 1);
    g.fillRect(visorX, py - 8, 3, 2);
    g.fillStyle(0xffffff, 0.8);
    g.fillRect(s.facing === 1 ? visorX + 2 : visorX, py - 8, 1, 1);

    // Belt.
    g.fillStyle(COLORS.belt, 1);
    g.fillRect(px - 5, py + 2, 10, 2);
    g.fillStyle(COLORS.beltDark, 1);
    g.fillRect(px - 5, py + 4, 10, 1);
  }

  private drawPlayerDead(
    g: Phaser.GameObjects.Graphics,
    s: Readonly<PlayerSnapshot>,
    px: number,
    py: number,
  ): void {
    const fx = s.facing;
    const b = py + 10; // resting line near the feet

    // Soft dust shadow.
    fill(g, palette.ink, px - 10, b, 20, 2, 0.45);
    // Legs trailing behind the torso.
    fill(g, COLORS.playerShade, fwdX(px, fx, -10, 3), b - 4, 3, 2, 0.7);
    fill(g, COLORS.playerShoe, fwdX(px, fx, -12, 3), b - 3, 3, 2, 0.65);
    // Scarf trailing at the back.
    fill(g, COLORS.scarf, fwdX(px, fx, -12, 5), b - 6, 5, 2, 0.55);
    // Torso lying on its side.
    fill(g, palette.ink, fwdX(px, fx, -8, 12), b - 7, 12, 7, 0.72);
    fill(g, COLORS.playerBody, fwdX(px, fx, -7, 10), b - 6, 10, 5, 0.6);
    fill(g, COLORS.playerShade, fwdX(px, fx, -7, 10), b - 2, 10, 1, 0.6);
    fill(g, COLORS.belt, fwdX(px, fx, -3, 2), b - 6, 2, 5, 0.55);
    // Hood at the front.
    fill(g, palette.ink, fwdX(px, fx, 1, 8), b - 9, 8, 8, 0.78);
    fill(g, COLORS.playerHood, fwdX(px, fx, 2, 6), b - 8, 6, 6, 0.55);
    // Dim visor.
    fill(g, COLORS.visorFrame, fwdX(px, fx, 3, 4), b - 6, 4, 2, 0.85);
    fill(g, COLORS.visor, fwdX(px, fx, 4, 2), b - 6, 2, 1, 0.35);

    // Rising wisp pixels (purely visual).
    const t = this.clockSeconds;
    for (let i = 0; i < 3; i += 1) {
      const phase = (t * 0.7 + i * 0.33) % 1;
      const wx = px - 5 + i * 5 + Math.round(Math.sin(t * 3 + i) * 1.5);
      const wy = Math.round(py - 6 - phase * 14);
      fill(g, i === 1 ? palette.cyan : palette.paperDim, wx, wy, 1, 1, (1 - phase) * 0.55);
    }
  }

  private drawMomentumAura(g: Phaser.GameObjects.Graphics, px: number, py: number): void {
    const t = this.clockSeconds;
    const pulse = 0.65 + 0.35 * Math.sin(t * 14);
    // Orbiting cyan/amber energy pixels.
    for (let i = 0; i < 6; i += 1) {
      const ang = t * 4.2 + i * (Math.PI / 3);
      const ox = Math.round(px + Math.cos(ang) * 12);
      const oy = Math.round(py - 1 + Math.sin(ang) * 13);
      fill(g, i % 2 === 0 ? palette.cyan : palette.amber, ox, oy, 2, 1, 0.55 + 0.35 * pulse);
    }
    // Rising energy ticks.
    for (let i = 0; i < 3; i += 1) {
      const phase = (t * 1.8 + i * 0.37) % 1;
      fill(g, palette.cyan, px - 7 + i * 7, Math.round(py - 2 - phase * 14), 1, 2, (1 - phase) * 0.7);
    }
    // Ring hints at the feet.
    fill(g, palette.cyan, px - 9, py + 11, 3, 1, 0.45 * pulse);
    fill(g, palette.cyan, px + 6, py + 11, 3, 1, 0.45 * pulse);
  }

  private drawPlayerHurtFlash(g: Phaser.GameObjects.Graphics, px: number, py: number): void {
    const pulse = 0.55 + 0.35 * Math.sin(this.clockSeconds * 40);
    // White flash blocks aligned with torso/hood/legs.
    fill(g, 0xffffff, px - 5, py - 11, 10, 6, pulse);
    fill(g, 0xffffff, px - 5, py - 5, 10, 8, pulse * 0.8);
    fill(g, 0xffffff, px - 5, py + 5, 4, 4, pulse * 0.6);
    fill(g, 0xffffff, px + 1, py + 5, 4, 4, pulse * 0.6);
    // Danger-red edge pixels.
    fill(g, palette.danger, px - 6, py - 12, 12, 1, 0.8);
    fill(g, palette.danger, px - 6, py + 11, 12, 1, 0.8);
    fill(g, palette.danger, px - 8, py - 7, 2, 1, 0.8);
    fill(g, palette.danger, px + 7, py - 2, 2, 1, 0.8);
    fill(g, 0xffffff, px + 8, py - 9, 1, 2, 0.8);
  }

  private drawPlayerAttack(
    g: Phaser.GameObjects.Graphics,
    s: Readonly<PlayerSnapshot>,
    px: number,
    py: number,
  ): void {
    const a = s.attack;
    if (a.phase === 'none' || a.step === 0 || s.state === 'dead') return;

    const step = a.step;
    const fx = s.facing;
    const def = ATTACKS[step];
    const momentum = a.momentum;
    const isFinisher = step === 3;
    const mainColor = momentum ? palette.cyan : palette.amber;
    const coreColor = momentum ? COLORS.paleCyan : COLORS.paleAmber;
    const edgeColor = momentum ? COLORS.deepCyan : palette.amberDim;
    const streakColor = momentum ? 0xffffff : 0xffd98a;

    // Geometry from the authoritative hitbox while active, otherwise from ATTACKS.
    const hb = a.hitbox;
    const reach = hb
      ? (hb.x - px) * fx + hb.halfW
      : def.hitbox.offsetX + def.hitbox.halfW + (momentum ? 4 + MOMENTUM_REACH_BONUS : 0);
    const halfH = hb ? hb.halfH : def.hitbox.halfH + (momentum ? MOMENTUM_HEIGHT_BONUS : 0);
    const cy = py + def.hitbox.offsetY;
    let rx = Math.max(10, reach * 0.8) + (momentum ? 2 : 0);
    const ry = Math.min(rx * 1.06, Math.max(8, halfH * 1.3)) + (momentum ? 2 : 0);
    if (isFinisher) rx *= 1.06;

    // Sweep angles: 0 = forward, negative = up, positive = down (screen y grows down).
    let a0: number;
    let a1: number;
    if (step === 1) {
      a0 = 0.75; // lower-front -> up-forward: rising slash
      a1 = -1.45;
    } else if (step === 2) {
      a0 = -1.45; // up-forward -> down-forward: falling slash
      a1 = 1.0;
    } else {
      a0 = -1.7; // wide finisher sweep
      a1 = 1.25;
    }
    if (momentum) {
      a0 += a0 < 0 ? -0.12 : 0.12;
      a1 += a1 < 0 ? -0.12 : 0.12;
    }

    const progress = 1 - clamp01(a.timer / Math.max(a.total, 1e-4));

    if (a.phase === 'startup') {
      // Small gathering glint in front of the player.
      const gx = px + fx * (9 + Math.round(progress * 3));
      const gy = cy - 2 + (isFinisher ? -2 : 0);
      const alpha = 0.55 + 0.45 * progress;
      const r = progress > 0.55 ? 2 : 1;
      fill(g, mainColor, gx - r, gy, r * 2 + 1, 1, alpha * 0.9);
      fill(g, mainColor, gx, gy - r, 1, r * 2 + 1, alpha * 0.9);
      fill(g, coreColor, gx - r, gy, 1, 1, alpha);
      fill(g, coreColor, gx + r, gy, 1, 1, alpha);
      fill(g, coreColor, gx, gy - r, 1, 1, alpha);
      fill(g, coreColor, gx, gy + r, 1, 1, alpha);
      fill(g, 0xffffff, gx, gy, 1, 1, alpha);
      if (momentum || isFinisher) {
        fill(g, streakColor, gx - r - 1, gy - r - 1, 1, 1, alpha * 0.7);
        fill(g, streakColor, gx + r + 1, gy + r + 1, 1, 1, alpha * 0.7);
        fill(g, streakColor, gx - r - 1, gy + r + 1, 1, 1, alpha * 0.5);
        fill(g, streakColor, gx + r + 1, gy - r - 1, 1, 1, alpha * 0.5);
      }
      return;
    }

    if (a.phase === 'active') {
      const headT = 0.45 + 0.55 * progress;
      const to = lerpNum(a0, a1, headT);
      const thickness = momentum || isFinisher ? 3 : 2;
      if (isFinisher) {
        // Extra inner crescent gives the finisher a wider, heavier read.
        this.drawSlashArc(
          g,
          px,
          cy,
          fx,
          rx * 0.72,
          ry * 0.76,
          lerpNum(a0, a1, 0.14),
          lerpNum(to, a0, 0.3),
          2,
          0.55,
          mainColor,
          coreColor,
          edgeColor,
          false,
        );
      }
      this.drawSlashArc(g, px, cy, fx, rx, ry, a0, to, thickness, 1, mainColor, coreColor, edgeColor, momentum);

      // Bright leading tip.
      const tipX = Math.round(px + fx * Math.cos(to) * rx);
      const tipY = Math.round(cy + Math.sin(to) * ry);
      fill(g, coreColor, tipX - 1, tipY - 1, 3, 3, 0.95);
      fill(g, streakColor, tipX, tipY, 1, 1, 1);
      fill(g, mainColor, tipX - 2, tipY, 1, 1, 0.8);
      fill(g, mainColor, tipX + 2, tipY, 1, 1, 0.8);
      fill(g, mainColor, tipX, tipY - 2, 1, 1, 0.8);
      fill(g, mainColor, tipX, tipY + 2, 1, 1, 0.8);
      if (momentum) {
        this.drawMomentumSlashExtras(g, px, py, fx, cy, rx, ry, a0, to, streakColor);
      }
      return;
    }

    // Recovery: fading short arc at the end of the sweep.
    const remain = clamp01(a.timer / Math.max(a.total, 1e-4));
    const tailStart = lerpNum(a0, a1, 0.7 + 0.25 * (1 - remain));
    const thickness = momentum || isFinisher ? 3 : 2;
    const alpha = 0.55 * remain;
    if (isFinisher) {
      this.drawSlashArc(
        g,
        px,
        cy,
        fx,
        rx * 0.72,
        ry * 0.76,
        lerpNum(a0, a1, 0.78),
        lerpNum(a0, a1, 0.95),
        2,
        alpha * 0.7,
        mainColor,
        coreColor,
        edgeColor,
        false,
      );
    }
    this.drawSlashArc(
      g,
      px,
      cy,
      fx,
      rx,
      ry,
      tailStart,
      a1,
      thickness,
      alpha,
      mainColor,
      coreColor,
      edgeColor,
      momentum && remain > 0.5,
    );
    if (momentum) {
      // Lingering cyan embers along the outer arc.
      for (let i = 0; i < 4; i += 1) {
        const ang = lerpNum(a0, a1, 0.78 + i * 0.05);
        const rr = 1.14 + (i % 2) * 0.08;
        fill(
          g,
          i % 2 === 0 ? palette.cyan : streakColor,
          Math.round(px + fx * Math.cos(ang) * rx * rr),
          Math.round(cy + Math.sin(ang) * ry * rr),
          1,
          1,
          alpha * 0.9,
        );
      }
    }
  }

  private drawSlashArc(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    fx: 1 | -1,
    rx: number,
    ry: number,
    a0: number,
    a1: number,
    thickness: number,
    alpha: number,
    mainColor: number,
    coreColor: number,
    edgeColor: number,
    streak: boolean,
  ): void {
    if (alpha <= 0.01) return;
    const sweep = Math.abs(a1 - a0);
    const arcLen = sweep * Math.max(rx, ry);
    const steps = Math.max(6, Math.ceil(arcLen / 1.8));

    // Three passes: dim outer glow, main body, pale inner core.
    for (let pass = 0; pass < 3; pass += 1) {
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const ang = lerpNum(a0, a1, t);
        const shape = Math.pow(Math.sin(t * Math.PI), 0.65);
        let rrx = rx;
        let rry = ry;
        let size: number;
        let color: number;
        let a: number;
        if (pass === 0) {
          rrx += 2;
          rry += 1.5;
          size = 1 + Math.round((thickness + 1) * shape);
          color = edgeColor;
          a = alpha * 0.34;
        } else if (pass === 1) {
          size = 1 + Math.round((thickness - 0.3) * shape);
          color = mainColor;
          a = alpha * 0.92;
        } else {
          rrx -= 1.2;
          rry -= 0.9;
          size = Math.max(1, Math.round(shape * (thickness - 1)));
          color = coreColor;
          a = alpha * 0.92;
          if (size <= 1 && i % 2 === 1) continue;
        }
        const half = Math.floor(size / 2);
        const x = Math.round(cx + fx * Math.cos(ang) * rrx) - half;
        const y = Math.round(cy + Math.sin(ang) * rry) - half;
        fill(g, color, x, y, size, size, a);
        if (pass === 1 && streak && i % 2 === 0) {
          // Extra outer streak pixels for momentum slashes.
          const extra = 4 + (i % 3);
          const sx = Math.round(cx + fx * Math.cos(ang) * (rrx + extra));
          const sy = Math.round(cy + Math.sin(ang) * (rry + extra - 1));
          fill(g, i % 4 === 0 ? 0xffffff : palette.cyan, sx, sy, 1, 1, alpha * 0.75);
        }
      }
    }
  }

  private drawMomentumSlashExtras(
    g: Phaser.GameObjects.Graphics,
    px: number,
    py: number,
    fx: 1 | -1,
    cy: number,
    rx: number,
    ry: number,
    a0: number,
    head: number,
    streakColor: number,
  ): void {
    // Speed streaks trailing behind the player.
    for (let i = 0; i < 3; i += 1) {
      const len = 9 + i * 3;
      const y = py - 8 + i * 6;
      fill(g, palette.cyan, fwdX(px, fx, -(14 + len), len), y, len, 1, 0.5 - i * 0.08);
      fill(g, streakColor, fwdX(px, fx, -16, 2), y, 2, 1, 0.85);
    }
    // Extra outer arc sparks trailing the leading edge.
    for (let i = 0; i < 5; i += 1) {
      const ang = lerpNum(a0, head, (i + 0.5) / 5.5);
      const rr = 1.27 + (i % 2) * 0.1;
      const sx = Math.round(px + fx * Math.cos(ang) * rx * rr);
      const sy = Math.round(cy + Math.sin(ang) * ry * rr);
      fill(g, i % 2 === 0 ? 0xffffff : palette.cyan, sx, sy, i % 2 === 0 ? 1 : 2, 1, 0.8);
    }
    // Cyan glint on the front hand.
    fill(g, 0xffffff, fwdX(px, fx, 4, 2), py - 5, 2, 2, 0.85);
  }

  // --- Static tile layer (M1 look, unchanged) ---------------------------------

  private buildStaticLayer(): void {
    const g = this.scene.add.graphics().setDepth(0);
    const grid = this.level.grid;
    const ts = grid.tileSize;
    const width = grid.widthPx;
    const height = grid.heightPx;
    const theme = this.theme;

    g.fillStyle(theme.background, 1);
    g.fillRect(0, 0, width, height);

    const backdropTheme = isIndustrialTheme(this.stageTheme);
    if (backdropTheme) drawThemeBackdrop(g, this.stageTheme, width, height);

    // Large checkerboard gives a sense of speed without visual noise. On the
    // illustrated surface/steel backdrops it is reduced to a faint overlay.
    const cell = 32;
    const checkerAlpha = backdropTheme ? 0.12 : 1;
    for (let cx = 0; cx < width; cx += cell) {
      for (let cy = 0; cy < height; cy += cell) {
        const even = ((cx / cell) | 0) % 2 === ((cy / cell) | 0) % 2;
        g.fillStyle(even ? theme.checkerA : theme.checkerB, checkerAlpha);
        g.fillRect(cx + 1, cy + 1, cell - 1, cell - 1);
      }
    }
    g.fillStyle(theme.gridLine, backdropTheme ? 0.5 : 1);
    for (let x = 0; x <= width; x += cell) g.fillRect(x, 0, 1, height);
    for (let y = 0; y <= height; y += cell) g.fillRect(0, y, width, 1);

    // World frame.
    g.fillStyle(theme.border, 1);
    g.fillRect(0, 0, width, 2);
    g.fillRect(0, height - 2, width, 2);
    g.fillRect(0, 0, 2, height);
    g.fillRect(width - 2, 0, 2, height);

    for (let ty = 0; ty < grid.rows; ty += 1) {
      for (let tx = 0; tx < grid.cols; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        if (kind === TileKind.Solid) this.drawSolidTile(g, grid, tx, ty, ts);
        else if (kind === TileKind.Anchor) this.drawAnchorTile(g, tx, ty, ts);
        else if (kind === TileKind.Hazard) this.drawHazardTile(g, tx, ty, ts);
        else if (kind === TileKind.Goal) this.drawGoalBase(g, tx, ty, ts);
      }
    }
  }

  private drawSolidTile(g: Phaser.GameObjects.Graphics, grid: TileGrid, tx: number, ty: number, ts: number): void {
    const x = tx * ts;
    const y = ty * ts;
    const theme = this.theme;

    g.fillStyle(theme.tileBody, 1);
    g.fillRect(x, y, ts, ts);

    const upSolid = isSolidKind(grid.tileAt(tx, ty - 1));
    const leftSolid = isSolidKind(grid.tileAt(tx - 1, ty));

    if (!upSolid) {
      g.fillStyle(theme.tileEdgeLight, 1);
      g.fillRect(x, y, ts, 1);
      g.fillStyle(theme.tileEdge, 1);
      g.fillRect(x, y + 1, ts, 2);
    } else {
      g.fillStyle(theme.tileShade, 1);
      g.fillRect(x, y, ts, 1);
      g.fillStyle(theme.tileRivet, 1);
      g.fillRect(x + 3, y + 3, 1, 1);
      g.fillRect(x + ts - 4, y + 3, 1, 1);
    }

    if (!leftSolid) {
      g.fillStyle(theme.tileSide, 1);
      g.fillRect(x, y, 1, ts);
    }

    // Panel inset to read as constructed grey-box blocks.
    g.fillStyle(theme.tileInset, 1);
    g.fillRect(x + 3, y + 5, ts - 7, ts - 9);
    g.fillStyle(theme.tileInsetHi, 1);
    g.fillRect(x + 3, y + 5, ts - 7, 1);

    g.fillStyle(theme.tileShade, 1);
    g.fillRect(x + ts - 1, y + 1, 1, ts - 1);
    g.fillRect(x + 1, y + ts - 1, ts - 1, 1);

    // M5 industrial dressing: bolts, panel seams and occasional rust streaks.
    if (isIndustrialTheme(this.stageTheme)) {
      const seed = (tx * 7 + ty * 13) & 3;
      g.fillStyle(theme.tileRivet, 0.95);
      g.fillRect(x + 4, y + ts - 5, 2, 2);
      g.fillRect(x + ts - 6, y + ts - 5, 2, 2);
      if (upSolid && leftSolid) {
        g.fillStyle(theme.tileInsetHi, 0.45);
        g.fillRect(x + 5, y + 8, ts - 11, 1);
        g.fillRect(x + 8, y + 5, 1, ts - 13);
      }
      if (seed === 0) {
        g.fillStyle(palette.rustDark, 0.6);
        g.fillRect(x + 5, y + 8, 1, 4);
        g.fillRect(x + 6, y + 12, 1, 2);
      } else if (seed === 2) {
        g.fillStyle(palette.rust, 0.45);
        g.fillRect(x + ts - 6, y + 7, 1, 3);
      }
      if (this.stageTheme === 'surface' && upSolid && !leftSolid) {
        g.fillStyle(theme.tileEdgeLight, 0.55);
        g.fillRect(x + 1, y + 2, 1, 3);
      }
    }
  }

  /** Static unpowered anchor frame; the lit amber core is drawn dynamically once the hook is held. */
  private drawAnchorTile(g: Phaser.GameObjects.Graphics, tx: number, ty: number, ts: number): void {
    const x = tx * ts;
    const y = ty * ts;

    g.fillStyle(0x151f23, 1);
    g.fillRect(x, y, ts, ts);
    g.fillStyle(0x2e3f45, 1);
    g.fillRect(x, y, ts, 1);
    g.fillRect(x, y + ts - 1, ts, 1);
    g.fillRect(x, y, 1, ts);
    g.fillRect(x + ts - 1, y, 1, ts);
    g.fillStyle(0x1d2b31, 1);
    g.fillRect(x + 2, y + 2, ts - 4, ts - 4);

    // Dormant diamond core: dark slate, no amber, clearly "off".
    g.fillStyle(0x31464d, 1);
    g.fillRect(x + 7, y + 3, 2, 2);
    g.fillRect(x + 5, y + 5, 6, 2);
    g.fillRect(x + 3, y + 7, 10, 2);
    g.fillRect(x + 5, y + 9, 6, 2);
    g.fillRect(x + 7, y + 11, 2, 2);
    g.fillStyle(0x415b63, 1);
    g.fillRect(x + 7, y + 7, 2, 2);
  }

  private drawHazardTile(g: Phaser.GameObjects.Graphics, tx: number, ty: number, ts: number): void {
    const x = tx * ts;
    const y = ty * ts;
    if (isIndustrialTheme(this.stageTheme)) {
      // Exposed rebar / broken girder spikes in the construction theme.
      const base = this.stageTheme === 'steel' ? 0x2a3042 : 0x3a3c38;
      g.fillStyle(base, 1);
      g.fillRect(x, y + 13, ts, 3);
      g.fillStyle(palette.ink, 0.8);
      g.fillRect(x, y + 15, ts, 1);
      for (let i = 0; i < 4; i += 1) {
        const sx = x + 1 + i * 4;
        const top = y + 5 + (i % 2) * 2;
        g.fillStyle(COLORS.hazardBody, 1);
        g.fillRect(sx, top + 3, 2, y + 16 - (top + 3));
        g.fillStyle(COLORS.hazardMid, 1);
        g.fillRect(sx, top, 2, 4);
        g.fillRect(sx + (i % 2 === 0 ? 2 : -1), top + 3, 2, 2);
        g.fillStyle(COLORS.hazardBright, 1);
        g.fillRect(sx + 1, top, 1, 2);
        g.fillStyle(COLORS.hazardDark, 1);
        g.fillRect(sx + 2, top + 5, 1, 4);
      }
      g.fillStyle(COLORS.siteYellow, 0.7);
      g.fillRect(x, y + 13, ts, 1);
      return;
    }
    for (let i = 0; i < 4; i += 1) {
      const sx = x + i * 4;
      g.fillStyle(COLORS.hazardBody, 1);
      g.fillRect(sx, y + 12, 4, 4);
      g.fillStyle(COLORS.hazardMid, 1);
      g.fillRect(sx + 1, y + 8, 2, 4);
      g.fillRect(sx, y + 11, 4, 1);
      g.fillStyle(COLORS.hazardBright, 1);
      g.fillRect(sx + 1, y + 8, 1, 2);
      g.fillStyle(COLORS.hazardDark, 1);
      g.fillRect(sx, y + 15, 4, 1);
      g.fillRect(sx + 3, y + 12, 1, 3);
    }
  }

  private drawGoalBase(g: Phaser.GameObjects.Graphics, tx: number, ty: number, ts: number): void {
    const x = tx * ts;
    const y = ty * ts;
    g.fillStyle(0x143029, 1);
    g.fillRect(x + 2, y + 2, ts - 4, ts - 4);
    g.fillStyle(0x3f7a66, 1);
    g.fillRect(x + 2, y + 2, ts - 4, 1);
    g.fillRect(x + 2, y + ts - 3, ts - 4, 1);
    g.fillRect(x + 2, y + 2, 1, ts - 4);
    g.fillRect(x + ts - 3, y + 2, 1, ts - 4);
    g.fillStyle(COLORS.goalCore, 1);
    g.fillRect(x + 7, y + 4, 2, 8);
    g.fillRect(x + 6, y + 5, 4, 6);
    g.fillRect(x + 5, y + 7, 6, 2);
    g.fillStyle(0xffffff, 0.85);
    g.fillRect(x + 7, y + 7, 2, 2);
  }
}
