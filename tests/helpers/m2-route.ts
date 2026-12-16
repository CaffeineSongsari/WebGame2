import {
  getEnemyGrapplePoint,
  type EnemyEntity,
} from '../../src/gameplay/combat/enemies';
import type { ProjectileSnapshot } from '../../src/gameplay/combat/state';
import { ROPE_MIN_LENGTH, TILE_SIZE } from '../../src/gameplay/constants';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears the M2 combat level from spawn to
 * goal using only normal player inputs (no reset/respawn).
 *
 * It reads the live simulation view (player, enemies, projectiles) every fixed
 * step and follows a phase machine:
 *
 *   crawler 1      -> hook + zip + release Momentum Slash (3 dmg one-shot)
 *   ledge turret 1 -> jump onto the step, wait on the step (visible to the
 *                     turret) until it fires its spore, jump left to the ledge,
 *                     air-dash at the jump apex over the spore, then run the
 *                     stand-and-combo loop: blocked A1/A2, A3 finisher breaks
 *                     the guard, follow-up A1/A2 kill the turret
 *   crawler 2      -> run off the step, hook + zip + Momentum Slash
 *   checkpoint 1   -> run through cp1 on the ground
 *   gap moth 1     -> hook the hovering moth, zip over the gap and release a
 *                     Momentum Slash once within reach (kills it mid-air)
 *   crawler 3      -> land on the far ground/P1, hook + zip + Momentum Slash
 *   checkpoint 2   -> walk back left to cp2 (the moth launch can fly past it)
 *   crawler 4      -> run right, hook + zip + Momentum Slash
 *   goal           -> run right into the goal tile
 *
 * All transitions are triggered by simulation state (distance, rope length,
 * velocity prediction, enemy state/HP, projectiles) except a single timer
 * threshold (turretFiredFireTimer) that detects the turret's shot through its
 * public fireTimer field. The remaining two enemies (the platform turret 2
 * and the final-arena moth 2) are intentionally skipped by this route.
 */

export interface M2BotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
}

/** Fixed 60 Hz step used by the M2 completion route. */
const STEP_DT = 1 / 60;
const STEP_GRAVITY = 780;
const MOMENTUM_AIR_STALL = 0.45;
/** Attack steps between pressing attack in mid-air and the first active hitbox step. */
const AIR_SLASH_STEPS_TO_ACTIVE = 5;

export type M2BotPhase =
  | 'crawler1-zip'
  | 'crawler1-slash'
  | 'to-step'
  | 'jump-step'
  | 'bait-turret1'
  | 'jump-ledge'
  | 'turret1-fight'
  | 'turret1-settle'
  | 'to-crawler2'
  | 'crawler2-slash'
  | 'to-cp1'
  | 'to-moth1'
  | 'moth1-zip'
  | 'moth1-slash'
  | 'to-crawler3'
  | 'crawler3-zip'
  | 'crawler3-slash'
  | 'to-cp2'
  | 'to-crawler4'
  | 'crawler4-zip'
  | 'crawler4-slash'
  | 'to-goal';

export interface M2Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: M2BotPhase;
  /** Compute the input for the next fixed step from the current view. */
  next(view: M2BotView): FrameInput;
}

/**
 * Optional placement overrides so the same combat route can run inside a
 * larger stage that embeds the M2 combat room shifted to the right.
 */
export interface M2BotOptions {
  /** Added to every route world-x threshold / checkpoint x (px). Default 0. */
  xOffset?: number;
  /** Added to the checkpoint-index thresholds (cp1/cp2). Default 0. */
  checkpointOffset?: number;
}

/** Trigger thresholds and route coordinates (world pixels / seconds). */
export const M2_ROUTE = {
  /** Light-enemy hook range threshold used by this route (px; hook max is 180). */
  crawlerZipRange: 165,
  /** Safety cap on enemy-zip distance for airborne moths (px from grapple point). */
  mothReleaseDist: 64,
  /** Run-up x on ground A before jumping onto the brick step (px). */
  stepJumpX: 311,
  /** x past the step edge where crawler 2's hook line of sight clears the step (px). */
  crawler2TakeoffX: 388,
  /** Distance from the turret center at which a 3-hit combo starts/ends (px). */
  comboMinDist: 24,
  comboMaxDist: 36,
  /** Ground x near the right end of the ground where the moth 1 hook starts (px). */
  moth1TakeoffX: 566,
  /** Checkpoint 2 x on the far ground (px). */
  cp2X: 47 * TILE_SIZE + TILE_SIZE / 2,
  /** Turret 1 fireTimer above this means it has just fired and started reloading (s). */
  turretFiredFireTimer: 1.0,
  /** Jump apex detection: dash once vertical speed rises above this (px/s). */
  apexVy: -30,
} as const;

const ROPE_MIN_EPS = 1e-4;

function aimAt(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): { aimX: number; aimY: number } {
  const point = getEnemyGrapplePoint(enemy);
  return { aimX: point.x - s.x, aimY: point.y - s.y };
}

function enemyPointDistance(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): number {
  const point = getEnemyGrapplePoint(enemy);
  return Math.hypot(point.x - s.x, point.y - s.y);
}

/**
 * Predict whether releasing the hook and pressing attack on this step turns
 * into an airborne Momentum Slash that overlaps `enemy` on its first active
 * step. The player keeps its velocity in the air and gravity keeps pulling,
 * so the active hitbox lands AIR_SLASH_STEPS_TO_ACTIVE physics steps later.
 */
function airMomentumSlashWouldHit(
  s: Readonly<PlayerSnapshot>,
  enemy: EnemyEntity,
): boolean {
  if (Math.hypot(s.vx, s.vy) < 150) return false;
  const t = AIR_SLASH_STEPS_TO_ACTIVE * STEP_DT;
  const vy0 = s.vy > 0 ? s.vy * MOMENTUM_AIR_STALL : s.vy;
  const px = s.x + s.vx * t;
  const py = s.y + vy0 * t + 0.5 * STEP_GRAVITY * t * t;
  // Facing is chosen from the current positions when the release step starts.
  const facing = Math.sign(enemy.x - s.x) || s.facing;
  // Momentum Slash A1 hitbox: forward offset 16+4, half extents 16+6 x 14+5.
  const hbX = px + facing * 20;
  const hbY = py - 2;
  return (
    Math.abs(hbX - enemy.x) <= 22 + enemy.halfW &&
    Math.abs(hbY - enemy.y) <= 19 + enemy.halfH
  );
}

/**
 * Stand-and-combo loop for an armored turret on a flat floor. The player
 * alternates sides of the stationary turret: back away to the combo start
 * distance, start a 3-hit combo facing the turret, chain A1 -> A2 -> A3
 * (pressing only during steps 1-2 so facing can flip after the finisher).
 */
function meleeCombo(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): FrameInput {
  const dist = Math.abs(enemy.x - s.x);
  // +1 when the player is to the right of the enemy, -1 when to the left.
  const side = s.x >= enemy.x ? 1 : -1;
  const attack = s.attack;
  if (attack.active) {
    return makeFrameInput({ moveX: -side, attackPressed: attack.step < 3 });
  }
  if (dist < M2_ROUTE.comboMinDist) return makeFrameInput({ moveX: side });
  if (dist > M2_ROUTE.comboMaxDist) return makeFrameInput({ moveX: -side });
  // Face the turret and press attack on the same step: facing updates before
  // the attack starts because the player is not attacking at the start of it.
  return makeFrameInput({ moveX: -side, attackPressed: true });
}

export function createM2Bot(options: M2BotOptions = {}): M2Bot {
  let phase: M2BotPhase = 'crawler1-zip';
  let dashed = false;
  const xOffset = options.xOffset ?? 0;
  const checkpointOffset = options.checkpointOffset ?? 0;
  const atX = (x: number): number => x + xOffset;
  const atCheckpoint = (index: number): number => index + checkpointOffset;

  const setPhase = (next: M2BotPhase): void => {
    phase = next;
  };

  /** Input for a zip attack on `enemy`: attach if needed, hold, release+slash at min rope. */
  function zipStep(
    s: Readonly<PlayerSnapshot>,
    enemy: EnemyEntity,
    slashPhase: M2BotPhase,
  ): FrameInput {
    const aim = aimAt(s, enemy);
    if (!s.rope.attached) {
      return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
    }
    if (s.rope.targetKind === 'enemy' && s.rope.enemyId === enemy.id) {
      if (s.rope.length <= ROPE_MIN_LENGTH + ROPE_MIN_EPS) {
        const dir = Math.sign(enemy.x - s.x) || s.facing;
        setPhase(slashPhase);
        // Releasing and pressing attack on the same step starts a Momentum Slash
        // (detachRope grants momentum before the attack state machine runs).
        return makeFrameInput({ ...aim, moveX: dir, attackPressed: true });
      }
      return makeFrameInput({ ...aim, grappleHeld: true });
    }
    // Attached to something else (should not happen on this route); hold it.
    return makeFrameInput({ grappleHeld: true });
  }

  /** Wait for a landed slash to finish; returns true once the player is ready. */
  function slashDone(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): boolean {
    return !enemy.alive && s.grounded && s.state === 'grounded' && !s.attack.active;
  }

  return {
    get phase() {
      return phase;
    },

    next(view: M2BotView): FrameInput {
      const { state: s, enemies, projectiles } = view;
      const enemy = (id: number): EnemyEntity => {
        const found = enemies.find((candidate) => candidate.id === id);
        if (!found) throw new Error(`M2 bot: missing enemy id ${id}`);
        return found;
      };

      switch (phase) {
        // ------------------------------------------------ crawler 1 (start ground)
        case 'crawler1-zip': {
          const crawler = enemy(1);
          if (!crawler.alive) {
            setPhase('to-step');
            return makeFrameInput({ moveX: 1 });
          }
          const dist = enemyPointDistance(s, crawler);
          if (!s.rope.attached) {
            if (dist <= M2_ROUTE.crawlerZipRange) {
              return zipStep(s, crawler, 'crawler1-slash');
            }
            return makeFrameInput({ moveX: 1 });
          }
          return zipStep(s, crawler, 'crawler1-slash');
        }
        case 'crawler1-slash': {
          const crawler = enemy(1);
          const input = makeFrameInput();
          if (slashDone(s, crawler)) setPhase('to-step');
          return input;
        }

        // ------------------------------------------------ brick step & turret 1
        case 'to-step': {
          if (s.x >= atX(M2_ROUTE.stepJumpX)) {
            setPhase('jump-step');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }
        case 'jump-step': {
          if (s.grounded && s.y < 360) {
            // Landed on the brick step; stop here (visible to the turret).
            setPhase('bait-turret1');
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
        }
        case 'bait-turret1': {
          // Stand still on the step until the turret fires its spore; the shot
          // resets its reload so the following jump + guard break lands safely.
          const turret = enemy(3);
          const fired = turret.fireTimer > M2_ROUTE.turretFiredFireTimer || projectiles.length > 0;
          if (fired) {
            setPhase('jump-ledge');
            dashed = false;
            return makeFrameInput({ moveX: -1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput();
        }
        case 'jump-ledge': {
          const ledgeStandMaxY = 20 * TILE_SIZE + 12; // top of the ledge + margin
          if (!dashed) {
            if (s.vy > M2_ROUTE.apexVy) {
              dashed = true;
              return makeFrameInput({ moveX: -1, dashPressed: true, jumpHeld: s.vy < 0 });
            }
            return makeFrameInput({ moveX: -1, jumpHeld: s.vy < 0 });
          }
          if (s.grounded) {
            if (s.y < ledgeStandMaxY) {
              setPhase('turret1-fight');
            } else if (s.y > 360) {
              // Fell back to the step/ground: re-bait from the step.
              setPhase('bait-turret1');
            }
          }
          return makeFrameInput({ moveX: -1 });
        }
        case 'turret1-fight': {
          const turret = enemy(3);
          if (!turret.alive) {
            setPhase('turret1-settle');
            return makeFrameInput();
          }
          return meleeCombo(s, turret);
        }
        case 'turret1-settle': {
          if (!s.attack.active) setPhase('to-crawler2');
          return makeFrameInput();
        }

        // ------------------------------------------------ crawler 2 (step -> ground)
        case 'to-crawler2': {
          const crawler = enemy(2);
          if (!crawler.alive) {
            setPhase('to-cp1');
            return makeFrameInput({ moveX: 1 });
          }
          const dist = enemyPointDistance(s, crawler);
          if (s.x >= atX(M2_ROUTE.crawler2TakeoffX) && dist <= M2_ROUTE.crawlerZipRange) {
            return zipStep(s, crawler, 'crawler2-slash');
          }
          return makeFrameInput({ moveX: 1 });
        }
        case 'crawler2-slash': {
          const crawler = enemy(2);
          if (slashDone(s, crawler)) setPhase('to-cp1');
          return makeFrameInput();
        }

        // ------------------------------------------------ checkpoint 1 & gap moth 1
        case 'to-cp1': {
          if (s.checkpointIndex >= atCheckpoint(1)) {
            setPhase('to-moth1');
            return makeFrameInput({ moveX: 1 });
          }
          return makeFrameInput({ moveX: 1 });
        }
        case 'to-moth1': {
          const moth = enemy(4);
          const dist = enemyPointDistance(s, moth);
          if (!moth.alive) {
            setPhase('to-crawler3');
            return makeFrameInput({ moveX: 1 });
          }
          if (
            s.grounded &&
            s.x >= atX(M2_ROUTE.moth1TakeoffX) &&
            dist <= M2_ROUTE.crawlerZipRange
          ) {
            const aim = aimAt(s, moth);
            setPhase('moth1-zip');
            return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }
        case 'moth1-zip': {
          const moth = enemy(4);
          const aim = aimAt(s, moth);
          if (!s.rope.attached) {
            // Releasing/whiffed hook: hold position and re-hook on the next frame.
            return makeFrameInput({ moveX: 1 });
          }
          if (!moth.alive) {
            setPhase('moth1-slash');
            return makeFrameInput({ moveX: 1 });
          }
          const dist = enemyPointDistance(s, moth);
          if (
            dist <= M2_ROUTE.mothReleaseDist &&
            airMomentumSlashWouldHit(s, moth)
          ) {
            const dir = Math.sign(moth.x - s.x) || s.facing;
            setPhase('moth1-slash');
            // Release and slash toward the moth: airborne Momentum Slash.
            return makeFrameInput({ ...aim, moveX: dir, attackPressed: true });
          }
          return makeFrameInput({ ...aim, grappleHeld: true });
        }
        case 'moth1-slash': {
          // Let the air slash finish and fall onto the far ground / platform P1.
          if (!s.attack.active && s.grounded) setPhase('to-crawler3');
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------ crawler 3 (far ground left)
        case 'to-crawler3': {
          const crawler = enemy(5);
          if (!crawler.alive) {
            setPhase('to-cp2');
            return makeFrameInput({ moveX: -1 });
          }
          const dist = enemyPointDistance(s, crawler);
          if (s.grounded && dist <= M2_ROUTE.crawlerZipRange) {
            const aim = aimAt(s, crawler);
            setPhase('crawler3-zip');
            return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
          }
          return makeFrameInput({ moveX: crawler.x >= s.x ? 1 : -1 });
        }
        case 'crawler3-zip': {
          const crawler = enemy(5);
          if (!crawler.alive) {
            setPhase('to-cp2');
            return makeFrameInput({ moveX: -1 });
          }
          return zipStep(s, crawler, 'crawler3-slash');
        }
        case 'crawler3-slash': {
          const crawler = enemy(5);
          if (slashDone(s, crawler)) setPhase('to-cp2');
          return makeFrameInput();
        }

        // ------------------------------------------------ checkpoint 2
        case 'to-cp2': {
          if (s.checkpointIndex >= atCheckpoint(2)) {
            setPhase('to-crawler4');
            return makeFrameInput({ moveX: 1 });
          }
          // The moth-1 launch lands past cp2, so walk back to it.
          return makeFrameInput({ moveX: s.x > atX(M2_ROUTE.cp2X) ? -1 : 1 });
        }

        // ------------------------------------------------ crawler 4 & goal
        case 'to-crawler4': {
          const crawler = enemy(8);
          if (!crawler.alive) {
            setPhase('to-goal');
            return makeFrameInput({ moveX: 1 });
          }
          const dist = enemyPointDistance(s, crawler);
          if (s.grounded && dist <= M2_ROUTE.crawlerZipRange) {
            const aim = aimAt(s, crawler);
            setPhase('crawler4-zip');
            return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
          }
          return makeFrameInput({ moveX: crawler.x >= s.x ? 1 : -1 });
        }
        case 'crawler4-zip': {
          const crawler = enemy(8);
          if (!crawler.alive) {
            setPhase('to-goal');
            return makeFrameInput({ moveX: 1 });
          }
          return zipStep(s, crawler, 'crawler4-slash');
        }
        case 'crawler4-slash': {
          const crawler = enemy(8);
          if (slashDone(s, crawler)) setPhase('to-goal');
          return makeFrameInput();
        }
        case 'to-goal':
          return makeFrameInput({ moveX: 1 });
      }
    },
  };
}
