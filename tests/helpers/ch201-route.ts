import {
  getEnemyGrapplePoint,
  type EnemyEntity,
} from '../../src/gameplay/combat/enemies';
import type { ProjectileSnapshot } from '../../src/gameplay/combat/state';
import type { TileGrid } from '../../src/gameplay/collision/TileGrid';
import { ROPE_MIN_LENGTH, TILE_SIZE } from '../../src/gameplay/constants';
import { CH201_ANCHORS } from '../../src/gameplay/level/ch201Level';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears campaign CH.2-01
 * ("CH.2-01 멈춘 공사장") from spawn to goal using only normal player inputs
 * (no reset/respawn) on the real level, enemies, projectiles and hazards
 * included.
 *
 * It reads the live simulation view (player, enemies, projectiles, grid)
 * every fixed step and follows a linear phase machine:
 *
 *   entrance-run      -> run right past the lore sign, jump the 2-tile rusted
 *                        barricade and switch to the drone fight mid-jump
 *   drone1-kill/slash -> zip-hook the first security drone (id 1) and kill it
 *                        with a released Momentum Slash over solid ground
 *   pit + gap A       -> jump the 3-tile entrance pit, jump at the gap A edge,
 *                        free SURFACE hook the broken deck underside, reel to
 *                        min rope and swing right, release mid-swing onto
 *                        anchor A0, damp the min-rope pendulum, drop right
 *                        onto terrace T1
 *   cp1 + crawler1    -> walk through cp1, zip-slash crawler 2 from the
 *                        checkpoint, then run to T1's right edge
 *   gap B chain       -> hook A1, reel to min, release + chain A2, A3, A4
 *                        (release + re-hook on the next frame each time), damp
 *                        the min-rope pendulum under A4 and drop right onto
 *                        the mid yard
 *   cp2 + lore log    -> walk through cp2 and past the work-yard log trigger
 *   yard moth/crawler -> zip-slash the hovering moth (id 3), then the yard
 *                        crawler (id 4)
 *   turret post       -> jump onto the bait step (cols 94-96), settle at the
 *                        step's bait spot, wait for the turret (id 5) to fire
 *                        its spore, jump left and air-dash over the shot onto
 *                        the raised ledge, then run the stand-and-combo loop
 *                        (blocked, blocked, guard-break finisher, follow-ups)
 *   tower climb       -> jump from the ledge onto the step, settle, hook D1
 *                        from the step edge, chain D1 -> D2 -> D3 reeling (and
 *                        pumping right on D1/D2 so the next anchor's LOS clears
 *                        the current anchor tile), release straight down
 *   cp3 + deck drones -> walk through cp3, zip-slash drone 6 and then drone 7
 *                        on the tower deck (the zip staggers each drone before
 *                        it can fire; after the drone 7 slash flings the player
 *                        toward the gap, chain straight into F1 from the air)
 *   final lift        -> reel F1 to min, release + chain F2, reel to min, drop
 *                        onto the steel lift platform and walk into the goal
 *
 * Every transition is driven by live simulation state (position, grounding,
 * velocity, rope length/target, enemy HP/state/fireTimer, projectiles), so
 * the run is deterministic and reproducible from the recorded inputs.
 */

export interface Ch201BotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
  grid: TileGrid;
}

export type Ch201BotPhase =
  | 'entrance-run'
  | 'drone1-kill'
  | 'drone1-slash'
  | 'to-entrance-pit'
  | 'jump-entrance-pit'
  | 'to-gap-a'
  | 'jump-slab'
  | 'reel-slab'
  | 'swing-slab'
  | 'hook-a0'
  | 'reel-a0'
  | 'swing-a0'
  | 'air-t1'
  | 'to-cp1'
  | 'crawler1-kill'
  | 'crawler1-slash'
  | 'to-t1-edge'
  | 'hook-a1'
  | 'reel-a1'
  | 'chain-a2'
  | 'reel-a2'
  | 'chain-a3'
  | 'reel-a3'
  | 'chain-a4'
  | 'reel-a4'
  | 'swing-a4'
  | 'air-t2'
  | 'to-cp2'
  | 'to-log'
  | 'yard-moth-kill'
  | 'yard-moth-slash'
  | 'yard-crawler-kill'
  | 'yard-crawler-slash'
  | 'to-turret-step'
  | 'jump-turret-step'
  | 'bait-turret'
  | 'jump-turret-ledge'
  | 'turret-fight'
  | 'turret-settle'
  | 'to-d1-step-jump'
  | 'jump-d1-step'
  | 'to-d1-launch'
  | 'hook-d1'
  | 'reel-d1'
  | 'chain-d2'
  | 'reel-d2'
  | 'chain-d3'
  | 'reel-d3'
  | 'air-tower'
  | 'to-cp3'
  | 'drone2-kill'
  | 'drone2-slash'
  | 'drone3-kill'
  | 'drone3-slash'
  | 'hook-f1'
  | 'reel-f1'
  | 'chain-f2'
  | 'reel-f2'
  | 'air-goal-platform'
  | 'to-goal';

export interface Ch201Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: Ch201BotPhase;
  /** Compute the input for the next fixed step from the current live view. */
  next(view: Ch201BotView): FrameInput;
}

/** Trigger thresholds and route coordinates for CH.2-01 (world px / px per second). */
export const CH201_ROUTE = {
  /** Standing player-center y on each floor the route lands on. */
  entranceGroundY: 30 * TILE_SIZE - 11, // 469
  t1GroundY: 28 * TILE_SIZE - 11, // 437
  yardGroundY: 26 * TILE_SIZE - 11, // 405
  stepTopY: 24 * TILE_SIZE - 11, // 373
  turretLedgeY: 22 * TILE_SIZE - 11, // 341
  towerDeckY: 14 * TILE_SIZE - 11, // 213
  goalPlatformY: 8 * TILE_SIZE - 11, // 117

  /** Entrance: jump over the 2-tile barricade (cols 9-10 -> x 144..176). */
  barricadeJumpX: 106,
  /** Mid-jump x just past the barricade where the first drone fight starts. */
  barricadeLandX: 132,
  /** Max enemy-hook distance used when engaging light enemies (hook max 180). */
  enemyZipRange: 165,
  /** Release a light-enemy zip into a Momentum Slash once within this distance (px). */
  enemySlashReleaseDist: 64,

  /** 3-tile entrance pit (cols 19-21 -> x 304..352) jump start / landing proof. */
  pitJumpX: 291,
  pitLandMinX: 356,
  /** Gap A broken deck surface-hook launch (edge x=400). */
  slabJumpX: 382,
  /** Aim point inside the deck slab, steep enough to stay outside A0's anchor snap cone. */
  slabAim: { x: 480, y: 320 },
  /** Press the surface hook only once the jump has risen above this y. */
  slabHookMaxY: 436,
  /** Release the slab swing while moving right at min rope (tuned). */
  slabReleaseMinX: 478,
  slabReleaseMinVx: 100,
  /** Max pendulum speed treated as settled before dropping off A0 / A4. */
  settleMaxSpeed: 16,

  /** Checkpoint / landmark x positions (player centers). */
  cp1X: 40 * TILE_SIZE + TILE_SIZE / 2, // 648
  cp2X: 72 * TILE_SIZE + TILE_SIZE / 2, // 1160
  logX: 75 * TILE_SIZE + TILE_SIZE / 2, // 1208
  cp3X: 104 * TILE_SIZE + TILE_SIZE / 2, // 1672
  /** T1 right edge (col 51 ends x=832) where A1 is hooked. */
  t1EdgeX: 825,
  /** Turret post jump onto the bait step (step left face x=1504, top y=384). */
  stepJumpX: 1475,
  /** Bait spot on the step (top row 24, cols 94-96 -> x 1504..1552). */
  baitX: 1530,
  /** Ledge landing threshold: ledge stand y=341 vs step 373 / ground 405. */
  turretLedgeMaxY: 356,
  turretStepMaxY: 390,
  /** Jump apex detection for the bait jump: air-dash once vy rises above this. */
  apexVy: -30,
  /** Turret 1 fireTimer above this means it has just fired and is reloading (s). */
  turretFiredFireTimer: 1.0,
  /** Melee combo distance window around the stationary turret (px). */
  comboMinDist: 24,
  comboMaxDist: 36,
  /** Ledge x to settle at before jumping right onto the bait step. */
  ledgeJumpX: 1448,
  /** Step edge x (step cols 94-96 end x=1552) where D1 is hooked. */
  stepEdgeStopX: 1532,
  /** Anchor zip/landing margins (px). */
  cpTolerance: 4,
  stepTolerance: 3,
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

function attachedTo(s: Readonly<PlayerSnapshot>, anchor: AnchorPoint): boolean {
  return (
    s.rope.attached &&
    s.rope.targetKind === 'anchor' &&
    s.rope.anchorTileX === anchor.tx &&
    s.rope.anchorTileY === anchor.ty
  );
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
 * step (same predictive test as the M2 route's moth zip).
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
  // Keep a 4px safety margin inside the real hitbox so a moving enemy never
  // slips out of the slash on its first active step.
  return (
    Math.abs(hbX - enemy.x) <= 18 + enemy.halfW &&
    Math.abs(hbY - enemy.y) <= 15 + enemy.halfH
  );
}

/**
 * Stand-and-combo loop for an armored turret on a flat ledge: alternate sides
 * of the stationary turret, chain A1 -> A2 -> A3 (the finisher breaks armor)
 * and then finish with A1 -> A2.
 */
function meleeCombo(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): FrameInput {
  const dist = Math.abs(enemy.x - s.x);
  const side = s.x >= enemy.x ? 1 : -1;
  const attack = s.attack;
  if (attack.active) {
    return makeFrameInput({ moveX: -side, attackPressed: attack.step < 3 });
  }
  if (dist < CH201_ROUTE.comboMinDist) return makeFrameInput({ moveX: side });
  if (dist > CH201_ROUTE.comboMaxDist) return makeFrameInput({ moveX: -side });
  return makeFrameInput({ moveX: -side, attackPressed: true });
}

export function createCh201Bot(): Ch201Bot {
  let phase: Ch201BotPhase = 'entrance-run';
  let dashed = false;
  let framesInPhase = 0;

  const setPhase = (next: Ch201BotPhase): void => {
    if (next === phase) return;
    phase = next;
    framesInPhase = 0;
  };

  const attachInput = (
    s: Readonly<PlayerSnapshot>,
    anchor: { x: number; y: number },
    moveX = 0,
  ): FrameInput =>
    makeFrameInput({
      ...aimAt(s, anchor),
      moveX,
      reel: -1,
      grapplePressed: true,
      grappleHeld: true,
    });

  const holdInput = (
    s: Readonly<PlayerSnapshot>,
    anchor: { x: number; y: number },
    moveX = 0,
  ): FrameInput =>
    makeFrameInput({
      ...aimAt(s, anchor),
      moveX,
      reel: -1,
      grappleHeld: true,
    });

  /** Damp a min-rope pendulum by pumping against its horizontal velocity. */
  const settleInput = (
    s: Readonly<PlayerSnapshot>,
    anchor: { x: number; y: number },
  ): FrameInput => {
    const brake = Math.abs(s.vx) <= 6 ? 0 : -Math.sign(s.vx);
    return holdInput(s, anchor, brake);
  };

  function decide(view: Ch201BotView): FrameInput {
    const { state: s, enemies, projectiles, grid } = view;
    framesInPhase += 1;

    const enemy = (id: number): EnemyEntity => {
      const found = enemies.find((candidate) => candidate.id === id);
      if (!found) throw new Error(`CH.2-01 bot: missing enemy id ${id}`);
      return found;
    };

    /** Attach to and zip toward a light enemy, then release into a Momentum Slash. */
    function zipStep(
      enemyId: number,
      slashPhase: Ch201BotPhase,
      moveXWhenOutOfRange?: number,
    ): FrameInput {
      const target = enemy(enemyId);
      const aim = enemyAim(s, target);
      if (!s.rope.attached) {
        const dist = enemyPointDistance(s, target);
        if (dist > CH201_ROUTE.enemyZipRange && moveXWhenOutOfRange !== undefined && s.grounded) {
          return makeFrameInput({ ...aim, moveX: moveXWhenOutOfRange });
        }
        return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
      }
      if (s.rope.targetKind === 'enemy' && s.rope.enemyId === enemyId) {
        const dist = enemyPointDistance(s, target);
        const approaching = (target.x - s.x) * s.vx > 0;
        // On the ground the slash starts with a fixed ground lunge instead of
        // the retained zip speed, so wait until the crawler is inside lunge reach.
        const groundedCrawler = s.grounded && target.type === 'crawler' && dist <= 42;
        const airSlash =
          !s.grounded &&
          dist <= CH201_ROUTE.enemySlashReleaseDist &&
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
      return makeFrameInput({ grappleHeld: true });
    }

    /**
     * Shared wait for a zip-slash kill: keep following the Momentum Slash while
     * the attack / fall finishes, retrying the zip if the slash missed.
     */
    function slashStep(
      enemyId: number,
      killPhase: Ch201BotPhase,
      nextPhase: Ch201BotPhase,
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

    /** Generic reel-and-transfer step for the anchor chains (A1-A4, D1-D3, F1-F2). */
    function chainStep(
      anchor: AnchorPoint,
      nextPhase: Ch201BotPhase,
      isHooked: boolean,
      pump = 0,
    ): FrameInput | null {
      if (!isHooked) {
        if (attachedTo(s, anchor)) return null;
        return attachInput(s, anchor);
      }
      if (ropeAtMin(s)) {
        setPhase(nextPhase);
        return makeFrameInput();
      }
      return holdInput(s, anchor, pump);
    }

    for (let guard = 0; guard < 12; guard += 1) {
      switch (phase) {
        // ------------------------------------------------------- entrance yard
        case 'entrance-run': {
          if (s.x >= CH201_ROUTE.barricadeLandX) {
            setPhase('drone1-kill');
            continue;
          }
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: true });
          }
          // On the excavation yard floor (row 30). Jump the 2-tile barricade.
          if (s.y > CH201_ROUTE.entranceGroundY - 4 && s.x >= CH201_ROUTE.barricadeJumpX) {
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'drone1-kill': {
          if (!enemy(1).alive) {
            setPhase('to-entrance-pit');
            continue;
          }
          return zipStep(1, 'drone1-slash', 1);
        }

        case 'drone1-slash': {
          const next = slashStep(1, 'drone1-kill', 'to-entrance-pit');
          if (next !== null) return next;
          continue;
        }

        // ------------------------------------------- entrance pit & gap A
        case 'to-entrance-pit': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.x >= CH201_ROUTE.pitJumpX) {
            setPhase('jump-entrance-pit');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'jump-entrance-pit': {
          if (s.grounded) {
            if (s.x >= CH201_ROUTE.pitLandMinX) {
              setPhase('to-gap-a');
              continue;
            }
            // Fell back onto the near ledge: retry the jump.
            setPhase(s.x < CH201_ROUTE.pitJumpX ? 'to-entrance-pit' : 'to-gap-a');
            continue;
          }
          return makeFrameInput({ moveX: 1, jumpHeld: true });
        }

        case 'to-gap-a': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.x >= CH201_ROUTE.slabJumpX) {
            setPhase('jump-slab');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'jump-slab': {
          const aim = aimAt(s, CH201_ROUTE.slabAim);
          if (s.rope.attached) {
            setPhase('reel-slab');
            continue;
          }
          if (s.grounded && framesInPhase > 5) {
            setPhase('to-gap-a');
            continue;
          }
          const press = !s.grounded && s.y <= CH201_ROUTE.slabHookMaxY;
          return makeFrameInput({
            moveX: 1,
            jumpHeld: true,
            grapplePressed: press,
            grappleHeld: press,
            ...aim,
          });
        }

        case 'reel-slab': {
          if (!s.rope.attached) {
            setPhase('air-t1');
            continue;
          }
          if (ropeAtMin(s)) {
            setPhase('swing-slab');
            continue;
          }
          return makeFrameInput({
            moveX: 1,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, CH201_ROUTE.slabAim),
          });
        }

        case 'swing-slab': {
          if (!s.rope.attached) {
            setPhase('hook-a0');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= CH201_ROUTE.slabReleaseMinX &&
            s.vx >= CH201_ROUTE.slabReleaseMinVx
          ) {
            setPhase('hook-a0');
            return makeFrameInput({ moveX: 1 });
          }
          return makeFrameInput({
            moveX: 1,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, CH201_ROUTE.slabAim),
          });
        }

        // --------------------------------------- gap A anchor A0 -> terrace T1
        case 'hook-a0': {
          const a0 = CH201_ANCHORS.a0;
          if (s.rope.attached) {
            if (attachedTo(s, a0)) {
              setPhase('reel-a0');
              continue;
            }
            return makeFrameInput({ grappleHeld: true });
          }
          return attachInput(s, a0, 1);
        }

        case 'reel-a0': {
          const a0 = CH201_ANCHORS.a0;
          if (!s.rope.attached || !attachedTo(s, a0)) {
            setPhase('air-t1');
            continue;
          }
          if (ropeAtMin(s)) {
            setPhase('swing-a0');
            continue;
          }
          return holdInput(s, a0, 0);
        }

        case 'swing-a0': {
          const a0 = CH201_ANCHORS.a0;
          if (!s.rope.attached) {
            setPhase('air-t1');
            continue;
          }
          if (
            ropeAtMin(s) &&
            Math.abs(s.x - a0.x) <= 6 &&
            Math.abs(s.vx) <= CH201_ROUTE.settleMaxSpeed &&
            Math.abs(s.vy) <= CH201_ROUTE.settleMaxSpeed
          ) {
            setPhase('air-t1');
            return makeFrameInput({ moveX: 1 });
          }
          return settleInput(s, a0);
        }

        case 'air-t1': {
          if (s.grounded) {
            if (s.y <= CH201_ROUTE.t1GroundY + 4) {
              setPhase('to-cp1');
              continue;
            }
            // Did not reach T1: walk back to the gap A launch spot.
            setPhase('to-gap-a');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------- terrace T1 / cp1
        case 'to-cp1': {
          if (s.checkpointIndex >= 1) {
            setPhase('crawler1-kill');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          return makeFrameInput({
            moveX: walkToward(s.x, CH201_ROUTE.cp1X, CH201_ROUTE.cpTolerance),
          });
        }

        case 'crawler1-kill': {
          if (!enemy(2).alive) {
            setPhase('to-t1-edge');
            continue;
          }
          if (s.grounded && enemyPointDistance(s, enemy(2)) <= CH201_ROUTE.enemyZipRange) {
            return zipStep(2, 'crawler1-slash');
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'crawler1-slash': {
          const next = slashStep(2, 'crawler1-kill', 'to-t1-edge');
          if (next !== null) return next;
          continue;
        }

        case 'to-t1-edge': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.x >= CH201_ROUTE.t1EdgeX) {
            setPhase('hook-a1');
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------ gap B anchor chain
        case 'hook-a1': {
          if (!s.grounded && !s.rope.attached && s.x > CH201_ROUTE.t1EdgeX + 6) {
            // Slid off the edge before attaching: restart the approach.
            setPhase('to-t1-edge');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.a1, 'reel-a1', false);
          if (next === null) {
            setPhase('reel-a1');
            continue;
          }
          return next;
        }

        case 'reel-a1': {
          if (!attachedTo(s, CH201_ANCHORS.a1)) {
            setPhase('hook-a1');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.a1, 'chain-a2', true);
          if (next !== null) return next;
          continue;
        }

        case 'chain-a2': {
          const next = chainStep(CH201_ANCHORS.a2, 'reel-a2', false);
          if (next === null) {
            setPhase('reel-a2');
            continue;
          }
          return next;
        }

        case 'reel-a2': {
          if (!attachedTo(s, CH201_ANCHORS.a2)) {
            setPhase('air-t2');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.a2, 'chain-a3', true);
          if (next !== null) return next;
          continue;
        }

        case 'chain-a3': {
          const next = chainStep(CH201_ANCHORS.a3, 'reel-a3', false);
          if (next === null) {
            setPhase('reel-a3');
            continue;
          }
          return next;
        }

        case 'reel-a3': {
          if (!attachedTo(s, CH201_ANCHORS.a3)) {
            setPhase('air-t2');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.a3, 'chain-a4', true);
          if (next !== null) return next;
          continue;
        }

        case 'chain-a4': {
          const next = chainStep(CH201_ANCHORS.a4, 'reel-a4', false);
          if (next === null) {
            setPhase('reel-a4');
            continue;
          }
          return next;
        }

        case 'reel-a4': {
          if (!attachedTo(s, CH201_ANCHORS.a4)) {
            setPhase('air-t2');
            continue;
          }
          if (!ropeAtMin(s)) {
            return holdInput(s, CH201_ANCHORS.a4, 0);
          }
          setPhase('swing-a4');
          continue;
        }

        case 'swing-a4': {
          if (!s.rope.attached) {
            setPhase('air-t2');
            continue;
          }
          if (
            ropeAtMin(s) &&
            Math.abs(s.x - CH201_ANCHORS.a4.x) <= 6 &&
            Math.abs(s.vx) <= CH201_ROUTE.settleMaxSpeed &&
            Math.abs(s.vy) <= CH201_ROUTE.settleMaxSpeed
          ) {
            setPhase('air-t2');
            return makeFrameInput({ moveX: 1 });
          }
          return settleInput(s, CH201_ANCHORS.a4);
        }

        // -------------------------------------------------- mid work yard T2
        case 'air-t2': {
          if (s.grounded) {
            // Confirm the landing tile is the solid yard floor before walking on.
            const footTx = Math.floor(s.x / TILE_SIZE);
            const footTy = Math.floor((s.y + 11 + 1) / TILE_SIZE);
            if (grid.isSolid(footTx, footTy)) {
              setPhase('to-cp2');
              continue;
            }
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'to-cp2': {
          if (s.checkpointIndex >= 2) {
            setPhase('to-log');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          return makeFrameInput({
            moveX: walkToward(s.x, CH201_ROUTE.cp2X, CH201_ROUTE.cpTolerance),
          });
        }

        case 'to-log': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          const dx = CH201_ROUTE.logX - s.x;
          if (Math.abs(dx) <= CH201_ROUTE.cpTolerance) {
            setPhase('yard-moth-kill');
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: Math.sign(dx) });
        }

        case 'yard-moth-kill': {
          if (!enemy(3).alive) {
            setPhase('yard-crawler-kill');
            continue;
          }
          return zipStep(3, 'yard-moth-slash');
        }

        case 'yard-moth-slash': {
          const next = slashStep(3, 'yard-moth-kill', 'yard-crawler-kill');
          if (next !== null) return next;
          continue;
        }

        case 'yard-crawler-kill': {
          if (!enemy(4).alive) {
            setPhase('to-turret-step');
            continue;
          }
          if (enemyPointDistance(s, enemy(4)) <= CH201_ROUTE.enemyZipRange) {
            return zipStep(4, 'yard-crawler-slash', 1);
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'yard-crawler-slash': {
          const next = slashStep(4, 'yard-crawler-kill', 'to-turret-step');
          if (next !== null) return next;
          continue;
        }

        // ---------------------------------------------------- turret post
        case 'to-turret-step': {
          if (!s.grounded) return makeFrameInput();
          const onGroundFloor = s.y > CH201_ROUTE.turretStepMaxY + 5;
          if (!onGroundFloor) {
            // On the step or ledge already: go straight to the bait spot.
            setPhase('bait-turret');
            continue;
          }
          if (s.x > CH201_ROUTE.stepJumpX + 6) {
            // Overshot after a missed jump: back up to get a running start.
            return makeFrameInput({ moveX: -1 });
          }
          if (s.x >= CH201_ROUTE.stepJumpX) {
            setPhase('jump-turret-step');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'jump-turret-step': {
          if (s.grounded) {
            if (s.y <= CH201_ROUTE.turretStepMaxY + 4 && s.y < CH201_ROUTE.yardGroundY - 10) {
              setPhase('bait-turret');
              continue;
            }
            setPhase('to-turret-step');
            continue;
          }
          return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
        }

        case 'bait-turret': {
          const turret = enemy(5);
          if (!turret.alive) {
            setPhase('turret-settle');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          // First come to a full stop at the bait spot on the step.
          if (
            Math.abs(s.x - CH201_ROUTE.baitX) > 2 ||
            Math.abs(s.vx) > 8
          ) {
            return makeFrameInput({
              moveX: walkToward(s.x, CH201_ROUTE.baitX, 1),
            });
          }
          const fired =
            turret.fireTimer > CH201_ROUTE.turretFiredFireTimer ||
            projectiles.some((p) => p.kind === 'spore');
          if (fired) {
            setPhase('jump-turret-ledge');
            dashed = false;
            return makeFrameInput({ moveX: -1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput();
        }

        case 'jump-turret-ledge': {
          if (!dashed) {
            if (s.vy > CH201_ROUTE.apexVy) {
              dashed = true;
              return makeFrameInput({ moveX: -1, dashPressed: true, jumpHeld: s.vy < 0 });
            }
            return makeFrameInput({ moveX: -1, jumpHeld: s.vy < 0 });
          }
          if (s.grounded) {
            if (s.y <= CH201_ROUTE.turretLedgeMaxY) {
              setPhase('turret-fight');
              continue;
            }
            if (s.y <= CH201_ROUTE.turretStepMaxY) {
              setPhase('bait-turret');
              continue;
            }
            setPhase('to-turret-step');
            continue;
          }
          return makeFrameInput({ moveX: -1 });
        }

        case 'turret-fight': {
          const turret = enemy(5);
          if (!turret.alive) {
            setPhase('turret-settle');
            continue;
          }
          return meleeCombo(s, turret);
        }

        case 'turret-settle': {
          if (!s.attack.active && s.grounded) {
            setPhase('to-d1-step-jump');
            continue;
          }
          return makeFrameInput();
        }

        // --------------------------------------- tower climb (D1 -> D2 -> D3)
        case 'to-d1-step-jump': {
          if (!s.grounded) return makeFrameInput();
          if (s.y > CH201_ROUTE.turretLedgeMaxY) {
            // Not on the ledge: recover to the step bait flow position.
            setPhase('to-turret-step');
            continue;
          }
          const dx = CH201_ROUTE.ledgeJumpX - s.x;
          if (Math.abs(dx) <= CH201_ROUTE.stepTolerance && Math.abs(s.vx) < 30) {
            setPhase('jump-d1-step');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: walkToward(s.x, CH201_ROUTE.ledgeJumpX, 2) });
        }

        case 'jump-d1-step': {
          if (s.grounded) {
            if (Math.abs(s.y - CH201_ROUTE.stepTopY) < 3) {
              setPhase('to-d1-launch');
              continue;
            }
            setPhase('to-d1-step-jump');
            continue;
          }
          return makeFrameInput({ moveX: 1, jumpHeld: true });
        }

        case 'to-d1-launch': {
          if (!s.grounded) return makeFrameInput();
          if (Math.abs(s.y - CH201_ROUTE.stepTopY) > 4) {
            setPhase('to-turret-step');
            continue;
          }
          const dx = CH201_ROUTE.stepEdgeStopX - s.x;
          if (Math.abs(dx) <= 2 && Math.abs(s.vx) < 12) {
            setPhase('hook-d1');
            continue;
          }
          return makeFrameInput({
            moveX: walkToward(s.x, CH201_ROUTE.stepEdgeStopX, 2),
          });
        }

        case 'hook-d1': {
          if (!s.grounded && !s.rope.attached) {
            setPhase('to-d1-launch');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.d1, 'reel-d1', false);
          if (next === null) {
            setPhase('reel-d1');
            continue;
          }
          return next;
        }

        case 'reel-d1': {
          if (!attachedTo(s, CH201_ANCHORS.d1)) {
            setPhase('hook-d1');
            continue;
          }
          // Pump right while reeling so the release point clears D1's tile for D2's LOS.
          const next = chainStep(CH201_ANCHORS.d1, 'chain-d2', true, 1);
          if (next !== null) return next;
          continue;
        }

        case 'chain-d2': {
          const next = chainStep(CH201_ANCHORS.d2, 'reel-d2', false);
          if (next === null) {
            setPhase('reel-d2');
            continue;
          }
          return next;
        }

        case 'reel-d2': {
          if (!attachedTo(s, CH201_ANCHORS.d2)) {
            setPhase('air-tower');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.d2, 'chain-d3', true, 1);
          if (next !== null) return next;
          continue;
        }

        case 'chain-d3': {
          const next = chainStep(CH201_ANCHORS.d3, 'reel-d3', false);
          if (next === null) {
            setPhase('reel-d3');
            continue;
          }
          return next;
        }

        case 'reel-d3': {
          if (!attachedTo(s, CH201_ANCHORS.d3)) {
            setPhase('air-tower');
            continue;
          }
          if (ropeAtMin(s)) {
            setPhase('air-tower');
            return makeFrameInput();
          }
          return holdInput(s, CH201_ANCHORS.d3, 0);
        }

        case 'air-tower': {
          if (s.grounded) {
            if (Math.abs(s.y - CH201_ROUTE.towerDeckY) < 3) {
              setPhase('to-cp3');
              continue;
            }
            // Unexpected landing: retry from the step launch if still on the tower.
            if (s.y > CH201_ROUTE.towerDeckY + 20) {
              setPhase('to-turret-step');
              continue;
            }
          }
          return makeFrameInput();
        }

        // ----------------------------------------- tower deck / cp3 / drones
        case 'to-cp3': {
          if (s.checkpointIndex >= 3) {
            setPhase('drone2-kill');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return makeFrameInput({
            moveX: walkToward(s.x, CH201_ROUTE.cp3X, CH201_ROUTE.cpTolerance),
          });
        }

        case 'drone2-kill': {
          if (!enemy(6).alive) {
            setPhase('drone3-kill');
            continue;
          }
          return zipStep(6, 'drone2-slash', 1);
        }

        case 'drone2-slash': {
          const next = slashStep(6, 'drone2-kill', 'drone3-kill');
          if (next !== null) return next;
          continue;
        }

        case 'drone3-kill': {
          if (!enemy(7).alive) {
            setPhase('hook-f1');
            continue;
          }
          return zipStep(7, 'drone3-slash', 1);
        }

        case 'drone3-slash': {
          const target = enemy(7);
          const brake = s.grounded ? 0 : -Math.sign(s.vx);
          if (target.alive) {
            if (!s.attack.active) {
              setPhase('drone3-kill');
              continue;
            }
            return makeFrameInput({ moveX: brake });
          }
          // The kill flings the player toward the gap: once the slash ends,
          // chain straight into F1 from the air instead of waiting to land.
          if (!s.attack.active) {
            setPhase('hook-f1');
            continue;
          }
          return makeFrameInput({ moveX: brake });
        }

        // ---------------------------------------------- final lift to goal
        case 'hook-f1': {
          const next = chainStep(CH201_ANCHORS.f1, 'reel-f1', false);
          if (next === null) {
            setPhase('reel-f1');
            continue;
          }
          return next;
        }

        case 'reel-f1': {
          if (!attachedTo(s, CH201_ANCHORS.f1)) {
            setPhase('hook-f1');
            continue;
          }
          const next = chainStep(CH201_ANCHORS.f1, 'chain-f2', true);
          if (next !== null) return next;
          continue;
        }

        case 'chain-f2': {
          const next = chainStep(CH201_ANCHORS.f2, 'reel-f2', false);
          if (next === null) {
            setPhase('reel-f2');
            continue;
          }
          return next;
        }

        case 'reel-f2': {
          if (!attachedTo(s, CH201_ANCHORS.f2)) {
            setPhase('air-goal-platform');
            continue;
          }
          if (ropeAtMin(s)) {
            setPhase('air-goal-platform');
            return makeFrameInput();
          }
          return holdInput(s, CH201_ANCHORS.f2, 0);
        }

        case 'air-goal-platform': {
          if (s.grounded) {
            if (Math.abs(s.y - CH201_ROUTE.goalPlatformY) < 4) {
              setPhase('to-goal');
              continue;
            }
            setPhase('hook-f1');
            continue;
          }
          return makeFrameInput();
        }

        case 'to-goal': {
          if (!s.grounded) return makeFrameInput();
          return makeFrameInput({ moveX: 1 });
        }
      }
    }
    return makeFrameInput();
  }

  return {
    get phase(): Ch201BotPhase {
      return phase;
    },
    next(view: Ch201BotView): FrameInput {
      return decide(view);
    },
  };
}
