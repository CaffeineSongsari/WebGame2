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

const MAX_SPARKS = 200;
const FX_DEPTH = 25;
const POPUP_DEPTH = 26;
const POPUP_SHADOW = '#070d0f';
/** Extra lift so boss popups clear the boss's 52px-tall body. */
const BOSS_POPUP_LIFT = 24;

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
    // Boss hits report the boss center; float popups above its large body.
    const topY = y - (event.enemyType === 'boss' ? BOSS_POPUP_LIFT : 0);

    if (event.blocked) {
      this.addPopup('BLOCK', x, topY - 8, HIT_GREY, 0.45, 8);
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
      this.addPopup('KILL!', x, topY - 13, momentum ? palette.cyan : KILL_HOT, 0.8, 16, 22, true);
      const sub = `-${event.damage}${momentum ? ' MOMENTUM!' : event.guardBroken ? ' BREAK!' : ''}`;
      this.addPopup(sub, x, topY + 3, momentum ? palette.cyan : palette.amber, 0.65, 10, 11, false, 60);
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
      this.addPopup(`-${event.damage} MOMENTUM!`, x, topY - 8, palette.cyan, 0.65, 16);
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
    this.addPopup(label, x, topY - 8, palette.amber, 0.55, 14);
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

  /** Shattering roots/corroded gate: moss chunks, rust flecks and dust. */
  spawnObstacleBreak(x: number, y: number): void {
    const ox = Math.round(x);
    const oy = Math.round(y);
    const chunkColors = [palette.moss, palette.mossLight, palette.mossDark, palette.rust, palette.rustDark];
    for (let i = 0; i < 18; i += 1) {
      const dir = i % 2 === 0 ? -1 : 1;
      const speed = 28 + Math.random() * 95;
      const life = 0.24 + Math.random() * 0.32;
      this.pushSpark({
        x: ox + (Math.random() - 0.5) * 22,
        y: oy + (Math.random() - 0.5) * 22,
        vx: dir * speed + (Math.random() - 0.5) * 30,
        vy: -(20 + Math.random() * 90),
        life,
        maxLife: life,
        color: chunkColors[i % chunkColors.length]!,
        size: i % 4 === 0 ? 3 : i % 3 === 0 ? 2 : 1,
        gravity: 260,
        drag: 1.2,
        streak: i % 5 === 0,
      });
    }
    for (let i = 0; i < 7; i += 1) {
      const life = 0.28 + Math.random() * 0.24;
      this.pushSpark({
        x: ox + (Math.random() - 0.5) * 28,
        y: oy + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 24,
        vy: -6 - Math.random() * 18,
        life,
        maxLife: life,
        color: i % 2 === 0 ? palette.paperDim : palette.paperMuted,
        size: 2 + (i % 2),
        gravity: -16,
        drag: 1.8,
        streak: false,
      });
    }
  }

  /** Boss wall-charge crash or slam landing: sparks, dust puffs and debris pixels. */
  spawnBossImpact(kind: 'chargeWall' | 'slamLand', x: number, y: number): void {
    const ox = Math.round(x);
    const oy = Math.round(y);

    if (kind === 'chargeWall') {
      // Sharp debris streaks thrown off the wall.
      for (let i = 0; i < 12; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const speed = 70 + Math.random() * 120;
        const life = 0.22 + Math.random() * 0.26;
        this.pushSpark({
          x: ox + (Math.random() - 0.5) * 24,
          y: oy - 8 + (Math.random() - 0.5) * 18,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed - 40,
          life,
          maxLife: life,
          color: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? palette.amber : 0xfff1c0,
          size: i % 4 === 0 ? 2 : 1,
          gravity: 240,
          drag: 1.4,
          streak: true,
        });
      }
      // Slow dust puffs.
      for (let i = 0; i < 8; i += 1) {
        const dir = i % 2 === 0 ? -1 : 1;
        const life = 0.3 + Math.random() * 0.3;
        this.pushSpark({
          x: ox + (Math.random() - 0.5) * 30,
          y: oy - 4 - Math.random() * 12,
          vx: dir * (18 + Math.random() * 50),
          vy: -8 - Math.random() * 26,
          life,
          maxLife: life,
          color: i % 2 === 0 ? palette.paperDim : palette.paperMuted,
          size: 2 + (i % 2),
          gravity: -20,
          drag: 1.8,
          streak: false,
        });
      }
      // Crack pixels lingering at the impact edge.
      for (let i = 0; i < 6; i += 1) {
        const life = 0.55 + Math.random() * 0.35;
        this.pushSpark({
          x: ox + (i % 2 === 0 ? -1 : 1) * (16 + Math.floor(i / 2) * 6 + Math.random() * 4),
          y: oy - 16 + i * 3,
          vx: 0,
          vy: 0,
          life,
          maxLife: life,
          color: i % 2 === 0 ? 0xffe0a8 : palette.amber,
          size: 2,
          gravity: 0,
          drag: 0,
          streak: false,
        });
      }
      return;
    }

    // slamLand: dust ring racing sideways along the floor + bright shock pixels.
    for (let i = 0; i < 18; i += 1) {
      const dir = i % 2 === 0 ? -1 : 1;
      const tier = Math.floor(i / 2);
      const speed = 55 + tier * 18 + Math.random() * 35;
      const life = 0.28 + Math.random() * 0.24;
      this.pushSpark({
        x: ox + dir * (10 + tier * 5),
        y: oy - 2 - (i % 3),
        vx: dir * speed,
        vy: -(6 + Math.random() * 34),
        life,
        maxLife: life,
        color:
          i % 4 === 0
            ? palette.amber
            : i % 4 === 1
              ? palette.paperDim
              : i % 4 === 2
                ? palette.paperMuted
                : 0xfff1c0,
        size: i % 3 === 0 ? 2 : 1,
        gravity: 230,
        drag: 1.6,
        streak: i % 4 === 0,
      });
    }
    // Flat dust flashes hugging the floor.
    for (let i = 0; i < 8; i += 1) {
      const dir = i % 2 === 0 ? -1 : 1;
      const life = 0.32 + Math.random() * 0.25;
      this.pushSpark({
        x: ox + dir * (14 + Math.floor(i / 2) * 14 + Math.random() * 8),
        y: oy - 1 + Math.floor(Math.random() * 2),
        vx: dir * 20,
        vy: 0,
        life,
        maxLife: life,
        color: i % 2 === 0 ? palette.paperDim : palette.paperMuted,
        size: 3,
        gravity: 0,
        drag: 2.5,
        streak: false,
      });
    }
  }

  /** Boss defeat: layered flash, radial streaks, heavy debris chunks and rising smoke. */
  spawnBossDefeated(x: number, y: number): void {
    const ox = Math.round(x);
    const oy = Math.round(y);

    // Center flash (white core, then warm bloom).
    this.pushSpark({
      x: ox - 7,
      y: oy - 7,
      vx: 0,
      vy: 0,
      life: 0.14,
      maxLife: 0.14,
      color: 0xffffff,
      size: 14,
      gravity: 0,
      drag: 0,
      streak: false,
    });
    this.pushSpark({
      x: ox - 4,
      y: oy - 4,
      vx: 0,
      vy: 0,
      life: 0.26,
      maxLife: 0.26,
      color: 0xfff1c0,
      size: 8,
      gravity: 0,
      drag: 0,
      streak: false,
    });

    // Radial bright streaks.
    const streakColors = [0xffffff, KILL_HOT, palette.amber, 0xfff1c0];
    for (let i = 0; i < 18; i += 1) {
      const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = 90 + Math.random() * 150;
      const life = 0.3 + Math.random() * 0.35;
      this.pushSpark({
        x: ox + Math.cos(ang) * 8,
        y: oy + Math.sin(ang) * 8,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 20,
        life,
        maxLife: life,
        color: streakColors[i % streakColors.length]!,
        size: i % 3 === 0 ? 2 : 1,
        gravity: 160,
        drag: 1.3,
        streak: true,
      });
    }

    // Heavy debris chunks (rust / moss / iron).
    const debrisColors = [palette.rust, palette.moss, 0x7b98a1, palette.rustDark, palette.mossLight];
    for (let i = 0; i < 14; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 110;
      const life = 0.5 + Math.random() * 0.45;
      this.pushSpark({
        x: ox + (Math.random() - 0.5) * 36,
        y: oy - 4 + (Math.random() - 0.5) * 26,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 70,
        life,
        maxLife: life,
        color: debrisColors[i % debrisColors.length]!,
        size: 2 + (i % 2),
        gravity: 330,
        drag: 0.4,
        streak: false,
      });
    }

    // Slow rising smoke.
    for (let i = 0; i < 8; i += 1) {
      const life = 0.7 + Math.random() * 0.4;
      this.pushSpark({
        x: ox + (Math.random() - 0.5) * 40,
        y: oy - 8 - Math.random() * 20,
        vx: (Math.random() - 0.5) * 26,
        vy: -14 - Math.random() * 22,
        life,
        maxLife: life,
        color: i % 2 === 0 ? palette.paperMuted : 0x4a636b,
        size: 3 + (i % 2) * 2,
        gravity: -28,
        drag: 0.9,
        streak: false,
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
