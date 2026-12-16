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
  CH202_ROUTE_ANCHORS,
  type Ch202RouteAnchorName,
} from '../../src/gameplay/level/ch202Level';
import {
  makeFrameInput,
  type FrameInput,
  type PlayerSnapshot,
} from '../../src/gameplay/Simulation';

/**
 * Deterministic closed-loop bot that clears CH.2-02 ("CH.2-02 철골 상승") from
 * spawn to goal using only normal player inputs (no reset/respawn) on the real
 * level with all eight enemies and hazards active.
 *
 * Linear phase machine driven entirely by live simulation state:
 *
 *   run-slab / jump-slab / reel-slab / swing-slab / air-yard
 *     run off the lower start deck, jump and surface-hook the broken steel
 *     slab underside over gap G0, reel to min rope, swing right and drop onto
 *     the lower work yard (passing cp1 and the work log).
 *   yard-advance / yard-crawler-zip / yard-crawler-slash
 *     walk through cp1 + the lore log, zip the yard crawler with the light
 *     enemy hook and kill it with a Momentum Slash.
 *   yard-turret-approach / run / jump / fight
 *     stand at the visible bait spot, wait for the ledge turret to fire, run
 *     and jump + air-dash onto the 2-tile scaffold ledge, then guard-break
 *     and kill the turret with a grounded combo.
 *   yard-to-climb1 + anchor chain a1 -> a2 -> a3 -> air-f2
 *     hook the climb-1 anchor chain from the yard's right edge, reel / release
 *     / transfer, and drop from a3 onto the mid floor F2.
 *   f2-drone-zip / slash
 *     zip the F2 guard drone right after landing and one-shot it mid-air.
 *   f2-cp2 -> f2-crawler-zip / slash
 *     trigger cp2, then zip and Momentum Slash the second crawler.
 *   f2-turret-approach / run / jump / fight
 *     same bait + jump + guard-break combo for the second scaffold turret.
 *   f2-moth-zip / slash + chain b2 -> b3 -> air-f3
 *     walk to the F2 right edge, zip the moth hovering in the climb-2 gap,
 *     Momentum Slash it over the pit, then latch onto b2 in mid-air, chain to
 *     b3 and drop onto the upper scaffold F3.
 *   f3-drone-zip / slash -> f3-cp3 -> f3-to-final
 *     kill the F3 guard drone, trigger cp3, walk to F3's left edge and start
 *     the final chain.
 *   final chain c1 -> c2 -> c3 -> c4 -> air-f4
 *     pump left along c1/c2, right along c3, drop from c4 onto the top deck F4.
 *   f4-advance + f4-drone-zip / slash -> to-goal
 *     walk through cp4 and the upper sign, zip-kill the last drone, land and
 *     walk into the goal tile.
 */

export interface Ch202BotView {
  state: Readonly<PlayerSnapshot>;
  enemies: readonly EnemyEntity[];
  projectiles: readonly ProjectileSnapshot[];
  grid: TileGrid;
}

export type Ch202BotPhase =
  | 'run-slab'
  | 'jump-slab'
  | 'reel-slab'
  | 'swing-slab'
  | 'air-yard'
  | 'yard-advance'
  | 'yard-crawler-zip'
  | 'yard-crawler-slash'
  | 'yard-turret-approach'
  | 'yard-turret-run'
  | 'yard-turret-jump'
  | 'yard-turret-fight'
  | 'yard-to-climb1'
  | 'air-f2'
  | 'f2-drone-zip'
  | 'f2-drone-slash'
  | 'f2-cp2'
  | 'f2-crawler-zip'
  | 'f2-crawler-slash'
  | 'f2-turret-approach'
  | 'f2-turret-run'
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

export interface Ch202Bot {
  /** Phase that produced the most recent input (useful for debugging traces). */
  readonly phase: Ch202BotPhase;
  /** Compute the input for the next fixed step from the current view. */
  next(view: Ch202BotView): FrameInput;
}

/** Trigger thresholds and route coordinates (world px / px/s). */
export const CH202_ROUTE = {
  /** Start-deck run-up x where the jump toward the steel slab begins (px). */
  slabJumpX: 220,
  /** Aim point inside the broken steel slab (row 31, cols 18-24). */
  slabAim: { x: 392, y: 504 },
  /** Highest airborne player-center y that presses the slab surface hook (px). */
  slabHookMaxY: 612,
  /** Slab swing release: minimum x and rightward velocity (px, px/s). */
  slabReleaseMinX: 300,
  slabReleaseMinVx: 90,
  /** Yard walk-in x where the yard crawler is engaged (px). */
  yardAdvanceX: 560,
  /** Light-enemy zip trigger range (px; hook max is 180). */
  enemyZipRange: 168,
  /** Grounded combo distance window around an armored turret (px). */
  comboMinDist: 20,
  comboMaxDist: 30,
  /** Turret fireTimer above this means it just fired and is reloading (s). */
  turretFiredFireTimer: 1.0,
  /** Yard ground standing y (row 39 -> 613), ledge standing y (row 37 -> 581). */
  yardGroundY: 39 * TILE_SIZE - PLAYER_HALF_H,
  yardLedgeStandY: 37 * TILE_SIZE - PLAYER_HALF_H,
  yardLedgeMaxY: 597,
  /** Yard turret bait spot x and tolerance, run-up x before jumping to the ledge. */
  yardTurretBaitX: 700,
  yardTurretBaitTol: 2,
  yardTurretJumpX: 736,
  /** Yard right-edge x where climb-1 anchor a1 is hooked (px). */
  climb1HookX: 850,
  /** F2 ground standing y (row 28 -> 437), ledge standing y (row 26 -> 405). */
  f2GroundY: 28 * TILE_SIZE - PLAYER_HALF_H,
  f2LedgeStandY: 26 * TILE_SIZE - PLAYER_HALF_H,
  f2LedgeMaxY: 425,
  /** F2 checkpoint x (col 66 -> 1064). */
  f2Cp2X: 1064,
  /** F2 turret bait spot x, run-up x before jumping onto its ledge. */
  f2TurretBaitX: 1160,
  f2TurretJumpX: 1232,
  /** F3 left-edge launch x where the final anchor c1 is hooked (px). */
  f3LaunchX: 1482,
  /** F4 x where the top sign is guaranteed triggered before hooking the last drone. */
  f4SignWalkX: 1470,
  /** Goal overlap x on F4 (col 99 tile center). */
  goalX: 99 * TILE_SIZE + TILE_SIZE / 2,
  /** Jump apex detection: air-dash once vertical speed rises above this (px/s). */
  apexVy: -30,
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
  names: Ch202RouteAnchorName[];
  pumps: number[];
  index: number;
  after: Ch202BotPhase;
}

export function createCh202Bot(): Ch202Bot {
  let phase: Ch202BotPhase = 'run-slab';
  let framesInPhase = 0;
  let dashed = false;
  let chain: ChainState | null = null;

  const setPhase = (next: Ch202BotPhase): void => {
    if (next === phase) return;
    phase = next;
    framesInPhase = 0;
  };

  function enterChain(
    names: Ch202RouteAnchorName[],
    pumps: number[],
    after: Ch202BotPhase,
  ): void {
    chain = { names, pumps, index: 0, after };
  }

  /** Advance the active anchor chain (attach / reel+hold / release-transfer). */
  function runChain(s: Readonly<PlayerSnapshot>): FrameInput {
    if (!chain) return makeFrameInput();
    const name = chain.names[chain.index]!;
    const anchor = CH202_ROUTE_ANCHORS[name];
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
    view: Ch202BotView,
    enemy: EnemyEntity,
    slashPhase: Ch202BotPhase,
    moveXWhenOutOfRange: number,
  ): FrameInput {
    const s = view.state;
    const aim = aimAt(s, enemyPoint(enemy));
    if (!s.rope.attached) {
      if (enemyPointDistance(s, enemy) <= CH202_ROUTE.enemyZipRange) {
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
        const dir = Math.sign(enemy.x - s.x) || s.facing;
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

  function decide(view: Ch202BotView): FrameInput {
    const s = view.state;
    const { enemies, projectiles } = view;
    framesInPhase += 1;
    const enemy = (id: number): EnemyEntity => {
      const found = enemies.find((candidate) => candidate.id === id);
      if (!found) throw new Error(`CH.2-02 bot: missing enemy id ${id}`);
      return found;
    };

    for (let guard = 0; guard < 12; guard += 1) {
      // Active anchor-chain phases delegate to the chain runner.
      if (chain !== null) {
        const chainedPhases: Ch202BotPhase[] = [
          'yard-to-climb1',
          'f2-moth-slash',
          'f3-to-final',
        ];
        if (chainedPhases.includes(phase)) {
          return runChain(s);
        }
      }

      switch (phase) {
        // ------------------------------------------------ slab gap G0
        case 'run-slab': {
          if (!s.grounded) {
            return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
          }
          if (s.y < CH202_ROUTE.yardGroundY - 5) {
            // Safety: landed somewhere unexpected on the lower route; restart.
            return makeFrameInput({ moveX: 1 });
          }
          if (s.x >= CH202_ROUTE.slabJumpX) {
            setPhase('jump-slab');
            return makeFrameInput({
              moveX: 1,
              jumpPressed: true,
              jumpHeld: true,
              ...aimAt(s, CH202_ROUTE.slabAim),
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
          const press = !s.grounded && s.y <= CH202_ROUTE.slabHookMaxY;
          return makeFrameInput({
            moveX: 1,
            jumpHeld: s.vy < 0,
            grapplePressed: press,
            grappleHeld: press,
            ...aimAt(s, CH202_ROUTE.slabAim),
          });
        }

        case 'reel-slab': {
          if (!s.rope.attached) {
            setPhase('air-yard');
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
            ...aimAt(s, CH202_ROUTE.slabAim),
          });
        }

        case 'swing-slab': {
          if (!s.rope.attached) {
            setPhase('air-yard');
            continue;
          }
          if (
            ropeAtMin(s) &&
            s.x >= CH202_ROUTE.slabReleaseMinX &&
            s.vx >= CH202_ROUTE.slabReleaseMinVx
          ) {
            setPhase('air-yard');
            return makeFrameInput({ moveX: 1 });
          }
          return makeFrameInput({
            moveX: 1,
            reel: -1,
            grappleHeld: true,
            ...aimAt(s, CH202_ROUTE.slabAim),
          });
        }

        case 'air-yard': {
          if (s.grounded) {
            if (s.x > 25 * TILE_SIZE && Math.abs(s.y - CH202_ROUTE.yardGroundY) < 2) {
              setPhase('yard-advance');
              continue;
            }
            // Fell back onto the start deck / slab: retry the slab crossing.
            setPhase('run-slab');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        // ------------------------------------------------ lower work yard
        case 'yard-advance': {
          const crawler = enemy(1);
          if (!crawler.alive) {
            setPhase('yard-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.x < CH202_ROUTE.yardAdvanceX) {
            return makeFrameInput({ moveX: 1 });
          }
          if (enemyPointDistance(s, crawler) <= CH202_ROUTE.enemyZipRange) {
            setPhase('yard-crawler-zip');
            continue;
          }
          return makeFrameInput({ moveX: 0 });
        }

        case 'yard-crawler-zip': {
          const crawler = enemy(1);
          if (!crawler.alive) {
            setPhase('yard-crawler-slash');
            return makeFrameInput();
          }
          return zipStep(view, crawler, 'yard-crawler-slash', 1);
        }

        case 'yard-crawler-slash': {
          const crawler = enemy(1);
          if (slashSettled(s, crawler)) {
            setPhase('yard-turret-approach');
            return makeFrameInput();
          }
          if (!s.attack.active && !s.grounded && crawler.alive) {
            // Whiffed: fall and retry from the ground.
            setPhase('yard-crawler-zip');
            return makeFrameInput();
          }
          return makeFrameInput();
        }

        case 'yard-turret-approach': {
          const turret = enemy(2);
          if (!turret.alive) {
            setPhase('yard-to-climb1');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < CH202_ROUTE.yardLedgeMaxY) {
            setPhase('yard-turret-fight');
            continue;
          }
          const fired =
            turret.fireTimer > CH202_ROUTE.turretFiredFireTimer ||
            projectiles.length > 0;
          if (fired) {
            setPhase('yard-turret-run');
            continue;
          }
          const baitX = CH202_ROUTE.yardTurretBaitX;
          const tol = CH202_ROUTE.yardTurretBaitTol;
          if (Math.abs(s.x - baitX) > tol) {
            return makeFrameInput({ moveX: s.x < baitX ? 1 : -1 });
          }
          return makeFrameInput();
        }

        case 'yard-turret-run': {
          if (!s.grounded) {
            setPhase('yard-turret-jump');
            continue;
          }
          if (s.y < CH202_ROUTE.yardLedgeMaxY) {
            setPhase('yard-turret-fight');
            continue;
          }
          if (s.x >= CH202_ROUTE.yardTurretJumpX) {
            dashed = false;
            setPhase('yard-turret-jump');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'yard-turret-jump': {
          if (s.grounded) {
            if (s.y < CH202_ROUTE.yardLedgeMaxY) {
              setPhase('yard-turret-fight');
              continue;
            }
            setPhase('yard-turret-approach');
            continue;
          }
          if (!dashed && s.vy > CH202_ROUTE.apexVy) {
            dashed = true;
            return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0, dashPressed: true });
          }
          return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0 });
        }

        case 'yard-turret-fight': {
          const turret = enemy(2);
          if (!turret.alive) {
            if (!s.attack.active) {
              setPhase('yard-to-climb1');
              continue;
            }
            return makeFrameInput();
          }
          if (s.grounded && s.y > CH202_ROUTE.yardLedgeMaxY) {
            setPhase('yard-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return meleeCombo(
            s,
            turret,
            CH202_ROUTE.comboMinDist,
            CH202_ROUTE.comboMaxDist,
          );
        }

        case 'yard-to-climb1': {
          if (s.attack.active) return makeFrameInput();
          if (!s.grounded) return makeFrameInput({ moveX: 1 });
          if (s.y < CH202_ROUTE.yardLedgeMaxY) {
            // Drop off the turret ledge to the yard floor.
            return makeFrameInput({ moveX: 1 });
          }
          if (s.x >= CH202_ROUTE.climb1HookX) {
            enterChain(['a1', 'a2', 'a3'], [1, 1, 0], 'air-f2');
            continue;
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'air-f2': {
          if (s.grounded) {
            if (Math.abs(s.y - CH202_ROUTE.f2GroundY) < 2) {
              setPhase('f2-drone-zip');
              continue;
            }
            // Unexpected landing: release and retry.
            return makeFrameInput();
          }
          return makeFrameInput({ moveX: 0 });
        }

        // ------------------------------------------------ mid floor F2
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
            // across the whole F2 deck into the turret ledge / crawler area.
            return makeFrameInput({ moveX: -1 });
          }
          if (!s.attack.active && drone.alive) {
            if (s.grounded || enemyPointDistance(s, drone) <= CH202_ROUTE.enemyZipRange) {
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
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          return makeFrameInput({
            moveX: s.x < CH202_ROUTE.f2Cp2X ? 1 : s.x > CH202_ROUTE.f2Cp2X ? -1 : 0,
          });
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
          if (s.y < CH202_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-fight');
            continue;
          }
          const fired =
            turret.fireTimer > CH202_ROUTE.turretFiredFireTimer ||
            projectiles.length > 0;
          if (fired) {
            setPhase('f2-turret-run');
            continue;
          }
          const baitX = CH202_ROUTE.f2TurretBaitX;
          const tol = CH202_ROUTE.yardTurretBaitTol;
          if (Math.abs(s.x - baitX) > tol) {
            return makeFrameInput({ moveX: s.x < baitX ? 1 : -1 });
          }
          return makeFrameInput();
        }

        case 'f2-turret-run': {
          if (!s.grounded) {
            setPhase('f2-turret-jump');
            continue;
          }
          if (s.y < CH202_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-fight');
            continue;
          }
          if (s.x >= CH202_ROUTE.f2TurretJumpX) {
            dashed = false;
            setPhase('f2-turret-jump');
            return makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true });
          }
          return makeFrameInput({ moveX: 1 });
        }

        case 'f2-turret-jump': {
          if (s.grounded) {
            if (s.y < CH202_ROUTE.f2LedgeMaxY) {
              setPhase('f2-turret-fight');
              continue;
            }
            setPhase('f2-turret-approach');
            continue;
          }
          if (!dashed && s.vy > CH202_ROUTE.apexVy) {
            dashed = true;
            return makeFrameInput({ moveX: 1, jumpHeld: s.vy < 0, dashPressed: true });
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
          if (s.grounded && s.y > CH202_ROUTE.f2LedgeMaxY) {
            setPhase('f2-turret-approach');
            continue;
          }
          if (!s.grounded) return makeFrameInput();
          return meleeCombo(
            s,
            turret,
            CH202_ROUTE.comboMinDist,
            CH202_ROUTE.comboMaxDist,
          );
        }

        // ------------------------------------------------ climb 2 / gap moth
        case 'f2-to-moth': {
          const moth = enemy(6);
          if (!moth.alive) {
            setPhase('f2-moth-zip');
            continue;
          }
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          const aim = aimAt(s, enemyPoint(moth));
          if (enemyPointDistance(s, moth) <= CH202_ROUTE.enemyZipRange) {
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
          if (s.y < CH202_ROUTE.f2LedgeMaxY) {
            // Drop off the turret ledge toward the right edge.
            return makeFrameInput({ moveX: 1 });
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
            if (Math.abs(s.y - (19 * TILE_SIZE - PLAYER_HALF_H)) < 2) {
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
            if (s.grounded || enemyPointDistance(s, drone) <= CH202_ROUTE.enemyZipRange) {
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
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          const cp3x = 95 * TILE_SIZE + TILE_SIZE / 2;
          return makeFrameInput({
            moveX: s.x < cp3x ? 1 : s.x > cp3x ? -1 : 0,
          });
        }

        case 'f3-to-final': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          if (s.x <= CH202_ROUTE.f3LaunchX) {
            enterChain(['c1', 'c2', 'c3', 'c4'], [-1, -1, 1, 0], 'air-f4');
            continue;
          }
          return makeFrameInput({ moveX: -1 });
        }

        case 'air-f4': {
          if (s.grounded) {
            if (Math.abs(s.y - (7 * TILE_SIZE - PLAYER_HALF_H)) < 2) {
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
            s.x >= CH202_ROUTE.f4SignWalkX &&
            enemyPointDistance(s, drone) <= CH202_ROUTE.enemyZipRange;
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
            if (s.grounded || enemyPointDistance(s, drone) <= CH202_ROUTE.enemyZipRange) {
              setPhase('f4-drone-zip');
              return makeFrameInput();
            }
          }
          return makeFrameInput();
        }

        case 'to-goal': {
          if (!s.grounded) return makeFrameInput({ moveX: 0 });
          const dx = CH202_ROUTE.goalX - s.x;
          if (Math.abs(dx) <= 2) return makeFrameInput();
          return makeFrameInput({ moveX: dx > 0 ? 1 : -1 });
        }
      }
    }
    return makeFrameInput();
  }

  return {
    get phase() {
      return phase;
    },
    next(view: Ch202BotView): FrameInput {
      return decide(view);
    },
  };
}
