import { ROPE_MIN_LENGTH } from '../../src/gameplay/constants';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears the M1 test course from spawn to
 * goal using only normal player inputs (no reset/respawn).
 *
 * It reads the live PlayerSnapshot every fixed step and follows a linear phase
 * machine:
 *
 *   start ground   -> run right, anchor (12,14), reel to min, hold, release,
 *                     air-dash across gap 1, land on the mid platform (cp1)
 *   mid platform   -> run right, anchor (31,14), reel to min, release, chain
 *                     straight to anchor (42,13), reel to min, keep pumping the
 *                     tight orbit until the bottom-right swing has enough speed
 *                     to fling onto the third platform (cp2)
 *   third platform -> run right, anchor (51,12), reel to min, release, chain
 *                     to anchor (59,7), reel to min, hold briefly, release and
 *                     drop onto the tower top, then run right into the goal tile
 *
 * All phase transitions are triggered by player state (position, grounded,
 * rope length, velocity, checkpoint), so the route is stable against small
 * timing changes; the only frame-count-based knobs are the short "hold at
 * minimum rope" windows used to pick the release point on the orbit.
 */

export interface AnchorPoint {
  x: number;
  y: number;
}

/** Anchor tile centers (px) used by this route. */
export const M1_ROUTE_ANCHORS = {
  /** (12,14) above the ceiling slab of gap 1. */
  gap1Ceiling: { x: 200, y: 232 },
  /** (31,14) under the first slab of gap 2. */
  gap2Entry: { x: 504, y: 232 },
  /** (42,13) under the second slab of gap 2; also the launch point to the third platform. */
  gap2Exit: { x: 680, y: 216 },
  /** (51,12) floating above the right edge of the third platform. */
  towerLift: { x: 824, y: 200 },
  /** (59,7) above the tower top; the last anchor before the goal. */
  towerCrown: { x: 952, y: 120 },
} as const satisfies Record<string, AnchorPoint>;

/** Tuning of the route in world pixels (x thresholds) and 60 Hz frames. */
export const M1_ROUTE = {
  /** Start ground run-up distance before hooking the gap 1 anchor. */
  gap1TakeoffX: 164,
  /** Frames to hold the hook at minimum rope before the gap 1 release. */
  gap1HoldFrames: 8,
  /** Air frames after the gap 1 release before using the single air dash. */
  gap1AirDashFrame: 8,
  /** Mid-platform run-up distance before hooking the gap 2 entry anchor. */
  gap2TakeoffX: 436,
  /**
   * Release condition while orbiting the gap 2 exit anchor at minimum rope:
   * the player is on the lower-right quarter of the circle, swinging right and
   * down (the classic pendulum launch). Values are px/s.
   */
  gap2SwingMinVx: 300,
  gap2SwingMinVy: 100,
  /** Checkpoint 2 marker x on the third platform. */
  cp2X: 776,
  /** Third-platform run-up distance before hooking the tower lift anchor. */
  towerTakeoffX: 820,
  /** Frames to hold the hook at minimum rope before dropping onto the tower top. */
  towerCrownHoldFrames: 20,
} as const;

export type M1BotPhase =
  | 'run-to-gap1'
  | 'reel-gap1'
  | 'hold-gap1'
  | 'air-gap1'
  | 'run-to-gap2'
  | 'reel-gap2-entry'
  | 'attach-gap2-exit'
  | 'reel-gap2-exit'
  | 'air-gap2'
  | 'run-to-tower-lift'
  | 'reel-tower-lift'
  | 'attach-tower-crown'
  | 'reel-tower-crown'
  | 'hold-tower-crown'
  | 'air-tower-crown'
  | 'run-to-goal';

export interface M1Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: M1BotPhase;
  /** Compute the input for the next fixed step from the current player state. */
  next(player: Readonly<PlayerSnapshot>): FrameInput;
}

const ROPE_MIN_EPS = 1e-4;

function aimAt(player: Readonly<PlayerSnapshot>, anchor: AnchorPoint): { aimX: number; aimY: number } {
  return { aimX: anchor.x - player.x, aimY: anchor.y - player.y };
}

export function createM1Bot(): M1Bot {
  let phase: M1BotPhase = 'run-to-gap1';
  let holdFrames = 0;
  let airFrames = 0;

  const ropeAtMin = (s: Readonly<PlayerSnapshot>): boolean =>
    s.rope.attached && s.rope.length <= ROPE_MIN_LENGTH + ROPE_MIN_EPS;

  const holdInput = (moveX: number): FrameInput =>
    makeFrameInput({ moveX, reel: -1, grappleHeld: true });

  const releaseInput = (moveX = 0): FrameInput => makeFrameInput({ moveX });

  const attachInput = (
    s: Readonly<PlayerSnapshot>,
    anchor: AnchorPoint,
    moveX: number,
    retry = false,
  ): FrameInput =>
    makeFrameInput({
      ...aimAt(s, anchor),
      moveX,
      reel: -1,
      grapplePressed: retry || !s.rope.attached,
      grappleHeld: true,
    });

  return {
    get phase() {
      return phase;
    },

    next(s: Readonly<PlayerSnapshot>): FrameInput {
      // --- transitions that depend only on the snapshot --------------------
      if (phase === 'run-to-gap1') {
        if (s.grounded && s.x >= M1_ROUTE.gap1TakeoffX) phase = 'reel-gap1';
      } else if (phase === 'air-gap1') {
        if (s.grounded) phase = 'run-to-gap2';
      } else if (phase === 'run-to-gap2') {
        if (s.grounded && s.x >= M1_ROUTE.gap2TakeoffX) phase = 'reel-gap2-entry';
      } else if (phase === 'air-gap2') {
        if (s.grounded) phase = 'run-to-tower-lift';
      } else if (phase === 'run-to-tower-lift') {
        if (s.grounded && s.checkpointIndex >= 2 && s.x >= M1_ROUTE.towerTakeoffX) {
          phase = 'reel-tower-lift';
        }
      } else if (phase === 'air-tower-crown') {
        if (s.grounded) phase = 'run-to-goal';
      }

      switch (phase) {
        // ------------------------------------------------------------- gap 1
        case 'run-to-gap1':
        case 'run-to-gap2':
        case 'run-to-goal':
          return makeFrameInput({ moveX: 1 });

        case 'reel-gap1': {
          if (ropeAtMin(s)) {
            phase = 'hold-gap1';
            holdFrames = 1;
            return holdInput(1);
          }
          return attachInput(s, M1_ROUTE_ANCHORS.gap1Ceiling, 1);
        }

        case 'hold-gap1': {
          if (holdFrames < M1_ROUTE.gap1HoldFrames) {
            holdFrames += 1;
            return holdInput(1);
          }
          phase = 'air-gap1';
          airFrames = 1;
          return releaseInput(0);
        }

        case 'air-gap1': {
          const dashPressed = airFrames === M1_ROUTE.gap1AirDashFrame;
          airFrames += 1;
          return makeFrameInput({ moveX: 0, dashPressed });
        }

        // ------------------------------------------------------------- gap 2
        case 'reel-gap2-entry': {
          if (ropeAtMin(s)) {
            // Release at minimum rope; the next frame hooks the exit anchor.
            phase = 'attach-gap2-exit';
            return releaseInput(0);
          }
          return attachInput(s, M1_ROUTE_ANCHORS.gap2Entry, 1);
        }

        case 'attach-gap2-exit': {
          phase = 'reel-gap2-exit';
          return attachInput(s, M1_ROUTE_ANCHORS.gap2Exit, 1);
        }

        case 'reel-gap2-exit': {
          if (!s.rope.attached) {
            // The exit anchor was out of range on the chain frame; keep aiming at it.
            return attachInput(s, M1_ROUTE_ANCHORS.gap2Exit, 1, true);
          }
          const launchReady =
            ropeAtMin(s) &&
            s.vx >= M1_ROUTE.gap2SwingMinVx &&
            s.vy >= M1_ROUTE.gap2SwingMinVy;
          if (launchReady) {
            phase = 'air-gap2';
            return releaseInput(0);
          }
          return holdInput(1);
        }

        case 'air-gap2':
          return makeFrameInput({ moveX: 0 });

        // ----------------------------------------------------- final tower climb
        case 'run-to-tower-lift': {
          // Make sure checkpoint 2 has registered (it sits at x = 776 on this platform).
          if (s.checkpointIndex < 2 && s.x > M1_ROUTE.cp2X) {
            return makeFrameInput({ moveX: -1 });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'reel-tower-lift': {
          if (ropeAtMin(s)) {
            phase = 'attach-tower-crown';
            return releaseInput(0);
          }
          return attachInput(s, M1_ROUTE_ANCHORS.towerLift, 1);
        }

        case 'attach-tower-crown': {
          phase = 'reel-tower-crown';
          return attachInput(s, M1_ROUTE_ANCHORS.towerCrown, -1);
        }

        case 'reel-tower-crown': {
          if (!s.rope.attached) {
            return attachInput(s, M1_ROUTE_ANCHORS.towerCrown, -1, true);
          }
          if (ropeAtMin(s)) {
            phase = 'hold-tower-crown';
            holdFrames = 1;
            return holdInput(-1);
          }
          return holdInput(-1);
        }

        case 'hold-tower-crown': {
          if (holdFrames < M1_ROUTE.towerCrownHoldFrames) {
            holdFrames += 1;
            return holdInput(-1);
          }
          phase = 'air-tower-crown';
          return releaseInput(0);
        }

        case 'air-tower-crown':
          return makeFrameInput({ moveX: 0 });
      }
    },
  };
}
