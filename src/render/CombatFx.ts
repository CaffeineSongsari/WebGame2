import type Phaser from 'phaser';
import type { SimEvent } from '../gameplay/combat/state';
import { palette } from '../ui/palette';
import { pixelTextStyle, type PixelFontSize } from '../ui/text';

type HitEvent = Extract<SimEvent, { type: 'hit' }>;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: number;
  size: number;
  gravity: number;
  drag: number;
  streak: boolean;
}

interface SparkOptions {
  count: number;
  color: number;
  altColor: number;
  speedMin: number;
  speedMax: number;
  lifeMin: number;
  lifeMax: number;
  sizeMin: number;
  sizeMax: number;
  gravity: number;
  streak: boolean;
  dirX: number;
}

const MAX_SPARKS = 160;
const FX_DEPTH = 25;
const POPUP_DEPTH = 26;
const POPUP_SHADOW = '#070d0f';

const HIT_GREY = 0xb8c4bf;
const HIT_GREY_LIGHT = 0xdde5e1;
const KILL_HOT = 0xff7a4c;

/**
 * Transient combat feedback drawn above the world layer (depth 25/26):
 * damage/status popups, hit sparks and projectile burst pixels.
 * Everything is procedural and self-cleaning (popups are destroyed when
 * their tween completes; sparks are removed from the manual lifetime list).
 */
export class CombatFx {
  private readonly scene: Phaser.Scene;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly sparks: Spark[] = [];

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.gfx = scene.add.graphics().setDepth(FX_DEPTH);
  }

  /** Advance spark lifetimes and redraw the effect layer. dt is real frame time in seconds. */
  update(dtSeconds: number): void {
    const dt = Math.max(0, Math.min(0.05, dtSeconds));
    const g = this.gfx;
    g.clear();
    if (this.sparks.length === 0) return;

    let write = 0;
    for (let i = 0; i < this.sparks.length; i += 1) {
      const p = this.sparks[i]!;
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy += p.gravity * dt;
      if (p.drag > 0) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.sparks[write] = p;
      write += 1;
      this.drawSpark(g, p);
    }
    this.sparks.length = write;
  }

  /** Damage popup + sparks for a player hit event (world coordinates). */
  spawnHitEffect(event: HitEvent): void {
    const x = Math.round(event.x);
    const y = Math.round(event.y);

    if (event.blocked) {
      this.addPopup('BLOCK', x, y - 8, HIT_GREY, 0.45, 8);
      this.spawnSparks(x, y, {
        count: 4,
        color: HIT_GREY,
        altColor: HIT_GREY_LIGHT,
        speedMin: 26,
        speedMax: 58,
        lifeMin: 0.14,
        lifeMax: 0.24,
        sizeMin: 1,
        sizeMax: 2,
        gravity: 40,
        streak: false,
        dirX: 0,
      });
      return;
    }

    const momentum = event.momentum;
    const killed = event.killed;
    const burstColor = killed ? KILL_HOT : momentum ? palette.cyan : palette.amber;
    const altColor = momentum ? 0xffffff : killed ? palette.amber : 0xfff1c0;

    if (killed) {
      this.addPopup('KILL!', x, y - 13, momentum ? palette.cyan : KILL_HOT, 0.8, 16, 22, true);
      const sub = `-${event.damage}${momentum ? ' MOMENTUM!' : event.guardBroken ? ' BREAK!' : ''}`;
      this.addPopup(sub, x, y + 3, momentum ? palette.cyan : palette.amber, 0.65, 10, 11, false, 60);
      this.spawnSparks(x, y, {
        count: 9,
        color: burstColor,
        altColor,
        speedMin: 55,
        speedMax: 140,
        lifeMin: 0.24,
        lifeMax: 0.42,
        sizeMin: 1,
        sizeMax: 2,
        gravity: 170,
        streak: true,
        dirX: event.dirX,
      });
      return;
    }

    if (momentum) {
      this.addPopup(`-${event.damage} MOMENTUM!`, x, y - 8, palette.cyan, 0.65, 16);
      this.spawnSparks(x, y, {
        count: 8,
        color: palette.cyan,
        altColor,
        speedMin: 45,
        speedMax: 120,
        lifeMin: 0.2,
        lifeMax: 0.36,
        sizeMin: 1,
        sizeMax: 2,
        gravity: 130,
        streak: true,
        dirX: event.dirX,
      });
      return;
    }

    const label = event.guardBroken ? `-${event.damage} BREAK!` : `-${event.damage}`;
    this.addPopup(label, x, y - 8, palette.amber, 0.55, 14);
    this.spawnSparks(x, y, {
      count: event.guardBroken ? 7 : 5,
      color: burstColor,
      altColor,
      speedMin: 34,
      speedMax: 92,
      lifeMin: 0.16,
      lifeMax: 0.3,
      sizeMin: 1,
      sizeMax: 2,
      gravity: 150,
      streak: event.guardBroken,
      dirX: event.dirX,
    });
  }

  /** Small pixel burst when a spore projectile breaks on a tile or on the player. */
  spawnProjectileBurst(x: number, y: number, hitPlayer: boolean): void {
    const colors: readonly number[] = hitPlayer
      ? [KILL_HOT, palette.danger, palette.amber]
      : [palette.leaf, palette.mossLight, palette.amber];
    const count = 8;
    const ox = Math.round(x);
    const oy = Math.round(y);
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const speed = 36 + Math.random() * 62;
      const life = 0.2 + Math.random() * 0.16;
      this.pushSpark({
        x: ox,
        y: oy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        life,
        maxLife: life,
        color: colors[i % colors.length]!,
        size: i % 3 === 0 ? 2 : 1,
        gravity: 130,
        drag: 1.5,
        streak: i % 2 === 0,
      });
    }
  }

  private drawSpark(g: Phaser.GameObjects.Graphics, p: Spark): void {
    const alpha = Math.min(1, (p.life / p.maxLife) * 1.8);
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    if (p.streak) {
      const tailX = Math.round(p.x - p.vx * 0.035);
      const tailY = Math.round(p.y - p.vy * 0.035);
      g.lineStyle(Math.min(2, p.size), p.color, alpha * 0.85);
      g.lineBetween(x, y, tailX, tailY);
      g.fillStyle(p.color, alpha);
      g.fillRect(x, y, Math.min(2, p.size), Math.min(2, p.size));
      g.fillStyle(0xffffff, alpha * 0.65);
      g.fillRect(x, y, 1, 1);
    } else {
      g.fillStyle(p.color, alpha);
      g.fillRect(x, y, p.size, p.size);
    }
  }

  private spawnSparks(x: number, y: number, opts: SparkOptions): void {
    for (let i = 0; i < opts.count; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const speed = opts.speedMin + Math.random() * (opts.speedMax - opts.speedMin);
      const life = opts.lifeMin + Math.random() * (opts.lifeMax - opts.lifeMin);
      const size =
        opts.sizeMin + Math.floor(Math.random() * (opts.sizeMax - opts.sizeMin + 1));
      this.pushSpark({
        x: x + (Math.random() - 0.5) * 4,
        y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(ang) * speed + opts.dirX * (30 + Math.random() * 45),
        vy: Math.sin(ang) * speed - 12,
        life,
        maxLife: life,
        color: Math.random() < 0.35 ? opts.altColor : opts.color,
        size,
        gravity: opts.gravity,
        drag: 1.8,
        streak: opts.streak,
      });
    }
  }

  private pushSpark(spark: Spark): void {
    this.sparks.push(spark);
    if (this.sparks.length > MAX_SPARKS) {
      this.sparks.splice(0, this.sparks.length - MAX_SPARKS);
    }
  }

  private addPopup(
    text: string,
    x: number,
    y: number,
    color: number,
    duration: number,
    rise: number,
    size: PixelFontSize = 11,
    bold = false,
    delay = 0,
  ): void {
    const style = pixelTextStyle(size, color, {
      padding: { x: 4, y: 4 },
      ...(bold ? { fontStyle: 'bold' as const } : {}),
    });
    const popup = this.scene.add
      .text(x, y, text, style)
      .setOrigin(0.5, 0.5)
      .setDepth(POPUP_DEPTH);
    const shadow = size > 11 ? 2 : 1;
    popup.setShadow(shadow, shadow, POPUP_SHADOW, 0, true, true);

    // `duration` is in seconds; Phaser tweens use milliseconds.
    // `delay` is already in milliseconds.
    const durationMs = Math.max(1, Math.round(duration * 1000));
    const fadeDelay = delay + Math.round(durationMs * 0.45);
    const fadeMs = Math.max(1, durationMs - Math.round(durationMs * 0.45));

    this.scene.tweens.add({
      targets: popup,
      y: y - rise,
      delay,
      duration: durationMs,
      ease: 'Cubic.easeOut',
    });
    this.scene.tweens.add({
      targets: popup,
      alpha: 0,
      delay: fadeDelay,
      duration: fadeMs,
      ease: 'Linear',
      onComplete: () => {
        popup.destroy();
      },
    });
  }
}
