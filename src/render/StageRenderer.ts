import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { TileKind, type TileGrid } from '../gameplay/collision/TileGrid';
import { PLAYER_HALF_H, PLAYER_HALF_W, TILE_SIZE } from '../gameplay/constants';
import type { LevelData } from '../gameplay/level/testLevel';
import type { PlayerSnapshot } from '../gameplay/Simulation';
import { palette } from '../ui/palette';
import { drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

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
} as const;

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

/**
 * Draws the M1 grey-box stage: static tiles, dynamic actors/helpers, HUD,
 * debug overlay, toasts and the goal overlay. Purely visual: StageScene owns
 * simulation, camera, input and saving.
 */
export class StageRenderer {
  private readonly scene: Phaser.Scene;
  private readonly level: LevelData;

  private readonly dynamic: Phaser.GameObjects.Graphics;
  private readonly debugGfx: Phaser.GameObjects.Graphics;
  private readonly debugBg: Phaser.GameObjects.Graphics;
  private readonly debugText: Phaser.GameObjects.Text;

  private readonly timerText: Phaser.GameObjects.Text;
  private readonly noticeText: Phaser.GameObjects.Text;
  private readonly noticeBg: Phaser.GameObjects.Rectangle;
  private readonly toastText: Phaser.GameObjects.Text;
  private toastTween: Phaser.Tweens.Tween | null = null;

  private readonly goalOverlay: Phaser.GameObjects.Container;
  private readonly goalTimeText: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene, level: LevelData) {
    this.scene = scene;
    this.level = level;

    this.buildStaticLayer();

    this.dynamic = scene.add.graphics().setDepth(20);

    // --- HUD ---------------------------------------------------------------
    const hudBars = scene.add.graphics().setScrollFactor(0).setDepth(90);
    hudBars.fillStyle(palette.ink, 0.84);
    hudBars.fillRect(0, 0, GAME_WIDTH, 17);
    hudBars.fillStyle(palette.mossDark, 1);
    hudBars.fillRect(0, 17, GAME_WIDTH, 1);
    hudBars.fillStyle(palette.ink, 0.84);
    hudBars.fillRect(0, GAME_HEIGHT - 15, GAME_WIDTH, 15);
    hudBars.fillStyle(palette.mossDark, 0.8);
    hudBars.fillRect(0, GAME_HEIGHT - 16, GAME_WIDTH, 1);

    this.timerText = scene.add
      .text(8, 2, '', pixelTextStyle(11, palette.paper))
      .setScrollFactor(0)
      .setDepth(100);
    scene.add
      .text(GAME_WIDTH - 8, 2, 'Esc/Start 타이틀 · R 리스폰 · F1 디버그', pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(100);
    scene.add
      .text(8, GAME_HEIGHT - 13, 'A/D 이동  Space 점프  Shift 대시  K/우클릭/RT 후크  W/S 릴', pixelTextStyle(11, palette.paperDim))
      .setScrollFactor(0)
      .setDepth(100);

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

  /** Redraw world-space dynamic elements and refresh the run timer. */
  drawWorld(s: Readonly<PlayerSnapshot>, position: { x: number; y: number }, elapsed: number): void {
    const g = this.dynamic;
    g.clear();

    const grid = this.level.grid;
    const anchorPulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);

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

    // Aim preview: dotted line + reticle at the snapped hook point.
    if (!s.rope.attached && s.target && !s.finished) {
      const px = Math.round(position.x);
      const py = Math.round(position.y);
      const tx = Math.round(s.target.x);
      const ty = Math.round(s.target.y);
      const color = s.target.kind === 'anchor' ? palette.cyan : COLORS.anchorCore;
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
      if (s.target.kind === 'anchor') {
        g.fillStyle(palette.cyan, blink * 0.85);
        g.fillRect(tx - 3, ty - 3, 2, 1);
        g.fillRect(tx + 2, ty - 3, 2, 1);
        g.fillRect(tx - 3, ty + 3, 2, 1);
        g.fillRect(tx + 2, ty + 3, 2, 1);
      }
    }

    // Rope.
    if (s.rope.attached) {
      const px = Math.round(position.x);
      const py = Math.round(position.y);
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
      // Hook head at the anchor: a small diamond that leaves the anchor tile readable.
      const hookColor = s.rope.targetKind === 'anchor' ? palette.cyan : COLORS.anchorCore;
      g.fillStyle(palette.ink, 0.92);
      g.fillRect(ax - 3, ay - 1, 7, 3);
      g.fillRect(ax - 1, ay - 3, 3, 7);
      g.fillStyle(hookColor, 1);
      g.fillRect(ax - 2, ay - 1, 5, 3);
      g.fillRect(ax - 1, ay - 2, 3, 5);
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(ax, ay, 1, 1);
      // Small hand pixel toward the rope.
      g.fillStyle(COLORS.rope, 1);
      g.fillRect(handX, handY, 2, 2);
    }

    this.drawPlayer(g, s, Math.round(position.x), Math.round(position.y));

    this.timerText.setText(`M1 PROTOTYPE  ·  ${formatRunTime(elapsed)}`);
  }

  drawDebug(
    visible: boolean,
    s: Readonly<PlayerSnapshot>,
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

    // Checkpoint trigger boxes.
    g.lineStyle(1, palette.cyan, 0.35);
    for (const cp of this.level.checkpoints) {
      g.strokeRect(cp.x - 6 + 0.5, cp.y - 12 + 0.5, 12, 24);
    }

    const targetText = s.target
      ? `${s.target.kind} d${s.target.distance.toFixed(0)} @${s.target.tx},${s.target.ty}`
      : 'none';
    const ropeText = s.rope.attached
      ? `${s.rope.targetKind ?? '?'} len ${s.rope.length.toFixed(0)}${s.rope.taut ? ' taut' : ''}`
      : 'off';
    const lines = [
      `state ${s.state}  gnd ${s.grounded ? 'Y' : 'N'}  face ${s.facing > 0 ? 'R' : 'L'}`,
      `pos ${s.x.toFixed(1)}, ${s.y.toFixed(1)}`,
      `vel ${s.vx.toFixed(1)}, ${s.vy.toFixed(1)}  spd ${Math.hypot(s.vx, s.vy).toFixed(0)}`,
      `coyote ${s.coyote.toFixed(2)} buf ${s.jumpBuffer.toFixed(2)} airDash ${s.airDashAvailable ? 'Y' : 'N'}`,
      `dash cd ${s.dashCooldown.toFixed(2)} left ${s.dashTimeLeft.toFixed(2)}`,
      `rope ${ropeText}`,
      `target ${targetText}`,
      `cp ${s.checkpointIndex}  time ${s.elapsed.toFixed(2)}  steps ${steps}  fps ${fps.toFixed(0)}`,
    ];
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

  private drawPlayer(g: Phaser.GameObjects.Graphics, s: Readonly<PlayerSnapshot>, px: number, py: number): void {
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
