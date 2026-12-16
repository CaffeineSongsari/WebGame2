import {
  ENEMY_GRAPPLE_CONE,
  ENEMY_GRAPPLE_RANGE,
  findEnemyGrappleTarget,
  getEnemyGrapplePoint,
  type EnemyEntity,
} from '../../src/gameplay/combat/enemies';
import type { ProjectileSnapshot } from '../../src/gameplay/combat/state';
import type { TileGrid } from '../../src/gameplay/collision/TileGrid';
import { PLAYER_HALF_H, ROPE_MIN_LENGTH, TILE_SIZE } from '../../src/gameplay/constants';
import {
  CH301_ANCHORS,
  CH301_CLIMB1_ANCHORS,
  CH301_CLIMB2_ANCHORS,
  type Ch301AnchorName,
} from '../../src/gameplay/level/ch301Level';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears campaign CH.3-01
 * ("CH.3-01 본사 타워") from the maintenance lobby spawn to the upper
 * transfer-deck goal using only normal player inputs (no reset/respawn) on the
 * real level with all eight enemies, projectiles and hazards active.
 *
 * Linear phase machine driven every fixed step by the live simulation view:
 *
 *   lobby-run / drone1-kill / drone1-slash
 *     walk right through the lobby sign, zip the lobby security drone (id 1)
 *     with the light enemy hook and kill it with a released Momentum Slash,
 *     air-braking so the fall lands back on the lobby floor.
 *   to-canopy / jump-canopy / reel-canopy / swing-canopy / air-f1
 *     run to the gap A edge under the broken glass canopy, jump, free
 *     SURFACE-hook the canopy underside, reel to min rope, swing right and
 *     release to drop onto F1 (the security office deck).
 *   to-cp1 / crawler2-kill / crawler2-slash
 *     trigger cp1, then zip-slash the F1 ground crawler (id 2).
 *   f1-turret-approach / run / jump / fight
 *     stand at the left bait spot, wait for the ledge turret (id 3) to fire,
 *     run right and jump + air-dash onto the raised planter ledge, then
 *     guard-break and kill the turret with the grounded combo.
 *   to-climb1 + climb1 (a1 -> a2 -> a3 -> a4 -> a5) / air-f2
 *     walk off the ledge, stop at F1's right edge and chain five anchors,
 *     settling at min rope over each before releasing to the next; release
 *     from a5 straight down onto the F2 balcony right end (col 81).
 *   f2-cp2 / f2-log / f2-drone-kill / f2-drone-slash
 *     walk left through cp2 and the lore log, then zip-slash the mezzanine
 *     security drone (id 4) hovering in the atrium airspace.
 *   f2-crawler-kill / f2-crawler-slash
 *     zip-slash the mezzanine ground crawler (id 5).
 *   f2-turret-approach / run / jump / fight
 *     mirrored second turret post: stand at the right bait spot, wait for the
 *     ledge turret (id 6) to fire, run left and jump + air-dash onto the
 *     ledge, then guard-break and kill it.
 *   to-climb2 / moth-kill / moth-slash / climb2 (b1 -> b2 -> b3 -> b4 -> b5)
 *     walk left off the ledge; once the gap moth (id 7) is in enemy-hook
 *     range, zip-slash it over the left atrium gap and in mid-air chain the
 *     second five-anchor climb, settling per anchor and dropping from b5 onto
 *     F3's left end (col 33).
 *   air-f3 / f3-cp3 / f3-drone-kill / f3-drone-slash / to-goal
 *     land, walk through cp3, zip-slash the last F3 security drone (id 8),
 *     land and walk right into the transfer-deck goal tile.
 *
 * Every transition reads live simulation state (position, grounding, rope
 * length/target, attack phase, enemy HP/type, HUD projectiles, grid), so the
 * run is deterministic and reproduces exactly from the recorded inputs.
 */

export interface Ch301BotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
  grid: TileGrid;
}

export type Ch301BotPhase =
  | 'lobby-run'
  | 'drone1-kill'
  | 'drone1-slash'
  | 'to-canopy'
  | 'jump-canopy'
  | 'reel-canopy'
  | 'swing-canopy'
  | 'air-f1'
  | 'to-cp1'
  | 'crawler2-kill'
  | 'crawler2-slash'
  | 'f1-turret-approach'
  | 'f1-turret-run'
  | 'f1-turret-jump'
  | 'f1-turret-fight'
  | 'to-climb1'
  | 'climb1'
  | 'air-f2'
  | 'f2-cp2'
  | 'f2-log'
  | 'f2-drone-kill'
  | 'f2-drone-slash'
  | 'f2-crawler-kill'
  | 'f2-crawler-slash'
  | 'f2-turret-approach'
  | 'f2-turret-run'
  | 'f2-turret-jump'
  | 'f2-turret-fight'
  | 'to-climb2'
  | 'moth-kill'
  | 'moth-slash'
  | 'climb2'
  | 'air-f3'
  | 'f3-cp3'
  | 'f3-drone-kill'
  | 'f3-drone-slash'
  | 'to-goal';

export interface Ch301Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: Ch301BotPhase;
  /** Compute the input for the next fixed step from the current live view. */
  next(view: Ch301BotView): FrameInput;
}

/** Trigger thresholds and route coordinates for CH.3-01 (world px / px per second). */
export const CH301_ROUTE = {
  /** Standing player-center y on each deck the route lands on. */
  lobbyGroundY: 37 * TILE_SIZE - PLAYER_HALF_H, // 581
  f1GroundY: 36 * TILE_SIZE - PLAYER_HALF_H, // 565
  f1LedgeStandY: 34 * TILE_SIZE - PLAYER_HALF_H, // 533
  f2GroundY: 24 * TILE_SIZE - PLAYER_HALF_H, // 373
  f2LedgeStandY: 22 * TILE_SIZE - PLAYER_HALF_H, // 341
  f3GroundY: 12 * TILE_SIZE - PLAYER_HALF_H, // 181

  /** Lobby: x after the sign trigger where the drone-1 engagement begins. */
  lobbyEngageX: 92,
  /** Max enemy-hook distance used when engaging light enemies (hook max 180). */
  enemyZipRange: 165,
  /** Release a light-enemy zip into a Momentum Slash once within this distance (px). */
  enemySlashReleaseDist: 64,

  /** Gap A canopy swing launch (lobby right edge x=336 -> jump 20px before it). */
  canopyJumpX: 316,
  /** Aim point inside the broken glass canopy slab (cols 26-33, rows 27-28). */
  canopyAim: { x: 488, y: 448 },
  /** Press the surface hook only once the jump has risen above this y. */
  canopyHookMaxY: 554,
  /** Release the canopy swing while moving right at min rope (tuned). */
  canopyReleaseMinX: 462,
  canopyReleaseMinVx: 20,
  /** Max pendulum speed treated as settled before releasing a chain anchor. */
  chainSettleTolX: 6,
  chainSettleMaxSpeed: 18,

  /** Checkpoint / landmark x positions (player centers). */
  cp1X: 35 * TILE_SIZE + TILE_SIZE / 2, // 568
  cp2X: 79 * TILE_SIZE + TILE_SIZE / 2, // 1272
  cp3X: 37 * TILE_SIZE + TILE_SIZE / 2, // 600
  /** Lore log trigger x (col 75) and the guaranteed-triggered walk-past x. */
  logX: 75 * TILE_SIZE + TILE_SIZE / 2, // 1208
  logPastX: 1224,
  /** Goal x (col 105 center). */
  goalX: 105 * TILE_SIZE + TILE_SIZE / 2, // 1688

  /**
   * F1 turret post (ledge cols 62-65, top row 34; turret stands on the ledge's
   * left column at x=1000, 210px range starts at x=790). The bait spot is also
   * the jump launch point (target x=942, settles near x=940): the bot waits
   * there until a fresh shot is fired at it, then jumps + air-dashes right
   * onto the ledge to land near x=1033 inside the grounded combo window.
   */
  f1LedgeMaxY: 549,
  f1TurretBaitX: 942,
  f1TurretJumpX: 942,
  /**
   * F2 mirrored turret post (ledge cols 49-52, top row 22; turret stands on
   * the ledge's right column at x=840, 210px range ends at x=1050). Mirrored
   * bait/jump spot (target x=898, settles near x=900) and jump + air-dash left
   * onto the ledge to land near x=807 inside the combo window.
   */
  f2LedgeMaxY: 357,
  f2TurretBaitX: 898,
  f2TurretJumpX: 898,
  /** Turret fireTimer above this means it just fired and is reloading (s). */
  turretFiredFireTimer: 1.0,
  /** Melee combo distance window around a stationary turret (px). */
  comboMinDist: 8,
  comboMaxDist: 40,
  /** Jump apex detection: air-dash once vertical speed rises above this (px/s). */
  apexVy: -50,

  /** F1 right-edge stop center where climb 1's anchor a1 is hooked (edge x=1392). */
  f1EdgeStopX: 1376,
  /** F2 left-edge wait center for the moth engagement (edge x=704). */
  f2EdgeStopX: 716,
  /** Launch stand used by the level reachability proof (F1/F2 edge centers). */
  cpTolerance: 4,
  baitTolerance: 2,
} as const;

const ROPE_MIN_EPS = 1e-4;
const STEP_DT = 1 / 60;
const STEP_GRAVITY = 780;
const MOMENTUM_AIR_STALL = 0.45;
/** Attack steps between pressing attack in mid-air and the first active hitbox step. */
const AIR_SLASH_STEPS_TO_ACTIVE = 5;

type AnchorPoint = { x: number; y: number; tx: number; ty: number };

function walkToward(currentX: number, targetX: number, tolerance: number): number {
  const dx = targetX - currentX;
  return Math.abs(dx) <= tolerance ? 0 : Math.sign(dx);
}

function aimAt(s: Readonly<PlayerSnapshot>, point: { x: number; y: number }) {
  return { aimX: point.x - s.x, aimY: point.y - s.y };
}

function ropeAtMin(s: Readonly<PlayerSnapshot>): boolean {
  return s.rope.attached && s.rope.length <= ROPE_MIN_LENGTH + ROPE_MIN_EPS;
}

function enemyPointDistance(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): number {
  const point = getEnemyGrapplePoint(enemy);
  return Math.hypot(point.x - s.x, point.y - s.y);
}

function enemyAim(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity) {
  return aimAt(s, getEnemyGrapplePoint(enemy));
}

/**
 * Predict whether releasing the hook and pressing attack on this step turns
 * into an airborne Momentum Slash that overlaps `enemy` on its first active
 * step (same predictive test as the CH.2 route bots).
 */
function airMomentumSlashWouldHit(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): boolean {
  if (Math.hypot(s.vx, s.vy) < 150) return false;
  const t = AIR_SLASH_STEPS_TO_ACTIVE * STEP_DT;
  const vy0 = s.vy > 0 ? s.vy * MOMENTUM_AIR_STALL : s.vy;
  const px = s.x + s.vx * t;
  const py = s.y + vy0 * t + 0.5 * STEP_GRAVITY * t * t;
  const facing = Math.sign(enemy.x - s.x) || s.facing;
  const hbX = px + facing * 20;
  const hbY = py - 2;
  return (
    Math.abs(hbX - enemy.x) <= 18 + enemy.halfW &&
    Math.abs(hbY - enemy.y) <= 15 + enemy.halfH
  );
}

/**
 * Stand-and-combo loop for an armored turret on a flat ledge: alternate sides
 * of the stationary turret, chain 1 -> 2 -> 3 (the finisher breaks armor) and
 * then finish with 1 -> 2.
 */
function meleeCombo(
  s: Readonly<PlayerSnapshot>,
  enemy: EnemyEntity,
  minDist: number,
  maxDist: number,
): FrameInput {
  const dist = Math.abs(enemy.x - s.x);
  const side = s.x >= enemy.x ? 1 : -1;
  const attack = s.attack;
  if (attack.active) {
    return makeFrameInput({ moveX: -side, attackPressed: attack.step < 3 });
  }
  if (dist < minDist) return makeFrameInput({ moveX: side });
  if (dist > maxDist) return makeFrameInput({ moveX: -side });
  return makeFrameInput({ moveX: -side, attackPressed: true });
}

interface ChainState {
  names: readonly Ch301AnchorName[];
  index: number;
  after: Ch301BotPhase;
}

export function createCh301Bot(): Ch301Bot {
  let phase: Ch301BotPhase = 'lobby-run';
  let framesInPhase = 0;
  let dashed = false;
  let chain: ChainState | null = null;
  /** Turret-bait arming flags: only react to a fresh shot once waiting at bait. */
  let f1Armed = false;
  let f2Armed = false;

  const setPhase = (next: Ch301BotPhase): void => {
    if (next === phase) return;
    phase = next;
    framesInPhase = 0;
  };

  function enterChain(names: readonly Ch301AnchorName[], after: Ch301BotPhase): void {
    chain = { names, index: 0, after };
  }

  /** Advance the active anchor chain (attach / reel+settle / release-transfer). */
  function runChain(s: Readonly<PlayerSnapshot>): FrameInput {
    if (!chain) return makeFrameInput();
    const name = chain.names[chain.index]!;
    const anchor = CH301_ANCHORS[name] as AnchorPoint;
    const attachedToThis =
      s.rope.attached &&
      s.rope.targetKind === 'anchor' &&
      s.rope.anchorTileX === anchor.tx &&
      s.rope.anchorTileY === anchor.ty;
    if (attachedToThis) {
      if (!ropeAtMin(s)) {
        return makeFrameInput({
          ...aimAt(s, anchor),
          reel: -1,
          grappleHeld: true,
        });
      }
      const settled =
        Math.abs(s.x - anchor.x) <= CH301_ROUTE.chainSettleTolX &&
        Math.abs(s.vx) <= CH301_ROUTE.chainSettleMaxSpeed &&
        Math.abs(s.vy) <= CH301_ROUTE.chainSettleMaxSpeed;
      if (settled) {
        if (chain.index < chain.names.length - 1) {
          chain.index += 1;
          // Release frame: drop the grapple so the next frame attaches the next anchor.
          return makeFrameInput({ moveX: 0 });
        }
        const after = chain.after;
        chain = null;
        setPhase(after);
        return makeFrameInput({ moveX: 0 });
      }
      // Damp the min-rope pendulum by pumping against its horizontal velocity.
      const brake = Math.abs(s.vx) <= 6 ? 0 : -Math.sign(s.vx);
      return makeFrameInput({
        ...aimAt(s, anchor),
        moveX: brake,
        reel: -1,
        grappleHeld: true,
      });
    }
    if (s.rope.attached) {
      // Attached to something unexpected: release a frame and retry.
      return makeFrameInput({ moveX: 0 });
    }
    return makeFrameInput({
      ...aimAt(s, anchor),
      reel: -1,
      grapplePressed: true,
      grappleHeld: true,
    });
  }

  function decide(view: Ch301BotView): FrameInput {
    const { state: s, enemies, grid } = view;
    framesInPhase += 1;

    const enemy = (id: number): EnemyEntity => {
      const found = enemies.find((candidate) => candidate.id === id);
      if (!found) throw new Error(`CH.3-01 bot: missing enemy id ${id}`);
      return found;
    };

    const turretJustFired = (id: number): boolean =>
      enemy(id).fireTimer > CH301_ROUTE.turretFiredFireTimer;

    /** Attach to and zip toward a light enemy, then release into a Momentum Slash. */
    function zipStep(
      enemyId: number,
      slashPhase: Ch301BotPhase,
      moveXWhenOutOfRange?: number,
    ): FrameInput {
      const target = enemy(enemyId);
      const aim = enemyAim(s, target);
      if (!s.rope.attached) {
        const dist = enemyPointDistance(s, target);
        if (dist <= CH301_ROUTE.enemyZipRange) {
          const candidate = findEnemyGrappleTarget({
            originX: s.x,
            originY: s.y,
            dirX: aim.aimX,
            dirY: aim.aimY,
            range: ENEMY_GRAPPLE_RANGE,
            cone: ENEMY_GRAPPLE_CONE,
            grid,
            enemies,
          });
          if (candidate && candidate.enemyId === enemyId) {
            return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
          }
        }
        if (moveXWhenOutOfRange !== undefined && s.grounded) {
          return makeFrameInput({ ...aim, moveX: moveXWhenOutOfRange });
        }
        return makeFrameInput({ ...aim, moveX: 0 });
      }
      if (s.rope.targetKind === 'enemy' && s.rope.enemyId === enemyId) {
        const dist = enemyPointDistance(s, target);
        const approaching = (target.x - s.x) * s.vx > 0;
        // On the ground the slash starts with a fixed ground lunge instead of
        // the retained zip speed, so wait until the crawler is inside lunge reach.
        const groundedCrawler = s.grounded && target.type === 'crawler' && dist <= 42;
        const airSlash =
          !s.grounded &&
          dist <= CH301_ROUTE.enemySlashReleaseDist &&
          approaching &&
          airMomentumSlashWouldHit(s, target);
        const canSlash = groundedCrawler || airSlash;
        if (canSlash) {
          const dir = Math.sign(target.x - s.x) || s.facing;
          setPhase(slashPhase);
          return makeFrameInput({ ...aim, moveX: dir, attackPressed: true });
        }
        return makeFrameInput({ ...aim, grappleHeld: true });
      }
      return makeFrameInput({ moveX: 0 });
    }

    /**
     * Shared wait for a zip-slash kill: keep following the Momentum Slash while
     * the attack / fall finishes, retrying the zip if the slash missed.
     */
    function slashStep(
      enemyId: number,
      killPhase: Ch301BotPhase,
      nextPhase: Ch301BotPhase,
    ): FrameInput | null {
      const target = enemy(enemyId);
      if (target.alive) {
        if (!s.attack.active) {
          setPhase(killPhase);
          return null;
        }
        return makeFrameInput();
      }
      if (!s.attack.active && s.grounded) {
        setPhase(nextPhase);
        return null;
      }
      // Air-brake the post-slash drift so a mid-air kill lands on safe floor.
      const brake = s.grounded ? 0 : -Math.sign(s.vx);
      return makeFrameInput({ moveX: brake });
    }

    for (let guard = 0; guard < 16; guard += 1) {
      // Active anchor-chain phases delegate to the chain runner.
      if (chain !== null && (phase === 'climb1' || phase === 'climb2')) {
        return runChain(s);
      }

      switch (phase) {
        // ---------------------------------------------------- lower lobby
        case 'lobby-run': {
          if (!s.grounded) return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
          if (s.x >= CH301_ROUTE.lobbyEngageX) {
            setPhase('drone1-kill');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'drone1-kill': {
          if (!enemy(1).alive) {
            setPhase('to-canopy');
            continue;
          }
          return zipStep(1, 'drone1-slash', 1);
        }

        case 'drone1-slash': {
          const next = slashStep(1, 'drone1-kill', 'to-canopy');
          if (next !== null) return next;
          continue;
        }

        // ----------------------------------------- gap A / glass canopy
        case 'to-canopy': {
          if (!s.grounded) return makeFrameInput();
          if (s.x >= CH301_ROUTE.canopyJumpX) {
            dashed = false;
            setPhase('jump-canopy');
            return makeFrameInput({
              moveX: 1,
              jumpPressed: true,
              jumpHeld: true,
              ...aimAt(s, CH301_ROUTE.canopyAim),
            });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'jump-canopy': {
          if (s.rope.attached) {
            setPhase('reel-canopy');
            continue;
          }
          if (s.grounded && framesInPhase > 5) {
            setPhase('to-canopy');
            continue;
          }
          const press = !s.grounded && s.y <= CH301_ROUTE.canopyHookMaxY;
          return makeFrameInput({
            moveX: 1,
            jumpHeld: s.vy < 0,
            grapplePressed: press,
            grappleHeld: press,
            ...aimAt(s, CH301_ROUTE.canopyAim),
          });
        }

        case 'reel-canopy': {
          if (!s.rope.attached) {
            setPhase('air-f1');
            continue;
          }
          if (ropeAtMin(s)) {
            setPhase('swing-canopy');
            continue;
          }
          return makeFrameInput({
            moveX: 0,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, CH301_ROUTE.canopyAim),
          });
        }

        case 'swing-canopy': {
          if (!s.rope.attached) {
            setPhase('air-f1');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= CH301_ROUTE.canopyReleaseMinX &&
            s.vx >= CH301_ROUTE.canopyReleaseMinVx
          ) {
            dashed = false;
            setPhase('air-f1');
            return makeFrameInput({ moveX: 1 });
          }
          return makeFrameInput({
            moveX: 1,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, CH301_ROUTE.canopyAim),
          });
        }

        case 'air-f1': {
          if (s.grounded) {
            if (s.y <= CH301_ROUTE.f1GroundY + 4) {
              setPhase('to-cp1');
              continue;
            }
            setPhase('to-canopy');
            continue;
          }
          if (!dashed) {
            // One air dash right carries the released canopy swing onto F1.
            dashed = true;
            return makeFrameInput({ moveX: 1, dashPressed: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------- F1 security office
        case 'to-cp1': {
          if (s.checkpointIndex >= 1) {
            setPhase('crawler2-kill');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          return makeFrameInput({
            moveX: walkToward(s.x, CH301_ROUTE.cp1X, CH301_ROUTE.cpTolerance),
          });
        }

        case 'crawler2-kill': {
          const crawler = enemy(2);
          if (!crawler.alive) {
            setPhase('crawler2-slash');
            continue;
          }
          if (s.grounded && enemyPointDistance(s, crawler) <= CH301_ROUTE.enemyZipRange) {
            return zipStep(2, 'crawler2-slash');
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'crawler2-slash': {
          const next = slashStep(2, 'crawler2-kill', 'f1-turret-approach');
          if (next !== null) return next;
          continue;
        }

        // ------------------------------------------------- F1 turret post
        case 'f1-turret-approach': {
          const turret = enemy(3);
          if (!turret.alive) {
            setPhase('f1-turret-run');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < CH301_ROUTE.f1LedgeMaxY) {
            setPhase('f1-turret-fight');
            continue;
          }
          const baitX = CH301_ROUTE.f1TurretBaitX;
          const dx3 = baitX - s.x;
          if (Math.abs(dx3) <= CH301_ROUTE.baitTolerance && Math.abs(s.vx) <= 8) {
            // Settled at the bait/jump spot: wait for a fresh shot aimed at us.
            if (!f1Armed) {
              if (!turretJustFired(3)) f1Armed = true;
              return makeFrameInput();
            }
            if (turretJustFired(3)) {
              setPhase('f1-turret-run');
              continue;
            }
            return makeFrameInput();
          }
          // Still approaching (ignore the turret's first shot fired behind us).
          f1Armed = false;
          const dir3 = Math.sign(dx3) || 0;
          if (s.vx * dir3 > 1 && Math.abs(dx3) <= (s.vx * s.vx) / 2400 + 2) {
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: dir3 });
        }

        case 'f1-turret-run': {
          const turret = enemy(3);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('to-climb1');
              continue;
            }
            return makeFrameInput();
          }
          if (!s.grounded) {
            setPhase('f1-turret-jump');
            continue;
          }
          if (s.y < CH301_ROUTE.f1LedgeMaxY) {
            setPhase('f1-turret-fight');
            continue;
          }
          if (s.x >= CH301_ROUTE.f1TurretJumpX - 3) {
            dashed = false;
            setPhase('f1-turret-jump');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'f1-turret-jump': {
          if (s.grounded) {
            if (s.y < CH301_ROUTE.f1LedgeMaxY) {
              setPhase('f1-turret-fight');
              continue;
            }
            setPhase('f1-turret-approach');
            continue;
          }
          if (!dashed && s.vy > CH301_ROUTE.apexVy) {
            dashed = true;
            return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0, dashPressed: true });
          }
          return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
        }

        case 'f1-turret-fight': {
          const turret = enemy(3);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('to-climb1');
              continue;
            }
            return makeFrameInput();
          }
          if (s.grounded && s.y > CH301_ROUTE.f1LedgeMaxY) {
            setPhase('f1-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return meleeCombo(
            s,
            turret,
            CH301_ROUTE.comboMinDist,
            CH301_ROUTE.comboMaxDist,
          );
        }

        // ------------------------------------------------ climb 1 (a1..a5)
        case 'to-climb1': {
          if (s.attack.active) return makeFrameInput();
          if (!s.grounded) {
            return makeFrameInput({
              moveX: s.x < CH301_ROUTE.f1EdgeStopX ? 1 : 0,
            });
          }
          if (s.y < CH301_ROUTE.f1GroundY - 4) {
            // Still on the turret ledge: walk right off its edge.
            return makeFrameInput({ moveX: 1 });
          }
          if (
            Math.abs(s.x - CH301_ROUTE.f1EdgeStopX) <= 2 &&
            Math.abs(s.vx) < 12
          ) {
            enterChain(CH301_CLIMB1_ANCHORS, 'air-f2');
            setPhase('climb1');
            continue;
          }
          return makeFrameInput({
            moveX: walkToward(s.x, CH301_ROUTE.f1EdgeStopX, 2),
          });
        }

        case 'climb1': {
          return runChain(s);
        }

        // ------------------------------------------------ F2 mezzanine deck
        case 'air-f2': {
          if (s.grounded) {
            if (Math.abs(s.y - CH301_ROUTE.f2GroundY) < 3) {
              setPhase('f2-cp2');
              continue;
            }
            // Unexpected landing: fall back to the F1 launch if we are below.
            if (s.y > CH301_ROUTE.f1GroundY - 4) {
              setPhase('to-climb1');
              continue;
            }
          }
          const brake = Math.abs(s.vx) > 10 ? -Math.sign(s.vx) : 0;
          return makeFrameInput({ moveX: brake });
        }

        case 'f2-cp2': {
          if (s.checkpointIndex >= 2) {
            setPhase('f2-log');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          return makeFrameInput({ moveX: -1 });
        }

        case 'f2-log': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          if (s.x <= CH301_ROUTE.logPastX) {
            setPhase('f2-drone-kill');
            continue;
          }
          return makeFrameInput({ moveX: -1 });
        }

        case 'f2-drone-kill': {
          if (!enemy(4).alive) {
            setPhase('f2-drone-slash');
            continue;
          }
          return zipStep(4, 'f2-drone-slash', -1);
        }

        case 'f2-drone-slash': {
          const next = slashStep(4, 'f2-drone-kill', 'f2-crawler-kill');
          if (next !== null) return next;
          continue;
        }

        case 'f2-crawler-kill': {
          const crawler = enemy(5);
          if (!crawler.alive) {
            setPhase('f2-crawler-slash');
            continue;
          }
          if (s.grounded && enemyPointDistance(s, crawler) <= CH301_ROUTE.enemyZipRange) {
            return zipStep(5, 'f2-crawler-slash', -1);
          }
          if (!s.grounded) {
            const brake = Math.abs(s.vx) > 10 ? -Math.sign(s.vx) : 0;
            return makeFrameInput({ moveX: brake });
          }
          return makeFrameInput({ moveX: -1 });
        }

        case 'f2-crawler-slash': {
          const next = slashStep(5, 'f2-crawler-kill', 'f2-turret-approach');
          if (next !== null) return next;
          continue;
        }

        // ------------------------------------------------- F2 mirrored turret
        case 'f2-turret-approach': {
          const turret = enemy(6);
          if (!turret.alive) {
            setPhase('f2-turret-run');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: -1 });
          if (s.y < CH301_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-fight');
            continue;
          }
          const baitX = CH301_ROUTE.f2TurretBaitX;
          const dx6 = baitX - s.x;
          if (Math.abs(dx6) <= CH301_ROUTE.baitTolerance && Math.abs(s.vx) <= 8) {
            if (!f2Armed) {
              if (!turretJustFired(6)) f2Armed = true;
              return makeFrameInput();
            }
            if (turretJustFired(6)) {
              setPhase('f2-turret-run');
              continue;
            }
            return makeFrameInput();
          }
          f2Armed = false;
          const dir6 = Math.sign(dx6) || 0;
          if (s.vx * dir6 > 1 && Math.abs(dx6) <= (s.vx * s.vx) / 2400 + 2) {
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: dir6 });
        }

        case 'f2-turret-run': {
          const turret = enemy(6);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('to-climb2');
              continue;
            }
            return makeFrameInput();
          }
          if (!s.grounded) {
            setPhase('f2-turret-jump');
            continue;
          }
          if (s.y < CH301_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-fight');
            continue;
          }
          if (s.x <= CH301_ROUTE.f2TurretJumpX + 3) {
            dashed = false;
            setPhase('f2-turret-jump');
            return makeFrameInput({ moveX: -1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: -1 });
        }

        case 'f2-turret-jump': {
          if (s.grounded) {
            if (s.y < CH301_ROUTE.f2LedgeMaxY) {
              setPhase('f2-turret-fight');
              continue;
            }
            setPhase('f2-turret-approach');
            continue;
          }
          if (!dashed && s.vy > CH301_ROUTE.apexVy) {
            dashed = true;
            return makeFrameInput({ moveX: -1, jumpHeld: s.vy < 0, dashPressed: true });
          }
          return makeFrameInput({ moveX: -1, jumpHeld: s.vy < 0 });
        }

        case 'f2-turret-fight': {
          const turret = enemy(6);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('to-climb2');
              continue;
            }
            return makeFrameInput();
          }
          if (s.grounded && s.y > CH301_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return meleeCombo(
            s,
            turret,
            CH301_ROUTE.comboMinDist,
            CH301_ROUTE.comboMaxDist,
          );
        }

        // ---------------------------------------- climb 2 / gap moth (b1..b5)
        case 'to-climb2': {
          const moth = enemy(7);
          if (!moth.alive) {
            enterChain(CH301_CLIMB2_ANCHORS, 'air-f3');
            setPhase('climb2');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: -1 });
          const dist = enemyPointDistance(s, moth);
          if (dist <= CH301_ROUTE.enemyZipRange) {
            const aim = enemyAim(s, moth);
            const candidate = findEnemyGrappleTarget({
              originX: s.x,
              originY: s.y,
              dirX: aim.aimX,
              dirY: aim.aimY,
              range: ENEMY_GRAPPLE_RANGE,
              cone: ENEMY_GRAPPLE_CONE,
              grid,
              enemies,
            });
            if (candidate && candidate.enemyId === 7) {
              setPhase('moth-kill');
              continue;
            }
          }
          if (s.x <= CH301_ROUTE.f2EdgeStopX) return makeFrameInput();
          return makeFrameInput({ moveX: -1 });
        }

        case 'moth-kill': {
          if (!enemy(7).alive) {
            setPhase('moth-slash');
            continue;
          }
          return zipStep(7, 'moth-slash', -1);
        }

        case 'moth-slash': {
          const moth = enemy(7);
          if (!moth.alive && !s.attack.active) {
            enterChain(CH301_CLIMB2_ANCHORS, 'air-f3');
            setPhase('climb2');
            continue;
          }
          if (!s.attack.active && moth.alive) {
            setPhase('to-climb2');
            return makeFrameInput();
          }
          return makeFrameInput();
        }

        case 'climb2': {
          return runChain(s);
        }

        // ---------------------------------------------- F3 transfer deck
        case 'air-f3': {
          if (s.grounded) {
            if (Math.abs(s.y - CH301_ROUTE.f3GroundY) < 3) {
              setPhase('f3-cp3');
              continue;
            }
            return makeFrameInput();
          }
          const brake = Math.abs(s.vx) > 10 ? -Math.sign(s.vx) : 0;
          return makeFrameInput({ moveX: brake });
        }

        case 'f3-cp3': {
          if (s.checkpointIndex >= 3) {
            setPhase('f3-drone-kill');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          return makeFrameInput({
            moveX: walkToward(s.x, CH301_ROUTE.cp3X, CH301_ROUTE.cpTolerance),
          });
        }

        case 'f3-drone-kill': {
          if (!enemy(8).alive) {
            setPhase('f3-drone-slash');
            continue;
          }
          return zipStep(8, 'f3-drone-slash', 1);
        }

        case 'f3-drone-slash': {
          const next = slashStep(8, 'f3-drone-kill', 'to-goal');
          if (next !== null) return next;
          continue;
        }

        case 'to-goal': {
          if (!s.grounded) return makeFrameInput();
          return makeFrameInput({
            moveX: walkToward(s.x, CH301_ROUTE.goalX, CH301_ROUTE.baitTolerance),
          });
        }
      }
    }
    return makeFrameInput();
  }

  return {
    get phase(): Ch301BotPhase {
      return phase;
    },
    next(view: Ch301BotView): FrameInput {
      return decide(view);
    },
  };
}
