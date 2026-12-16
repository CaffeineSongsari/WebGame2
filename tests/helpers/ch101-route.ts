import { TileKind, type TileGrid } from '../../src/gameplay/collision/TileGrid';
import { PLAYER_HALF_H, ROPE_MIN_LENGTH, TILE_SIZE } from '../../src/gameplay/constants';
import {
  CH101_BREAKABLES,
  CH101_HOOK_ANCHORS,
  CH101_INTRO_COLS,
} from '../../src/gameplay/level/ch101Level';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';
import {
  createM2Bot,
  type M2BotPhase,
  type M2BotView,
} from './m2-route';

/**
 * Deterministic closed-loop bot that clears the campaign CH.1-01 stage
 * ("CH.1-01 이끼 깃든 회랑") from spawn to goal using only normal player inputs
 * (no reset/respawn).
 *
 * The stage is a 96-column hook-less intro followed by the legacy M2 combat
 * room shifted right by 96 columns (1536 px). The bot drives the intro itself
 * and then hands control to the unchanged M2 combat bot with the matching
 * world/checkpoint offsets:
 *
 *   run-step      -> run right, jump onto the 2-tile step and drop off it
 *   break-roots   -> walk to the ruined gateway and attack the breakable root
 *                    tiles (cols 24-25, rows 22-23) until the passage is open
 *   cross-gap     -> run into the low tunnel, jump before the collapsed floor
 *                    gap, air-dash at the jump apex and land on the far side
 *   to-hook-edge  -> run over the hook pickup and cp-hook, stop at P0's edge
 *   hook-a1       -> hook anchor A1, reel in and swing right, then release
 *   air-t1        -> fall onto terrace T1
 *   to-t1-edge    -> trigger cp-climb and run to T1's right edge
 *   chain-a2/a3/a4-> reel each hilltop chain anchor to min rope, emit one
 *                    release frame and immediately hook the next anchor
 *   air-t2        -> drop from A4's min rope onto the hilltop T2
 *   to-t2-edge    -> run through cp-hill, off T2's right edge and fall into
 *                    the shifted combat room
 *   combat        -> delegate to the M2 combat bot (crawler1-zip .. to-goal)
 *
 * Every intro transition is triggered by simulation state (grounding, x/y
 * position, velocity, rope length, live breakable tiles). The only counter is
 * a short cooldown between root-breaking attack presses.
 */

export interface Ch101BotView extends M2BotView {
  /** Live tile grid (used to observe the remaining breakable root tiles). */
  grid: TileGrid;
}

export type Ch101IntroPhase =
  | 'run-step'
  | 'break-roots'
  | 'cross-gap'
  | 'to-hook-edge'
  | 'hook-a1'
  | 'air-t1'
  | 'to-t1-edge'
  | 'chain-a2'
  | 'release-a2'
  | 'chain-a3'
  | 'release-a3'
  | 'chain-a4'
  | 'air-t2'
  | 'to-t2-edge';

export type Ch101BotPhase = Ch101IntroPhase | M2BotPhase;

export interface Ch101Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: Ch101BotPhase;
  /** Compute the input for the next fixed step from the current view. */
  next(view: Ch101BotView): FrameInput;
}

/** Trigger thresholds and route coordinates for the CH.1-01 intro (world px / px/s). */
export const CH101_ROUTE = {
  /** Ground x where the jump onto the 2-tile step starts (px). */
  stepJumpX: 224,
  /** Ground y threshold distinguishing the 2-tile step (y=341) from the ground (y=373). */
  stepStandMaxY: 360,
  /** Horizontal reach margin before a breakable root column for an A1 attack press (px). */
  rootAttackReachMargin: 30,
  /** Input frames between root-breaking attack presses. */
  rootAttackCooldownFrames: 20,
  /** Ground x where the jump over the collapsed tunnel gap starts (px). */
  gapJumpX: 564,
  /** Grounded x past the gap proving the crossing succeeded (px). */
  gapLandX: 600,
  /** Jump apex detection: air-dash once vertical speed rises above this (px/s). */
  apexVy: -30,
  /** Ground x at P0's right edge where the bot stops to hook A1 (px). */
  edgeStopX: 930,
  /** A1 release window: minimum x offset from the anchor and rightward speed. */
  a1ReleaseMinOffsetX: 18,
  a1ReleaseMinVx: 30,
  /** Checkpoint cp-climb x on terrace T1 (px). */
  cpClimbX: 70 * TILE_SIZE + TILE_SIZE / 2,
  /** T1 run-up x where the hilltop anchor chain starts (px). */
  t1LaunchX: 1195,
  /** x of the intro/combat-room boundary (col 96 -> 1536 px). */
  combatOffsetX: CH101_INTRO_COLS * TILE_SIZE,
  /** Combat-room ground standing y (row 24 -> 373 px). */
  combatGroundY: 24 * TILE_SIZE - PLAYER_HALF_H,
  /** Hilltop T2 standing y (row 9 -> 133 px). */
  hillStandY: 9 * TILE_SIZE - PLAYER_HALF_H,
} as const;

/** Checkpoint indices (start = 0) of the six CH.1-01 checkpoints. */
export const CH101_CHECKPOINT_OFFSET = 3;

const ROPE_MIN_EPS = 1e-4;

type AnchorPoint = { x: number; y: number; tx: number; ty: number };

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

export function createCh101Bot(): Ch101Bot {
  let phase: Ch101IntroPhase | 'combat' = 'run-step';
  let rootAttackCooldown = 0;
  let gapDashed = false;
  const m2 = createM2Bot({
    xOffset: CH101_ROUTE.combatOffsetX,
    checkpointOffset: CH101_CHECKPOINT_OFFSET,
  });

  const setPhase = (next: Ch101IntroPhase | 'combat'): void => {
    phase = next;
  };

  const attachInput = (
    s: Readonly<PlayerSnapshot>,
    anchor: { x: number; y: number },
  ): FrameInput =>
    makeFrameInput({
      ...aimAt(s, anchor),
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

  /** Remaining breakable root tiles still blocking the gateway. */
  const remainingRoots = (grid: TileGrid): { tx: number; ty: number }[] =>
    CH101_BREAKABLES.filter((tile) => grid.tileAt(tile.tx, tile.ty) === TileKind.Breakable);

  function decide(view: Ch101BotView): FrameInput {
    const s = view.state;
    if (rootAttackCooldown > 0) rootAttackCooldown -= 1;

    if (phase === 'combat') return m2.next(view);

    switch (phase) {
      // ------------------------------------------------ step up and into passage
      case 'run-step': {
        if (s.grounded && (s.y < CH101_ROUTE.stepStandMaxY || s.x >= CH101_ROUTE.stepJumpX + 20)) {
          setPhase('break-roots');
          return makeFrameInput({ moveX: 1 });
        }
        if (s.grounded && s.x >= CH101_ROUTE.stepJumpX) {
          return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
        }
        if (!s.grounded) {
          return makeFrameInput({ moveX: 1, jumpHeld: true });
        }
        return makeFrameInput({ moveX: 1 });
      }

      // ------------------------------------------------ ruined gateway roots
      case 'break-roots': {
        const roots = remainingRoots(view.grid);
        if (roots.length === 0) {
          setPhase('cross-gap');
          return makeFrameInput({ moveX: 1 });
        }
        if (s.grounded && !s.attack.active && rootAttackCooldown <= 0) {
          const leftmostTx = Math.min(...roots.map((tile) => tile.tx));
          const attackX = leftmostTx * TILE_SIZE - CH101_ROUTE.rootAttackReachMargin;
          if (s.x >= attackX) {
            rootAttackCooldown = CH101_ROUTE.rootAttackCooldownFrames;
            return makeFrameInput({ moveX: 1, attackPressed: true });
          }
        }
        return makeFrameInput({ moveX: 1 });
      }

      // ------------------------------------------------ collapsed tunnel gap
      case 'cross-gap': {
        if (s.grounded) {
          if (s.x >= CH101_ROUTE.gapLandX) {
            setPhase('to-hook-edge');
            return makeFrameInput({ moveX: 1 });
          }
          gapDashed = false;
          if (s.x >= CH101_ROUTE.gapJumpX) {
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }
        if (!gapDashed && s.vy > CH101_ROUTE.apexVy) {
          gapDashed = true;
          return makeFrameInput({ moveX: 1, jumpHeld: true, dashPressed: true });
        }
        return makeFrameInput({ moveX: 1, jumpHeld: true });
      }

      // ------------------------------------------------ hook pickup chamber
      case 'to-hook-edge': {
        if (s.grounded && s.x >= CH101_ROUTE.edgeStopX) {
          setPhase('hook-a1');
          return makeFrameInput();
        }
        return makeFrameInput({ moveX: 1 });
      }

      // ------------------------------------------------ anchor A1 over chasm A
      case 'hook-a1': {
        const a1 = CH101_HOOK_ANCHORS.a1;
        if (!s.hasHook) {
          // Safety net: should never happen because the pickup sits on the way.
          return makeFrameInput({ moveX: s.x < CH101_ROUTE.edgeStopX ? 1 : -1 });
        }
        if (s.rope.attached) {
          if (!attachedTo(s, a1)) return makeFrameInput();
          if (
            ropeAtMin(s) &&
            s.x > a1.x + CH101_ROUTE.a1ReleaseMinOffsetX &&
            s.vx > CH101_ROUTE.a1ReleaseMinVx
          ) {
            setPhase('air-t1');
            return makeFrameInput({ moveX: 1 });
          }
          return holdInput(s, a1, 1);
        }
        return attachInput(s, a1);
      }

      case 'air-t1': {
        if (s.grounded) {
          if (s.y < CH101_ROUTE.stepStandMaxY) {
            setPhase('to-t1-edge');
            return makeFrameInput({ moveX: 1 });
          }
          // Fell back to P0's ground; walk back to the edge and retry A1.
          setPhase(s.x > CH101_ROUTE.edgeStopX ? 'hook-a1' : 'to-hook-edge');
          return makeFrameInput({ moveX: 0 });
        }
        return makeFrameInput({ moveX: 1 });
      }

      // ------------------------------------------------ terrace T1 / cp-climb
      case 'to-t1-edge': {
        if (!s.grounded) return makeFrameInput({ moveX: 1 });
        if (s.y < CH101_ROUTE.stepStandMaxY) {
          if (s.checkpointIndex < 2) {
            const dx = CH101_ROUTE.cpClimbX - s.x;
            return makeFrameInput({ moveX: Math.abs(dx) <= 4 ? 0 : Math.sign(dx) });
          }
          if (s.x >= CH101_ROUTE.t1LaunchX) {
            setPhase('chain-a2');
            return attachInput(s, CH101_HOOK_ANCHORS.a2);
          }
          return makeFrameInput({ moveX: 1 });
        }
        return makeFrameInput({ moveX: 1 });
      }

      // ------------------------------------------------ hilltop anchor chain
      case 'chain-a2': {
        const a2 = CH101_HOOK_ANCHORS.a2;
        if (attachedTo(s, a2)) {
          if (ropeAtMin(s)) {
            setPhase('release-a2');
            return makeFrameInput();
          }
          return holdInput(s, a2);
        }
        if (s.rope.attached) return makeFrameInput();
        return attachInput(s, a2);
      }

      case 'release-a2': {
        setPhase('chain-a3');
        return attachInput(s, CH101_HOOK_ANCHORS.a3);
      }

      case 'chain-a3': {
        const a3 = CH101_HOOK_ANCHORS.a3;
        if (attachedTo(s, a3)) {
          if (ropeAtMin(s)) {
            setPhase('release-a3');
            return makeFrameInput();
          }
          return holdInput(s, a3);
        }
        if (s.rope.attached) return makeFrameInput();
        return attachInput(s, a3);
      }

      case 'release-a3': {
        setPhase('chain-a4');
        return attachInput(s, CH101_HOOK_ANCHORS.a4);
      }

      case 'chain-a4': {
        const a4 = CH101_HOOK_ANCHORS.a4;
        if (attachedTo(s, a4)) {
          if (ropeAtMin(s)) {
            setPhase('air-t2');
            return makeFrameInput();
          }
          return holdInput(s, a4);
        }
        if (s.rope.attached) return makeFrameInput();
        return attachInput(s, a4);
      }

      // ------------------------------------------------ hilltop T2 / drop down
      case 'air-t2': {
        if (s.grounded) {
          if (s.y < 250) {
            setPhase('to-t2-edge');
            return makeFrameInput({ moveX: 1 });
          }
          // Unexpected low landing: keep delegating to combat only if in bounds.
          if (s.x >= CH101_ROUTE.combatOffsetX) {
            setPhase('combat');
            return m2.next(view);
          }
        }
        return makeFrameInput();
      }

      case 'to-t2-edge': {
        if (
          s.grounded &&
          s.y > 300 &&
          s.x > CH101_ROUTE.combatOffsetX
        ) {
          setPhase('combat');
          return m2.next(view);
        }
        return makeFrameInput({ moveX: 1 });
      }
    }
  }

  return {
    get phase(): Ch101BotPhase {
      return phase === 'combat' ? m2.phase : phase;
    },
    next(view: Ch101BotView): FrameInput {
      return decide(view);
    },
  };
}
