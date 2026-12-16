import {
  ENEMY_GRAPPLE_CONE,
  ENEMY_GRAPPLE_RANGE,
  findEnemyGrappleTarget,
  getEnemyGrapplePoint,
  type EnemyEntity,
} from '../../src/gameplay/combat/enemies';
import type { ProjectileSnapshot } from '../../src/gameplay/combat/state';
import type { TileGrid } from '../../src/gameplay/collision/TileGrid';
import { FIXED_DT, PLAYER_HALF_H, ROPE_MIN_LENGTH, TILE_SIZE } from '../../src/gameplay/constants';
import {
  CH302_ROUTE_ANCHORS,
  type Ch302RouteAnchorName,
} from '../../src/gameplay/level/ch302Level';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears CH.3-02 ("CH.3-02 관리되는 층")
 * from spawn to goal using only normal player inputs (no reset/respawn) on the
 * real level with all eight enemies and hazards active.
 *
 * Linear phase machine driven entirely by live simulation state:
 *
 *   run-slab / jump-slab / reel-slab / swing-slab / air-f1
 *     run off the service bay D0, jump and surface-hook the glass skybridge
 *     canopy underside over gap G0, reel to min rope, swing right and drop onto
 *     the lobby floor F1 (passing cp1 and the management log).
 *   f1-advance / f1-crawler-zip / f1-crawler-slash
 *     walk through cp1 + the lore log, zip the lobby crawler with the light
 *     enemy hook and kill it with a Momentum Slash.
 *   f1-turret-approach / jump / fight
 *     run right under the server-rack turret's first spore (it passes overhead),
 *     pause in the raised ledge's line-of-sight shadow by the ledge wall, jump
 *     up beside the wall onto the ledge, then guard-break and kill the turret
 *     with a grounded combo before it can fire again.
 *   f1-to-climb1 + elevator atrium chain a1 -> a2 -> a3 -> a4 -> air-f2
 *     hook the four-anchor chain from F1's right edge, reel / release /
 *     transfer up the shaft, and drop from a4 onto the server deck F2.
 *   air-f2 / f2-drone-zip / f2-drone-slash
 *     zip the F2 guard drone right after landing and one-shot it mid-air.
 *   f2-cp2 -> f2-crawler-zip / slash
 *     trigger cp2, then zip and Momentum Slash the second crawler.
 *   f2-turret-approach / jump / fight
 *     same run-under-the-spore + wall-jump + guard-break combo for the second
 *     server-rack turret.
 *   f2-to-moth / f2-moth-zip / f2-moth-slash + chain b2 -> b3 -> air-f3
 *     zip the moth hovering in the climbing-shaft gap, Momentum Slash it over
 *     the pit, then latch onto b2 in mid-air, chain to b3 and drop onto the
 *     upper scaffold F3. (Anchor b1 is structurally reachable from F2's edge
 *     but skipped in favour of the mid-air b2 latch, like CH.2-02's b1.)
 *   air-f3 / f3-drone-zip / f3-drone-slash -> f3-cp3 -> f3-to-final
 *     kill the F3 guard drone, trigger cp3, walk to F3's left edge and start
 *     the final chain.
 *   final chain c1 -> c2 -> c3 -> c4 -> air-f4
 *     pump left along c1/c2, right along c3, drop from c4 onto the top deck F4.
 *   air-f4 / f4-advance + f4-drone-zip / slash -> to-goal
 *     walk through cp4 and the upper manager-only sign, zip-kill the last
 *     drone, land left of the goal tile and walk into it on the deck.
 */

export interface Ch302BotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
  grid: TileGrid;
}

export type Ch302BotPhase =
  | 'run-slab'
  | 'jump-slab'
  | 'reel-slab'
  | 'swing-slab'
  | 'air-f1'
  | 'f1-advance'
  | 'f1-crawler-zip'
  | 'f1-crawler-slash'
  | 'f1-turret-approach'
  | 'f1-turret-jump'
  | 'f1-turret-fight'
  | 'f1-to-climb1'
  | 'air-f2'
  | 'f2-drone-zip'
  | 'f2-drone-slash'
  | 'f2-cp2'
  | 'f2-crawler-zip'
  | 'f2-crawler-slash'
  | 'f2-turret-approach'
  | 'f2-turret-jump'
  | 'f2-turret-fight'
  | 'f2-to-moth'
  | 'f2-moth-zip'
  | 'f2-moth-slash'
  | 'air-f3'
  | 'f3-drone-zip'
  | 'f3-drone-slash'
  | 'f3-cp3'
  | 'f3-to-final'
  | 'air-f4'
  | 'f4-advance'
  | 'f4-drone-zip'
  | 'f4-drone-slash'
  | 'to-goal';

export interface Ch302Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: Ch302BotPhase;
  /** Compute the input for the next fixed step from the current view. */
  next(view: Ch302BotView): FrameInput;
}

/** Trigger thresholds and route coordinates (world px / px/s). */
export const CH302_ROUTE = {
  /** Service-bay run-up x where the jump toward the skybridge canopy begins (px). */
  slabJumpX: 188,
  /** Aim point inside the cracked canopy slab (row 33, cols 16-22). */
  slabAim: { x: 352, y: 536 },
  /** Highest airborne player-center y that presses the canopy surface hook (px). */
  slabHookMaxY: 640,
  /** Canopy swing release: minimum x and rightward velocity (px, px/s). */
  slabReleaseMinX: 352,
  slabReleaseMinVx: 80,
  /** Lobby floor standing y (row 40 -> 629). */
  f1StandY: 40 * TILE_SIZE - PLAYER_HALF_H,
  /** Lobby cp1 x (col 26 -> 424) and lore log x (col 30 -> 488). */
  f1Cp1X: 26 * TILE_SIZE + TILE_SIZE / 2,
  f1LoreX: 30 * TILE_SIZE + TILE_SIZE / 2,
  /** Lobby walk-in x where the lobby crawler is engaged (px). */
  f1AdvanceX: 500,
  /** Light-enemy zip trigger range (px; hook max is 180). */
  enemyZipRange: 168,
  /** Grounded combo distance window around an armored turret (px). */
  comboMinDist: 20,
  comboMaxDist: 30,
  /** Lobby ledge standing y (row 38 -> 597), max y still counted as on the ledge. */
  f1LedgeStandY: 38 * TILE_SIZE - PLAYER_HALF_H,
  f1LedgeMaxY: 613,
  /** Lobby turret bait/jump spot x tucked under the ledge's LOS shadow (px). */
  f1TurretSpotX: 710,
  /** F1 right-edge walk x where elevator-atrium anchor a1 is hooked (px). */
  climb1HookX: 860,
  /** F2 server-deck standing y (row 29 -> 453). */
  f2StandY: 29 * TILE_SIZE - PLAYER_HALF_H,
  /** F2 checkpoint x (col 66 -> 1064). */
  f2Cp2X: 66 * TILE_SIZE + TILE_SIZE / 2,
  /** F2 ledge standing y (row 27 -> 421), max y still counted as on the ledge. */
  f2LedgeStandY: 27 * TILE_SIZE - PLAYER_HALF_H,
  f2LedgeMaxY: 437,
  /** F2 turret bait/jump spot x tucked under the ledge's LOS shadow (px). */
  f2TurretSpotX: 1238,
  /** Max horizontal offset for a live enemy projectile to pause the ledge jump (px). */
  turretShotWaitMinDx: 24,
  turretShotWaitMaxDx: 150,
  /** F3 slab standing y (row 19 -> 293), checkpoint x (col 94 -> 1512). */
  f3StandY: 19 * TILE_SIZE - PLAYER_HALF_H,
  f3Cp3X: 94 * TILE_SIZE + TILE_SIZE / 2,
  /** F3 left-edge launch x where the final anchor c1 is hooked (px). */
  f3LaunchX: 1466,
  /** F4 top-deck standing y (row 7 -> 101), x where the sign is guaranteed triggered. */
  f4StandY: 7 * TILE_SIZE - PLAYER_HALF_H,
  f4SignWalkX: 1480,
  /** Goal overlap x on F4 (col 96 tile center). */
  goalX: 96 * TILE_SIZE + TILE_SIZE / 2,
} as const;

const ROPE_MIN_EPS = 1e-4;

function aimAt(s: Readonly<PlayerSnapshot>, point: { x: number; y: number }) {
  return { aimX: point.x - s.x, aimY: point.y - s.y };
}

function ropeAtMin(s: Readonly<PlayerSnapshot>): boolean {
  return s.rope.attached && s.rope.length <= ROPE_MIN_LENGTH + ROPE_MIN_EPS;
}

function enemyPoint(enemy: EnemyEntity): { x: number; y: number } {
  return getEnemyGrapplePoint(enemy);
}

function enemyPointDistance(s: Readonly<PlayerSnapshot>, enemy: EnemyEntity): number {
  const point = enemyPoint(enemy);
  return Math.hypot(point.x - s.x, point.y - s.y);
}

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
  names: Ch302RouteAnchorName[];
  pumps: number[];
  index: number;
  after: Ch302BotPhase;
}

export function createCh302Bot(): Ch302Bot {
  let phase: Ch302BotPhase = 'run-slab';
  let framesInPhase = 0;
  let chain: ChainState | null = null;

  const setPhase = (next: Ch302BotPhase): void => {
    if (next === phase) return;
    phase = next;
    framesInPhase = 0;
  };

  function enterChain(
    names: Ch302RouteAnchorName[],
    pumps: number[],
    after: Ch302BotPhase,
  ): void {
    chain = { names, pumps, index: 0, after };
  }

  /** Advance the active anchor chain (attach / reel+hold / release-transfer). */
  function runChain(s: Readonly<PlayerSnapshot>): FrameInput {
    if (!chain) return makeFrameInput();
    const name = chain.names[chain.index]!;
    const anchor = CH302_ROUTE_ANCHORS[name];
    const pump = chain.pumps[chain.index] ?? 0;
    const attachedToThis =
      s.rope.attached &&
      s.rope.targetKind === 'anchor' &&
      s.rope.anchorTileX === anchor.tx &&
      s.rope.anchorTileY === anchor.ty;
    if (attachedToThis) {
      if (ropeAtMin(s)) {
        if (chain.index < chain.names.length - 1) {
          chain.index += 1;
        } else {
          const after = chain.after;
          chain = null;
          setPhase(after);
        }
        // Release frame: drop the grapple so the next frame can attach/fall.
        return makeFrameInput({ moveX: 0 });
      }
      return makeFrameInput({
        ...aimAt(s, anchor),
        moveX: pump,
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

  /** Shared light-enemy zip input: attach, hold, release + Momentum Slash at min rope. */
  function zipStep(
    view: Ch302BotView,
    enemy: EnemyEntity,
    slashPhase: Ch302BotPhase,
    moveXWhenOutOfRange: number,
  ): FrameInput {
    const s = view.state;
    const aim = aimAt(s, enemyPoint(enemy));
    if (!s.rope.attached) {
      if (enemyPointDistance(s, enemy) <= CH302_ROUTE.enemyZipRange) {
        const candidate = findEnemyGrappleTarget({
          originX: s.x,
          originY: s.y,
          dirX: aim.aimX,
          dirY: aim.aimY,
          range: ENEMY_GRAPPLE_RANGE,
          cone: ENEMY_GRAPPLE_CONE,
          grid: view.grid,
          enemies: view.enemies,
        });
        if (candidate && candidate.enemyId === enemy.id) {
          return makeFrameInput({ ...aim, grapplePressed: true, grappleHeld: true });
        }
      }
      return makeFrameInput({ moveX: moveXWhenOutOfRange });
    }
    if (s.rope.targetKind === 'enemy' && s.rope.enemyId === enemy.id) {
      if (ropeAtMin(s)) {
        // Face the side the enemy will be on after the release step carries us
        // forward with zip momentum (near-vertical drone zips can pass over it).
        const projectedX = s.x + s.vx * FIXED_DT;
        const dir = Math.sign(enemy.x - projectedX) || s.facing;
        setPhase(slashPhase);
        return makeFrameInput({ ...aim, moveX: dir, attackPressed: true });
      }
      return makeFrameInput({ ...aim, grappleHeld: true });
    }
    // Attached to the wrong target (e.g., a ledge surface): release a frame.
    return makeFrameInput({ moveX: 0 });
  }

  function slashSettled(
    s: Readonly<PlayerSnapshot>,
    enemy: EnemyEntity,
  ): boolean {
    return !enemy.alive && s.grounded && !s.attack.active;
  }

  /** Walk to an x coordinate while grounded (no-op movement once within tolerance). */
  function walkToX(s: Readonly<PlayerSnapshot>, targetX: number, tol = 2): FrameInput {
    if (!s.grounded) return makeFrameInput({ moveX: 0 });
    const dx = targetX - s.x;
    if (Math.abs(dx) <= tol) return makeFrameInput();
    return makeFrameInput({ moveX: dx > 0 ? 1 : -1 });
  }

  function decide(view: Ch302BotView): FrameInput {
    const s = view.state;
    const { enemies, projectiles } = view;
    framesInPhase += 1;
    const enemy = (id: number): EnemyEntity => {
      const found = enemies.find((candidate) => candidate.id === id);
      if (!found) throw new Error(`CH.3-02 bot: missing enemy id ${id}`);
      return found;
    };

    for (let guard = 0; guard < 12; guard += 1) {
      // Active anchor-chain phases delegate to the chain runner.
      if (chain !== null) {
        const chainedPhases: Ch302BotPhase[] = [
          'f1-to-climb1',
          'f2-moth-slash',
          'f3-to-final',
        ];
        if (chainedPhases.includes(phase)) {
          return runChain(s);
        }
      }

      switch (phase) {
        // ------------------------------------------------ skybridge canopy gap G0
        case 'run-slab': {
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
          }
          if (s.y < CH302_ROUTE.f1StandY - 5) {
            // Safety: landed on the lobby floor unexpectedly; walk on.
            return makeFrameInput({ moveX: 1 });
          }
          if (s.x >= CH302_ROUTE.slabJumpX) {
            setPhase('jump-slab');
            return makeFrameInput({
              moveX: 1,
              jumpPressed: true,
              jumpHeld: true,
              ...aimAt(s, CH302_ROUTE.slabAim),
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
          const press = !s.grounded && s.y <= CH302_ROUTE.slabHookMaxY;
          return makeFrameInput({
            moveX: 1,
            jumpHeld: s.vy < 0,
            grapplePressed: press,
            grappleHeld: press,
            ...aimAt(s, CH302_ROUTE.slabAim),
          });
        }

        case 'reel-slab': {
          if (!s.rope.attached) {
            setPhase('air-f1');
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
            ...aimAt(s, CH302_ROUTE.slabAim),
          });
        }

        case 'swing-slab': {
          if (!s.rope.attached) {
            setPhase('air-f1');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= CH302_ROUTE.slabReleaseMinX &&
            s.vx >= CH302_ROUTE.slabReleaseMinVx
          ) {
            setPhase('air-f1');
            return makeFrameInput({ moveX: 1 });
          }
          return makeFrameInput({
            moveX: 1,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, CH302_ROUTE.slabAim),
          });
        }

        case 'air-f1': {
          if (s.grounded) {
            if (Math.abs(s.y - CH302_ROUTE.f1StandY) < 2) {
              setPhase('f1-advance');
              continue;
            }
            // Fell back onto the service bay / canopy: retry the slab crossing.
            setPhase('run-slab');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------ lobby / server hall F1
        case 'f1-advance': {
          const crawler = enemy(1);
          if (!crawler.alive) {
            setPhase('f1-turret-approach');
            continue;
          }
          if (s.checkpointIndex < 1) {
            if (!s.grounded) return makeFrameInput({ moveX: 0 });
            return walkToX(s, CH302_ROUTE.f1Cp1X);
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.x < CH302_ROUTE.f1AdvanceX) {
            return makeFrameInput({ moveX: 1 });
          }
          if (enemyPointDistance(s, crawler) <= CH302_ROUTE.enemyZipRange) {
            setPhase('f1-crawler-zip');
            continue;
          }
          return makeFrameInput({ moveX: 0 });
        }

        case 'f1-crawler-zip': {
          const crawler = enemy(1);
          if (!crawler.alive) {
            setPhase('f1-crawler-slash');
            return makeFrameInput();
          }
          return zipStep(view, crawler, 'f1-crawler-slash', 1);
        }

        case 'f1-crawler-slash': {
          const crawler = enemy(1);
          if (slashSettled(s, crawler)) {
            setPhase('f1-turret-approach');
            return makeFrameInput();
          }
          if (!s.attack.active && !s.grounded && crawler.alive) {
            // Whiffed: fall and retry from the ground.
            setPhase('f1-crawler-zip');
            return makeFrameInput();
          }
          return makeFrameInput();
        }

        case 'f1-turret-approach': {
          const turret = enemy(2);
          if (!turret.alive) {
            setPhase('f1-to-climb1');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < CH302_ROUTE.f1LedgeMaxY) {
            setPhase('f1-turret-fight');
            continue;
          }
          // Run right toward the ledge wall. The raised ledge blocks the turret's
          // line of sight once the player hugs its left face; a spore fired at the
          // running player passes overhead while we keep moving right.
          if (s.x < CH302_ROUTE.f1TurretSpotX - 2) {
            return makeFrameInput({ moveX: 1 });
          }
          // Pause in the turret's blind spot until any in-flight spore has passed.
          const sporeOverhead = projectiles.some(
            (p) =>
              p.x > s.x - CH302_ROUTE.turretShotWaitMinDx &&
              p.x < s.x + CH302_ROUTE.turretShotWaitMaxDx,
          );
          if (sporeOverhead) return makeFrameInput();
          setPhase('f1-turret-jump');
          return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
        }

        case 'f1-turret-jump': {
          if (s.grounded) {
            if (s.y < CH302_ROUTE.f1LedgeMaxY) {
              setPhase('f1-turret-fight');
              continue;
            }
            setPhase('f1-turret-approach');
            continue;
          }
          return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
        }

        case 'f1-turret-fight': {
          const turret = enemy(2);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('f1-to-climb1');
              continue;
            }
            return makeFrameInput();
          }
          if (s.grounded && s.y > CH302_ROUTE.f1LedgeMaxY) {
            setPhase('f1-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return meleeCombo(
            s,
            turret,
            CH302_ROUTE.comboMinDist,
            CH302_ROUTE.comboMaxDist,
          );
        }

        case 'f1-to-climb1': {
          if (s.attack.active) return makeFrameInput();
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < CH302_ROUTE.f1LedgeMaxY) {
            // Drop off the turret ledge toward the F1 floor / right edge.
            return makeFrameInput({ moveX: 1 });
          }
          if (s.x >= CH302_ROUTE.climb1HookX) {
            enterChain(['a1', 'a2', 'a3', 'a4'], [1, 1, 1, 0], 'air-f2');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'air-f2': {
          if (s.grounded) {
            if (Math.abs(s.y - CH302_ROUTE.f2StandY) < 2) {
              setPhase('f2-drone-zip');
              continue;
            }
            // Unexpected landing: release and retry.
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: 0 });
        }

        // ------------------------------------------------ server deck F2
        case 'f2-drone-zip': {
          const drone = enemy(3);
          if (!drone.alive) {
            setPhase('f2-drone-slash');
            return makeFrameInput();
          }
          return zipStep(view, drone, 'f2-drone-slash', drone.x >= s.x ? 1 : -1);
        }

        case 'f2-drone-slash': {
          const drone = enemy(3);
          if (slashSettled(s, drone)) {
            setPhase('f2-cp2');
            return makeFrameInput();
          }
          if (!s.attack.active && !s.grounded) {
            // Air-brake left so the Momentum Slash does not carry the player
            // across the whole F2 deck into the crawler / turret area.
            return makeFrameInput({ moveX: -1 });
          }
          if (!s.attack.active && drone.alive) {
            if (s.grounded || enemyPointDistance(s, drone) <= CH302_ROUTE.enemyZipRange) {
              setPhase('f2-drone-zip');
              return makeFrameInput();
            }
          }
          return makeFrameInput();
        }

        case 'f2-cp2': {
          if (s.checkpointIndex >= 2) {
            setPhase('f2-crawler-zip');
            continue;
          }
          return walkToX(s, CH302_ROUTE.f2Cp2X);
        }

        case 'f2-crawler-zip': {
          const crawler = enemy(4);
          if (!crawler.alive) {
            setPhase('f2-crawler-slash');
            return makeFrameInput();
          }
          return zipStep(view, crawler, 'f2-crawler-slash', crawler.x >= s.x ? 1 : -1);
        }

        case 'f2-crawler-slash': {
          const crawler = enemy(4);
          if (slashSettled(s, crawler)) {
            setPhase('f2-turret-approach');
            return makeFrameInput();
          }
          if (!s.attack.active && crawler.alive) {
            setPhase('f2-crawler-zip');
            return makeFrameInput();
          }
          return makeFrameInput();
        }

        case 'f2-turret-approach': {
          const turret = enemy(5);
          if (!turret.alive) {
            setPhase('f2-to-moth');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < CH302_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-fight');
            continue;
          }
          if (s.x < CH302_ROUTE.f2TurretSpotX - 2) {
            return makeFrameInput({ moveX: 1 });
          }
          const sporeOverhead = projectiles.some(
            (p) =>
              p.x > s.x - CH302_ROUTE.turretShotWaitMinDx &&
              p.x < s.x + CH302_ROUTE.turretShotWaitMaxDx,
          );
          if (sporeOverhead) return makeFrameInput();
          setPhase('f2-turret-jump');
          return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
        }

        case 'f2-turret-jump': {
          if (s.grounded) {
            if (s.y < CH302_ROUTE.f2LedgeMaxY) {
              setPhase('f2-turret-fight');
              continue;
            }
            setPhase('f2-turret-approach');
            continue;
          }
          return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
        }

        case 'f2-turret-fight': {
          const turret = enemy(5);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('f2-to-moth');
              continue;
            }
            return makeFrameInput();
          }
          if (s.grounded && s.y > CH302_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return meleeCombo(
            s,
            turret,
            CH302_ROUTE.comboMinDist,
            CH302_ROUTE.comboMaxDist,
          );
        }

        // ------------------------------------------------ climbing shaft / gap moth
        case 'f2-to-moth': {
          const moth = enemy(6);
          if (!moth.alive) {
            setPhase('f2-moth-zip');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          const aim = aimAt(s, enemyPoint(moth));
          if (enemyPointDistance(s, moth) <= CH302_ROUTE.enemyZipRange) {
            const candidate = findEnemyGrappleTarget({
              originX: s.x,
              originY: s.y,
              dirX: aim.aimX,
              dirY: aim.aimY,
              range: ENEMY_GRAPPLE_RANGE,
              cone: ENEMY_GRAPPLE_CONE,
              grid: view.grid,
              enemies: view.enemies,
            });
            if (candidate && candidate.enemyId === moth.id) {
              setPhase('f2-moth-zip');
              continue;
            }
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'f2-moth-zip': {
          const moth = enemy(6);
          if (!moth.alive) {
            setPhase('f2-moth-slash');
            return makeFrameInput();
          }
          return zipStep(view, moth, 'f2-moth-slash', 1);
        }

        case 'f2-moth-slash': {
          const moth = enemy(6);
          if (!moth.alive && !s.attack.active) {
            enterChain(['b2', 'b3'], [1, 0], 'air-f3');
            continue;
          }
          if (!s.attack.active && moth.alive) {
            setPhase('f2-moth-zip');
            return makeFrameInput();
          }
          return makeFrameInput();
        }

        case 'air-f3': {
          if (s.grounded) {
            if (Math.abs(s.y - CH302_ROUTE.f3StandY) < 2) {
              setPhase('f3-drone-zip');
              continue;
            }
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: 0 });
        }

        // ------------------------------------------------ upper scaffold F3
        case 'f3-drone-zip': {
          const drone = enemy(7);
          if (!drone.alive) {
            setPhase('f3-drone-slash');
            return makeFrameInput();
          }
          return zipStep(view, drone, 'f3-drone-slash', drone.x >= s.x ? 1 : -1);
        }

        case 'f3-drone-slash': {
          const drone = enemy(7);
          if (slashSettled(s, drone)) {
            setPhase('f3-cp3');
            return makeFrameInput();
          }
          if (!s.attack.active && !s.grounded) {
            return makeFrameInput({ moveX: -1 });
          }
          if (!s.attack.active && drone.alive) {
            if (s.grounded || enemyPointDistance(s, drone) <= CH302_ROUTE.enemyZipRange) {
              setPhase('f3-drone-zip');
              return makeFrameInput();
            }
          }
          return makeFrameInput();
        }

        case 'f3-cp3': {
          if (s.checkpointIndex >= 3) {
            setPhase('f3-to-final');
            continue;
          }
          return walkToX(s, CH302_ROUTE.f3Cp3X);
        }

        case 'f3-to-final': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          if (s.x <= CH302_ROUTE.f3LaunchX) {
            enterChain(['c1', 'c2', 'c3', 'c4'], [-1, -1, 1, 0], 'air-f4');
            continue;
          }
          return makeFrameInput({ moveX: -1 });
        }

        case 'air-f4': {
          if (s.grounded) {
            if (Math.abs(s.y - CH302_ROUTE.f4StandY) < 2) {
              setPhase('f4-advance');
              continue;
            }
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: 0 });
        }

        // ------------------------------------------------ top deck F4 / goal
        case 'f4-advance': {
          const drone = enemy(8);
          if (!drone.alive) {
            setPhase('to-goal');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          const readyToZip =
            s.x >= CH302_ROUTE.f4SignWalkX &&
            enemyPointDistance(s, drone) <= CH302_ROUTE.enemyZipRange;
          if (readyToZip) {
            setPhase('f4-drone-zip');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'f4-drone-zip': {
          const drone = enemy(8);
          if (!drone.alive) {
            setPhase('f4-drone-slash');
            return makeFrameInput();
          }
          return zipStep(view, drone, 'f4-drone-slash', drone.x >= s.x ? 1 : -1);
        }

        case 'f4-drone-slash': {
          const drone = enemy(8);
          if (slashSettled(s, drone)) {
            setPhase('to-goal');
            return makeFrameInput();
          }
          if (!s.attack.active && !s.grounded) {
            return makeFrameInput({ moveX: -1 });
          }
          if (!s.attack.active && drone.alive) {
            if (s.grounded || enemyPointDistance(s, drone) <= CH302_ROUTE.enemyZipRange) {
              setPhase('f4-drone-zip');
              return makeFrameInput();
            }
          }
          return makeFrameInput();
        }

        case 'to-goal': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          return walkToX(s, CH302_ROUTE.goalX);
        }
      }
    }
    return makeFrameInput();
  }

  return {
    get phase() {
      return phase;
    },
    next(view: Ch302BotView): FrameInput {
      return decide(view);
    },
  };
}
