import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import {
  ATTACKS,
  MOMENTUM_HEIGHT_BONUS,
  MOMENTUM_REACH_BONUS,
  MOMENTUM_WINDOW,
} from '../gameplay/combat/attacks';
import type { EnemyEntity } from '../gameplay/combat/enemies';
import type { ProjectileSnapshot, SimEvent } from '../gameplay/combat/state';
import { TileKind, type TileGrid } from '../gameplay/collision/TileGrid';
import { PLAYER_HALF_H, PLAYER_HALF_W, TILE_SIZE } from '../gameplay/constants';
import type { LevelData } from '../gameplay/level/types';
import type { PlayerSnapshot } from '../gameplay/Simulation';
import { palette } from '../ui/palette';
import { drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';
import { CombatFx } from './CombatFx';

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
} as const;

const TIMER_PREFIX = 'M2 COMBAT  ·  ';
const SYSTEM_HINT = 'Esc/Start 타이틀 · R 리스폰 · F1 디버그';
const BOTTOM_HINT =
  'A/D 이동 · Space 점프 · Shift 대시 · J/좌클릭/X 공격 · K/우클릭/RT 후크 · W/S 릴';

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

function isSolidKind(kind: TileKind): boolean {
  return kind === TileKind.Solid || kind === TileKind.Anchor;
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

  private readonly hudGfx: Phaser.GameObjects.Graphics;
  private readonly timerText: Phaser.GameObjects.Text;
  private readonly momentumText: Phaser.GameObjects.Text;
  private readonly noticeText: Phaser.GameObjects.Text;
  private readonly noticeBg: Phaser.GameObjects.Rectangle;
  private readonly toastText: Phaser.GameObjects.Text;
  private toastTween: Phaser.Tweens.Tween | null = null;

  private readonly goalOverlay: Phaser.GameObjects.Container;
  private readonly goalTimeText: Phaser.GameObjects.Text;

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

  constructor(scene: Phaser.Scene, level: LevelData) {
    this.scene = scene;
    this.level = level;
    this.lastNow = scene.time.now;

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
      .text(8, 2, `${TIMER_PREFIX}00:00.00`, pixelTextStyle(11, palette.paper))
      .setScrollFactor(0)
      .setDepth(100);
    const hintText = scene.add
      .text(GAME_WIDTH - 8, 2, SYSTEM_HINT, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(100);
    scene.add
      .text(8, GAME_HEIGHT - 13, BOTTOM_HINT, pixelTextStyle(11, palette.paperDim))
      .setScrollFactor(0)
      .setDepth(100);

    // Keep the hearts between the timer and the system hint without overlap.
    this.timerRight = 8 + Math.ceil(this.timerText.width);
    this.hintLeft = GAME_WIDTH - 8 - Math.ceil(hintText.width);

    this.momentumText = scene.add
      .text(0, 0, '', pixelTextStyle(11, palette.cyan))
      .setScrollFactor(0)
      .setDepth(96)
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
    const panel = drawPanel(scene, 104, 82, 272, 108);
    const title = scene.add
      .text(GAME_WIDTH / 2, 94, '구간 통과!', pixelTextStyle(22, palette.amber, { fontStyle: 'bold' }))
      .setOrigin(0.5, 0);
    this.goalTimeText = scene.add
      .text(GAME_WIDTH / 2, 128, '', pixelTextStyle(11, palette.cyan))
      .setOrigin(0.5, 0);
    const hint = scene.add
      .text(GAME_WIDTH / 2, 154, 'R 다시 도전  ·  Esc/Start 타이틀', pixelTextStyle(11, palette.paperDim))
      .setOrigin(0.5, 0);
    this.goalOverlay = scene.add
      .container(0, 0, [dim, panel, title, this.goalTimeText, hint])
      .setScrollFactor(0)
      .setDepth(110)
      .setVisible(false);
  }

  showGoal(time: number): void {
    this.goalTimeText.setText(`기록  ${formatRunTime(time)}`);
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

  // --- Combat effects (forwarded to CombatFx) -------------------------------

  /** Damage popup, sparks and status text for a player hit event. */
  spawnHitEffect(event: Extract<SimEvent, { type: 'hit' }>): void {
    this.fx.spawnHitEffect(event);
  }

  /** Pixel burst when a spore projectile breaks. */
  spawnProjectileBurst(x: number, y: number, hitPlayer: boolean): void {
    this.fx.spawnProjectileBurst(x, y, hitPlayer);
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

    // Anchor cores pulse; the targeted anchor gets a marked ring.
    for (const anchor of grid.anchors) {
      g.fillStyle(COLORS.anchorHot, 0.28 + 0.42 * anchorPulse);
      g.fillRect(anchor.x - 1, anchor.y - 1, 2, 2);
      const targeted = s.target?.kind === 'anchor' && s.target.tx === anchor.tx && s.target.ty === anchor.ty;
      if (targeted) {
        g.fillStyle(palette.cyan, 0.75);
        g.fillRect(anchor.x - 10, anchor.y, 3, 1);
        g.fillRect(anchor.x + 7, anchor.y, 3, 1);
        g.fillRect(anchor.x, anchor.y - 10, 1, 3);
        g.fillRect(anchor.x, anchor.y + 7, 1, 3);
      }
    }

    // Goal beacon pulse.
    const goal = this.level.goalTile;
    const goalPulse = 0.5 + 0.5 * Math.sin(elapsed * 3.4);
    g.fillStyle(COLORS.goalCore, 0.16 + 0.2 * goalPulse);
    g.fillRect(goal.x - 7, goal.y - 7, 14, 14);
    g.fillStyle(COLORS.goalGlow, 0.55 + 0.4 * goalPulse);
    g.fillRect(goal.x - 2, goal.y - 2, 4, 4);
    g.fillStyle(COLORS.goalGlow, 0.5 + 0.3 * goalPulse);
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

    // Enemies, projectiles, then the player and their slash arcs.
    this.drawEnemies(g, enemies);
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

    this.timerText.setText(`${TIMER_PREFIX}${formatRunTime(elapsed)}`);
    this.drawHud(s);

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

  private drawHud(s: Readonly<PlayerSnapshot>): void {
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
  }

  // --- Debug overlay ---------------------------------------------------------

  private debugEnemyColor(e: Readonly<EnemyEntity>): number {
    if (e.state === 'staggered') return palette.cyan;
    if (e.state === 'hurt') return 0xffffff;
    if (e.state === 'windup' || e.state === 'lunge') return COLORS.enemyAccent;
    if (e.guarded && e.guardBrokenTimer > 0) return palette.cyan;
    if (e.type === 'crawler') return palette.amber;
    if (e.type === 'turret') return palette.paperDim;
    return palette.leaf;
  }

  drawDebug(
    visible: boolean,
    s: Readonly<PlayerSnapshot>,
    enemies: readonly EnemyEntity[],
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

    // Projectile circles + velocity ticks.
    for (const p of this.lastProjectiles) {
      g.lineStyle(1, palette.leaf, 0.85);
      g.strokeCircle(p.x, p.y, p.radius + 0.5);
      g.lineStyle(1, palette.amber, 0.45);
      g.lineBetween(p.x, p.y, Math.round(p.x + p.vx * 0.12), Math.round(p.y + p.vy * 0.12));
    }

    // Checkpoint trigger boxes.
    g.lineStyle(1, palette.cyan, 0.35);
    for (const cp of this.level.checkpoints) {
      g.strokeRect(cp.x - 6 + 0.5, cp.y - 12 + 0.5, 12, 24);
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
      `coyote ${s.coyote.toFixed(2)} buf ${s.jumpBuffer.toFixed(2)} airDash ${s.airDashAvailable ? 'Y' : 'N'}`,
      `dash cd ${s.dashCooldown.toFixed(2)} left ${s.dashTimeLeft.toFixed(2)}`,
      `rope ${ropeText}`,
      `target ${targetText}`,
      `cp ${s.checkpointIndex}  time ${s.elapsed.toFixed(2)}  steps ${steps}  fps ${fps.toFixed(0)}`,
      `hp ${s.hp}/${s.maxHp} inv ${s.invuln.toFixed(2)} hurt ${s.hurtTimer.toFixed(2)} dead ${s.deadTimer.toFixed(2)}`,
      `atk ${atkStep} ${atk.phase} ${atk.timer.toFixed(2)}/${atk.total.toFixed(2)}${atk.momentum ? ' MOM' : ''}  hs ${s.hitstop.toFixed(3)}`,
      `mom ${s.momentum.ready ? 'READY' : 'off'} spd ${s.momentum.speed.toFixed(0)} left ${s.momentum.timeLeft.toFixed(2)} bonus +${s.momentum.bonus}`,
    ];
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
      e.type === 'crawler' ? palette.moss : e.type === 'turret' ? COLORS.turretMetal : palette.mossLight;
    const rimColor =
      e.type === 'crawler' ? palette.mossLight : e.type === 'turret' ? COLORS.turretLight : palette.leaf;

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

  // --- Projectiles --------------------------------------------------------------

  private drawProjectiles(
    g: Phaser.GameObjects.Graphics,
    projectiles: readonly ProjectileSnapshot[],
  ): void {
    const t = this.clockSeconds;
    for (const p of projectiles) {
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

    g.fillStyle(COLORS.background, 1);
    g.fillRect(0, 0, width, height);

    // Large checkerboard gives a sense of speed without visual noise.
    const cell = 32;
    for (let cx = 0; cx < width; cx += cell) {
      for (let cy = 0; cy < height; cy += cell) {
        const even = ((cx / cell) | 0) % 2 === ((cy / cell) | 0) % 2;
        g.fillStyle(even ? COLORS.checkerA : COLORS.checkerB, 1);
        g.fillRect(cx + 1, cy + 1, cell - 1, cell - 1);
      }
    }
    g.fillStyle(COLORS.gridLine, 1);
    for (let x = 0; x <= width; x += cell) g.fillRect(x, 0, 1, height);
    for (let y = 0; y <= height; y += cell) g.fillRect(0, y, width, 1);

    // World frame.
    g.fillStyle(COLORS.border, 1);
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

    g.fillStyle(COLORS.tileBody, 1);
    g.fillRect(x, y, ts, ts);

    const upSolid = isSolidKind(grid.tileAt(tx, ty - 1));
    const leftSolid = isSolidKind(grid.tileAt(tx - 1, ty));

    if (!upSolid) {
      g.fillStyle(COLORS.tileEdgeLight, 1);
      g.fillRect(x, y, ts, 1);
      g.fillStyle(COLORS.tileEdge, 1);
      g.fillRect(x, y + 1, ts, 2);
    } else {
      g.fillStyle(COLORS.tileShade, 1);
      g.fillRect(x, y, ts, 1);
      g.fillStyle(COLORS.tileRivet, 1);
      g.fillRect(x + 3, y + 3, 1, 1);
      g.fillRect(x + ts - 4, y + 3, 1, 1);
    }

    if (!leftSolid) {
      g.fillStyle(COLORS.tileSide, 1);
      g.fillRect(x, y, 1, ts);
    }

    // Panel inset to read as constructed grey-box blocks.
    g.fillStyle(COLORS.tileInset, 1);
    g.fillRect(x + 3, y + 5, ts - 7, ts - 9);
    g.fillStyle(COLORS.tileInsetHi, 1);
    g.fillRect(x + 3, y + 5, ts - 7, 1);

    g.fillStyle(COLORS.tileShade, 1);
    g.fillRect(x + ts - 1, y + 1, 1, ts - 1);
    g.fillRect(x + 1, y + ts - 1, ts - 1, 1);
  }

  private drawAnchorTile(g: Phaser.GameObjects.Graphics, tx: number, ty: number, ts: number): void {
    const x = tx * ts;
    const y = ty * ts;

    g.fillStyle(0x2c2418, 1);
    g.fillRect(x, y, ts, ts);
    g.fillStyle(COLORS.anchorFrame, 1);
    g.fillRect(x, y, ts, 1);
    g.fillRect(x, y + ts - 1, ts, 1);
    g.fillRect(x, y, 1, ts);
    g.fillRect(x + ts - 1, y, 1, ts);
    g.fillStyle(0x4a3a1e, 1);
    g.fillRect(x + 3, y + 3, ts - 6, ts - 6);

    // Amber diamond core.
    g.fillStyle(COLORS.anchorCore, 1);
    g.fillRect(x + 7, y + 3, 2, 2);
    g.fillRect(x + 5, y + 5, 6, 2);
    g.fillRect(x + 3, y + 7, 10, 2);
    g.fillRect(x + 5, y + 9, 6, 2);
    g.fillRect(x + 7, y + 11, 2, 2);
    g.fillStyle(COLORS.anchorHot, 1);
    g.fillRect(x + 7, y + 7, 2, 2);
  }

  private drawHazardTile(g: Phaser.GameObjects.Graphics, tx: number, ty: number, ts: number): void {
    const x = tx * ts;
    const y = ty * ts;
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
