import type { EnemyEntity } from '../../src/gameplay/combat/enemies';
import type { ProjectileSnapshot } from '../../src/gameplay/combat/state';
import type { TileGrid } from '../../src/gameplay/collision/TileGrid';
import { ROPE_MIN_LENGTH, TILE_SIZE } from '../../src/gameplay/constants';
import { CH303_ANCHORS } from '../../src/gameplay/level/ch303Level';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears CH.3-03 ("CH.3-03 관리자 구역")
 * from spawn to goal using only normal player inputs (no reset/respawn) on the
 * real level. The stage has no enemies, boss or projectiles, so the route is a
 * gentle traversal of walking, two-tile terraces and one atrium hook swing.
 *
 * Linear phase machine driven entirely by live simulation state:
 *
 *   run-entry      walk right from the start landing straight past the
 *                  manager-only door trigger (x=200), cp-door (x=248) and
 *                  truth log 1 (x=344), drop three tiles into the sunken
 *                  indoor garden and stop on the left bank edge (x~590).
 *   atrium-hook    aim at the atrium anchor (46,20) and attach.
 *   atrium-reel    reel the rope in to ROPE_MIN_LENGTH while holding on.
 *   atrium-settle  damp the min-rope pendulum and release at the bottom
 *                  center of the swing, directly under the anchor.
 *   atrium-drop    fall straight down onto the atrium right bank.
 *   bank-walk      walk right past truth log 2 (x=792) toward planter step A.
 *   step-a-climb   jump up the two-tile planter step A (top row 25).
 *   step-b-climb   jump up the two-tile planter step B (top row 23).
 *   gallery-climb  jump up the two-tile step onto the gallery floor (row 21).
 *   gallery-run    run right through cp-gallery (x=1064) and truth log 3
 *                  (x=1160), hop the low two-tile bench (cols 77-78) and keep
 *                  running to cp-exit (x=1320).
 *   to-goal        jump the one-tile observation-dais step (col 86) and walk
 *                  right into the goal tile (91,19).
 */

export interface Ch303BotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
  grid: TileGrid;
}

export type Ch303BotPhase =
  | 'run-entry'
  | 'atrium-hook'
  | 'atrium-reel'
  | 'atrium-settle'
  | 'atrium-drop'
  | 'bank-walk'
  | 'step-a-climb'
  | 'step-b-climb'
  | 'gallery-climb'
  | 'gallery-run'
  | 'to-goal';

export interface Ch303Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: Ch303BotPhase;
  /** Compute the input for the next fixed step from the current live view. */
  next(view: Ch303BotView): FrameInput;
}

/** Standing player-center y on each floor of the route (row * 16 - 11). */
export const CH303_ROUTE = {
  entryStandY: 24 * TILE_SIZE - 11, // 373
  gardenStandY: 27 * TILE_SIZE - 11, // 421
  stepAStandY: 25 * TILE_SIZE - 11, // 389
  stepBStandY: 23 * TILE_SIZE - 11, // 357
  galleryStandY: 21 * TILE_SIZE - 11, // 325
  benchStandY: 20 * TILE_SIZE - 11, // 309
  daisStandY: 20 * TILE_SIZE - 11, // 309

  /** Left-bank x where the bot stops and hooks the atrium anchor. */
  atriumStopX: 586,
  /** Step-A wall (col 51 face x=816) jump trigger on the garden bank. */
  stepAJumpX: 796,
  /** Step-B wall (col 55 face x=880) jump trigger on step A. */
  stepBJumpX: 860,
  /** Gallery wall (col 58 face x=928) jump trigger on step B. */
  galleryJumpX: 908,
  /** Bench (cols 77-78, x 1232-1264) hop trigger on the gallery floor. */
  benchJumpX: 1212,
  benchEndX: 1269,
  /** Observation dais (col 86 face x=1376) jump trigger on the gallery floor. */
  daisJumpX: 1355,
  /** Phase handoff from the bench stretch to the dais stretch. */
  exitHandoffX: 1340,
} as const;

const ROPE_MIN_EPS = 1e-4;
/** Minimum |x - anchor.x| and speed treated as a settled min-rope pendulum. */
const SETTLE_POS_TOL = 6;
const SETTLE_SPEED_TOL = 12;

function attachedToAtrium(s: Readonly<PlayerSnapshot>): boolean {
  const anchor = CH303_ANCHORS.atrium;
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

function aimAtAnchor(s: Readonly<PlayerSnapshot>): { aimX: number; aimY: number } {
  const anchor = CH303_ANCHORS.atrium;
  return { aimX: anchor.x - s.x, aimY: anchor.y - s.y };
}

function groundedOn(s: Readonly<PlayerSnapshot>, standY: number): boolean {
  return s.grounded && Math.abs(s.y - standY) <= 1;
}

export function createCh303Bot(): Ch303Bot {
  let phase: Ch303BotPhase = 'run-entry';

  const setPhase = (next: Ch303BotPhase): void => {
    phase = next;
  };

  function decide(s: Readonly<PlayerSnapshot>): FrameInput {
    for (let guard = 0; guard < 12; guard += 1) {
      switch (phase) {
        case 'run-entry': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (
            groundedOn(s, CH303_ROUTE.gardenStandY) &&
            s.x >= CH303_ROUTE.atriumStopX
          ) {
            setPhase('atrium-hook');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'atrium-hook': {
          if (attachedToAtrium(s)) {
            setPhase('atrium-reel');
            continue;
          }
          if (s.rope.attached) {
            // Attached to something else (e.g., a nearby surface): release.
            return makeFrameInput({ moveX: 0 });
          }
          return makeFrameInput({
            ...aimAtAnchor(s),
            grapplePressed: true,
            grappleHeld: true,
            reel: -1,
            moveX: 0,
          });
        }

        case 'atrium-reel': {
          if (!attachedToAtrium(s)) {
            if (!s.rope.attached && s.grounded && s.x > 37 * TILE_SIZE) {
              setPhase('bank-walk');
              continue;
            }
            setPhase('atrium-hook');
            continue;
          }
          if (ropeAtMin(s)) {
            setPhase('atrium-settle');
            continue;
          }
          return makeFrameInput({
            ...aimAtAnchor(s),
            grappleHeld: true,
            reel: -1,
            moveX: 0,
          });
        }

        case 'atrium-settle': {
          if (!attachedToAtrium(s)) {
            setPhase('atrium-drop');
            continue;
          }
          const anchor = CH303_ANCHORS.atrium;
          const settled =
            ropeAtMin(s) &&
            Math.abs(s.x - anchor.x) <= SETTLE_POS_TOL &&
            Math.abs(s.vx) <= SETTLE_SPEED_TOL &&
            Math.abs(s.vy) <= SETTLE_SPEED_TOL;
          if (settled) {
            setPhase('atrium-drop');
            return makeFrameInput({ moveX: 0 });
          }
          // Pump against the horizontal velocity to damp the min-rope swing.
          const brake = Math.abs(s.vx) <= 6 ? 0 : -Math.sign(s.vx);
          return makeFrameInput({
            ...aimAtAnchor(s),
            moveX: brake,
            grappleHeld: true,
            reel: -1,
          });
        }

        case 'atrium-drop': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          if (groundedOn(s, CH303_ROUTE.gardenStandY) && s.x > 44 * TILE_SIZE) {
            setPhase('bank-walk');
            continue;
          }
          setPhase('atrium-hook');
          continue;
        }

        case 'bank-walk': {
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.x >= CH303_ROUTE.stepAJumpX) {
            setPhase('step-a-climb');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'step-a-climb': {
          if (groundedOn(s, CH303_ROUTE.stepAStandY)) {
            setPhase('step-b-climb');
            continue;
          }
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: true });
          }
          // Still on the garden bank (or slid back down): run/jump at the wall.
          if (s.x >= CH303_ROUTE.stepAJumpX) {
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'step-b-climb': {
          if (groundedOn(s, CH303_ROUTE.stepBStandY)) {
            setPhase('gallery-climb');
            continue;
          }
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: true });
          }
          if (s.x >= CH303_ROUTE.stepBJumpX) {
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'gallery-climb': {
          if (groundedOn(s, CH303_ROUTE.galleryStandY)) {
            setPhase('gallery-run');
            continue;
          }
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: true });
          }
          if (s.x >= CH303_ROUTE.galleryJumpX) {
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'gallery-run': {
          if (groundedOn(s, CH303_ROUTE.galleryStandY)) {
            if (s.x >= CH303_ROUTE.exitHandoffX) {
              setPhase('to-goal');
              continue;
            }
            if (
              s.x >= CH303_ROUTE.benchJumpX &&
              s.x < CH303_ROUTE.benchEndX
            ) {
              return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
            }
          }
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'to-goal': {
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: true });
          }
          if (groundedOn(s, CH303_ROUTE.galleryStandY)) {
            if (s.x >= CH303_ROUTE.daisJumpX) {
              return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
            }
            return makeFrameInput({ moveX: 1 });
          }
          // On the observation dais (or the bench top): walk right into the goal.
          return makeFrameInput({ moveX: 1 });
        }
      }
    }
    return makeFrameInput();
  }

  return {
    get phase() {
      return phase;
    },
    next(view: Ch303BotView): FrameInput {
      return decide(view.state);
    },
  };
}
