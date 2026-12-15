import type { EnemyEntity } from '../../src/gameplay/combat/enemies';
import type { ProjectileSnapshot } from '../../src/gameplay/combat/state';
import { ROPE_MIN_LENGTH } from '../../src/gameplay/constants';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears the ch1-02 swing stage
 * ("CH.1-02 잠식된 수로") from spawn to goal using only normal player inputs
 * (no reset/respawn) on the real level, enemies and hazards included.
 *
 * It reads the live simulation view (player, enemies, projectiles) every fixed
 * step and follows a linear phase machine:
 *
 *   start terrace  -> run right, jump at the edge and hook the broken slab's
 *                     underside (free SURFACE hook, no anchor in range) over
 *                     gap A, reel to min rope, swing right and release onto
 *                     terrace B, landing through cp1
 *   terrace B      -> run right past the ground crawler, jump onto the 2-tile
 *                     turret ledge, run through the ledge edge and hook gap B
 *                     anchor A1 (taking the crawler lunge / turret spore hits
 *                     when they connect; the route just out-runs them)
 *   gap B          -> reel A1, release + chain A2, A3, A4 (reel to min each
 *                     time), then swing right on A4 and release onto terrace C
 *   terrace C      -> run through cp2 (restores HP), run to the right edge and
 *                     hook tower anchor D1
 *   tower D climb  -> reel D1, chain D2, D3, then release straight down from
 *                     D3 and drop onto tower D's top (cols 71..79)
 *   tower D top    -> run through cp3, run right and hook final anchor F1,
 *                     chain F2, reel without pumping so the player hangs left
 *                     of the goal column, release and drop onto the high goal
 *                     platform (col 83), then walk right into the goal tile
 *
 * Every transition is triggered by simulation state (position, velocity, rope
 * length, checkpoint index, grounding), so the run is deterministic and
 * reproducible from the recorded per-frame inputs. The bot takes no attacks:
 * the two hits it suffers on terrace B (crawler melee + turret spore) are
 * survivable and healed when cp2 activates.
 */

export interface SwingBotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
}

export interface SwingAnchorPoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
}

/** Anchor tile centers (px) and tile coordinates used by this route. */
export const SWING_ROUTE_ANCHORS = {
  /** Gap B arc: entry, two mid anchors, exit. */
  gapB1: { x: 632, y: 248, tx: 39, ty: 15 },
  gapB2: { x: 680, y: 200, tx: 42, ty: 12 },
  gapB3: { x: 728, y: 168, tx: 45, ty: 10 },
  gapB4: { x: 776, y: 216, tx: 48, ty: 13 },
  /** Tower D vertical climb: bottom, middle, top. */
  tower1: { x: 1080, y: 280, tx: 67, ty: 17 },
  tower2: { x: 1112, y: 200, tx: 69, ty: 12 },
  tower3: { x: 1144, y: 120, tx: 71, ty: 7 },
  /** Final swing-up: tower lift, goal-platform drop. */
  final1: { x: 1256, y: 104, tx: 78, ty: 6 },
  final2: { x: 1336, y: 40, tx: 83, ty: 2 },
} as const satisfies Record<string, SwingAnchorPoint>;

export type SwingAnchorName = keyof typeof SWING_ROUTE_ANCHORS;

/** Trigger thresholds and route coordinates (world pixels / px per second). */
export const SWING_ROUTE = {
  /** Start-terrace run-up x where the jump toward the broken slab begins (px). */
  slabJumpX: 158,
  /** Aim point inside the broken slab over gap A; rays hit its underside (tile row 17). */
  slabAim: { x: 328, y: 280 },
  /** Highest airborne body-center y at which the surface hook is pressed (px). */
  slabHookMaxY: 372,
  /** Slab swing release: rightmost-side x and rightward speed on the min-rope orbit. */
  slabReleaseMinX: 310,
  slabReleaseMinVx: 125,
  /** Checkpoint walking targets (player-center x, px). */
  cp1X: 376,
  cp2X: 968,
  cp3X: 1176,
  /** Standing player-center y on terrace B/C (row 24) and tower D top (row 12). */
  terraceGroundY: 373,
  towerTopY: 181,
  /** Terrace B ground run-up x where the jump onto the turret ledge starts (px). */
  ledgeJumpX: 536,
  /** Ledge-top x from which gap B anchor A1 is hooked (px). */
  ledgeEdgeX: 596,
  /** Gap B exit swing release from A4: min x, min vx, min vy (px, px/s). */
  a4ReleaseMinX: 796,
  a4ReleaseMinVx: 60,
  a4ReleaseMinVy: 35,
  /** Terrace C right-edge x where tower anchor D1 is hooked (px). */
  terraceCEdgeX: 1042,
  /** D3 drop: min x (clear of tower D's left wall) and max |vx| (px, px/s). */
  d3DropMinX: 1138,
  d3DropMaxVx: 80,
  /** Tower D run-up x before hooking final anchor F1 (px). */
  finalLaunchX: 1192,
  /**
   * F2 drop window: release only while hanging at min rope between these x
   * values (left of the goal tile's overlap column) and not rising (px, px/s).
   * This makes the player land on col 83 and walk right into the goal grounded.
   */
  f2DropMinX: 1320,
  f2DropMaxX: 1338,
} as const;

export type SwingBotPhase =
  | 'run-slab'
  | 'jump-slab'
  | 'reel-slab'
  | 'swing-slab'
  | 'air-terrace-b'
  | 'to-cp1'
  | 'to-ledge'
  | 'jump-ledge'
  | 'to-ledge-edge'
  | 'hook-gap-b'
  | 'reel'
  | 'chain-release'
  | 'chain-attach'
  | 'swing-gap-b'
  | 'air-terrace-c'
  | 'to-cp2'
  | 'to-terrace-c-edge'
  | 'hook-tower'
  | 'drop-tower'
  | 'air-tower-top'
  | 'to-cp3'
  | 'to-final-anchor'
  | 'hook-final'
  | 'drop-goal'
  | 'air-goal-platform'
  | 'to-goal';

export interface SwingBot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: SwingBotPhase;
  /** Compute the input for the next fixed step from the current view. */
  next(view: SwingBotView): FrameInput;
}

const ROPE_MIN_EPS = 1e-4;
/** x threshold for stepping off the turret ledge / finishing the slab swing (px). */
const LEDGE_TOP_MAX_Y = 360;
const TERRACE_B_LANDING_MIN_X = 340;
const TERRACE_C_MIN_X = 800;
const TOWER_LAUNCH_RETRY_X = 1030;
/** Aim point for the broken slab: inside slab row 17, so the ray hits its underside. */
const SLAB_AIM = SWING_ROUTE.slabAim;

function walkToward(currentX: number, targetX: number, tolerance: number): number {
  const dx = targetX - currentX;
  return Math.abs(dx) <= tolerance ? 0 : Math.sign(dx);
}

export function createSwingBot(): SwingBot {
  let phase: SwingBotPhase = 'run-slab';
  let current: SwingAnchorName | null = null;
  let queue: SwingAnchorName[] = [];
  let afterChain: 'air-terrace-c' | 'drop-tower' | 'drop-goal' = 'air-terrace-c';
  let framesInPhase = 0;

  const setPhase = (next: SwingBotPhase): void => {
    if (next === phase) return;
    phase = next;
    framesInPhase = 0;
  };

  const ropeAtMin = (s: Readonly<PlayerSnapshot>): boolean =>
    s.rope.attached && s.rope.length <= ROPE_MIN_LENGTH + ROPE_MIN_EPS;

  const aimAt = (s: Readonly<PlayerSnapshot>, point: { x: number; y: number }) => ({
    aimX: point.x - s.x,
    aimY: point.y - s.y,
  });

  /** Aim at an anchor, press grapple (attach or retry) and start reeling. */
  const hookInput = (s: Readonly<PlayerSnapshot>, name: SwingAnchorName): FrameInput =>
    makeFrameInput({
      ...aimAt(s, SWING_ROUTE_ANCHORS[name]),
      reel: -1,
      grapplePressed: true,
      grappleHeld: true,
    });

  /** Keep the hook held while reeling / swinging with the given steering. */
  const holdInput = (
    s: Readonly<PlayerSnapshot>,
    name: SwingAnchorName,
    moveX: number,
  ): FrameInput =>
    makeFrameInput({
      ...aimAt(s, SWING_ROUTE_ANCHORS[name]),
      moveX,
      reel: -1,
      grappleHeld: true,
    });

  function decide(s: Readonly<PlayerSnapshot>): FrameInput {
    framesInPhase += 1;

    // Safety net if an unexpected respawn ever puts the player back at the start.
    if (
      s.checkpointIndex === 0 &&
      s.grounded &&
      Math.abs(s.y - (26 * 16 - 11)) < 1 &&
      s.x < 200 &&
      phase !== 'run-slab' &&
      phase !== 'jump-slab'
    ) {
      setPhase('run-slab');
    }

    for (let guard = 0; guard < 8; guard += 1) {
      switch (phase) {
        // ------------------------------------------------------------ gap A
        case 'run-slab': {
          if (s.grounded && s.x >= SWING_ROUTE.slabJumpX) {
            setPhase('jump-slab');
            return makeFrameInput({
              moveX: 1,
              jumpPressed: true,
              jumpHeld: true,
              ...aimAt(s, SLAB_AIM),
            });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'jump-slab': {
          if (s.rope.attached) {
            setPhase('reel-slab');
            continue;
          }
          if (s.grounded && framesInPhase > 5) {
            setPhase('run-slab');
            continue;
          }
          const press = !s.grounded && !s.rope.attached && s.y <= SWING_ROUTE.slabHookMaxY;
          return makeFrameInput({
            moveX: 1,
            jumpHeld: true,
            grapplePressed: press,
            grappleHeld: press,
            ...aimAt(s, SLAB_AIM),
          });
        }

        case 'reel-slab': {
          if (!s.rope.attached) {
            setPhase('air-terrace-b');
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
            ...aimAt(s, SLAB_AIM),
          });
        }

        case 'swing-slab': {
          if (!s.rope.attached) {
            setPhase('air-terrace-b');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.vx >= SWING_ROUTE.slabReleaseMinVx &&
            s.x >= SWING_ROUTE.slabReleaseMinX
          ) {
            setPhase('air-terrace-b');
            return makeFrameInput({ moveX: 1 });
          }
          return makeFrameInput({
            moveX: 1,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, SLAB_AIM),
          });
        }

        // ---------------------------------------------------- terrace B / cp1
        case 'air-terrace-b': {
          if (s.grounded) {
            if (s.y < LEDGE_TOP_MAX_Y) {
              setPhase('to-ledge-edge');
              continue;
            }
            if (s.x > TERRACE_B_LANDING_MIN_X) {
              setPhase('to-cp1');
              continue;
            }
            setPhase('run-slab');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'to-cp1': {
          if (s.checkpointIndex >= 1) {
            setPhase('to-ledge');
            continue;
          }
          return makeFrameInput({ moveX: walkToward(s.x, SWING_ROUTE.cp1X, 4) });
        }

        case 'to-ledge': {
          if (s.grounded && s.y < LEDGE_TOP_MAX_Y) {
            setPhase('to-ledge-edge');
            continue;
          }
          if (s.grounded && s.x >= SWING_ROUTE.ledgeJumpX) {
            setPhase('jump-ledge');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'jump-ledge': {
          if (s.grounded) {
            if (s.y < LEDGE_TOP_MAX_Y && s.x > 560) {
              setPhase('to-ledge-edge');
              continue;
            }
            setPhase('to-ledge');
            continue;
          }
          return makeFrameInput({ moveX: 1, jumpHeld: true });
        }

        case 'to-ledge-edge': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y > LEDGE_TOP_MAX_Y) {
            setPhase('to-ledge');
            continue;
          }
          if (s.x >= SWING_ROUTE.ledgeEdgeX) {
            setPhase('hook-gap-b');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------------------ gap B
        case 'hook-gap-b': {
          if (s.rope.attached) {
            current = 'gapB1';
            queue = ['gapB2', 'gapB3', 'gapB4'];
            afterChain = 'air-terrace-c';
            setPhase('reel');
            continue;
          }
          if (s.grounded && s.y > LEDGE_TOP_MAX_Y) {
            setPhase('to-ledge');
            continue;
          }
          return hookInput(s, 'gapB1');
        }

        case 'reel': {
          if (current === null || !s.rope.attached) return makeFrameInput({});
          if (ropeAtMin(s)) {
            if (queue.length > 0) {
              setPhase('chain-release');
              continue;
            }
            if (afterChain === 'air-terrace-c') {
              setPhase('swing-gap-b');
              continue;
            }
            setPhase(afterChain);
            continue;
          }
          // tower3 and final2 hang directly above their drop columns: reel without pumping.
          const moveX = current === 'tower3' || current === 'final2' ? 0 : 1;
          return holdInput(s, current, moveX);
        }

        case 'chain-release': {
          setPhase('chain-attach');
          return makeFrameInput({ moveX: 0 });
        }

        case 'chain-attach': {
          const next = queue[0];
          if (next === undefined) return makeFrameInput({});
          const target = SWING_ROUTE_ANCHORS[next];
          if (
            s.rope.attached &&
            s.rope.anchorTileX === target.tx &&
            s.rope.anchorTileY === target.ty
          ) {
            current = next;
            queue.shift();
            setPhase('reel');
            continue;
          }
          return hookInput(s, next);
        }

        case 'swing-gap-b': {
          if (!s.rope.attached) {
            setPhase('air-terrace-c');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= SWING_ROUTE.a4ReleaseMinX &&
            s.vx >= SWING_ROUTE.a4ReleaseMinVx &&
            s.vy >= SWING_ROUTE.a4ReleaseMinVy
          ) {
            setPhase('air-terrace-c');
            return makeFrameInput({ moveX: 1 });
          }
          return holdInput(s, 'gapB4', 1);
        }

        // ---------------------------------------------------- terrace C / cp2
        case 'air-terrace-c': {
          if (s.grounded) {
            setPhase('to-cp2');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'to-cp2': {
          if (s.checkpointIndex >= 2) {
            setPhase('to-terrace-c-edge');
            continue;
          }
          if (
            s.grounded &&
            Math.abs(s.y - SWING_ROUTE.terraceGroundY) < 1 &&
            s.x > TERRACE_C_MIN_X
          ) {
            return makeFrameInput({ moveX: walkToward(s.x, SWING_ROUTE.cp2X, 4) });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'to-terrace-c-edge': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < LEDGE_TOP_MAX_Y) {
            setPhase('to-cp2');
            continue;
          }
          if (s.x >= SWING_ROUTE.terraceCEdgeX) {
            setPhase('hook-tower');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        // --------------------------------------------------- tower D climb
        case 'hook-tower': {
          if (s.rope.attached) {
            current = 'tower1';
            queue = ['tower2', 'tower3'];
            afterChain = 'drop-tower';
            setPhase('reel');
            continue;
          }
          if (s.grounded && s.y > LEDGE_TOP_MAX_Y && s.x < TOWER_LAUNCH_RETRY_X) {
            setPhase('to-terrace-c-edge');
            continue;
          }
          return hookInput(s, 'tower1');
        }

        case 'drop-tower': {
          if (!s.rope.attached) {
            setPhase('air-tower-top');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= SWING_ROUTE.d3DropMinX &&
            Math.abs(s.vx) <= SWING_ROUTE.d3DropMaxVx
          ) {
            setPhase('air-tower-top');
            return makeFrameInput({ moveX: 0 });
          }
          return holdInput(s, 'tower3', 0);
        }

        case 'air-tower-top': {
          if (s.grounded) {
            setPhase('to-cp3');
            continue;
          }
          return makeFrameInput({ moveX: 0 });
        }

        // ---------------------------------------------- tower top / cp3
        case 'to-cp3': {
          if (s.checkpointIndex >= 3) {
            setPhase('to-final-anchor');
            continue;
          }
          if (Math.abs(s.y - SWING_ROUTE.towerTopY) < 1) {
            return makeFrameInput({ moveX: walkToward(s.x, SWING_ROUTE.cp3X, 4) });
          }
          if (
            Math.abs(s.y - SWING_ROUTE.terraceGroundY) < 1 &&
            s.x > TERRACE_C_MIN_X
          ) {
            setPhase('to-terrace-c-edge');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'to-final-anchor': {
          if (
            s.grounded &&
            Math.abs(s.y - SWING_ROUTE.towerTopY) < 1 &&
            s.x < SWING_ROUTE.finalLaunchX
          ) {
            return makeFrameInput({ moveX: 1 });
          }
          setPhase('hook-final');
          continue;
        }

        // ------------------------------------------------------ final ascent
        case 'hook-final': {
          if (s.rope.attached) {
            current = 'final1';
            queue = ['final2'];
            afterChain = 'drop-goal';
            setPhase('reel');
            continue;
          }
          return hookInput(s, 'final1');
        }

        case 'drop-goal': {
          if (!s.rope.attached) {
            setPhase('air-goal-platform');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= SWING_ROUTE.f2DropMinX &&
            s.x <= SWING_ROUTE.f2DropMaxX &&
            s.vy >= 0
          ) {
            setPhase('air-goal-platform');
            return makeFrameInput({ moveX: 0 });
          }
          return holdInput(s, 'final2', 0);
        }

        case 'air-goal-platform': {
          if (s.grounded) {
            setPhase('to-goal');
            continue;
          }
          return makeFrameInput({ moveX: 0 });
        }

        case 'to-goal': {
          return makeFrameInput({ moveX: 1 });
        }
      }
    }
    return makeFrameInput({});
  }

  return {
    get phase() {
      return phase;
    },
    next(view: SwingBotView): FrameInput {
      return decide(view.state);
    },
  };
}
