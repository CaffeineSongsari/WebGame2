import { describe, expect, it } from 'vitest';
import {
  ATTACKS,
  COMBO_WINDOW,
  MOMENTUM_HEIGHT_BONUS,
  MOMENTUM_MAX_BONUS,
  MOMENTUM_MIN_SPEED,
  MOMENTUM_REACH_BONUS,
  MOMENTUM_SPEED_STEP,
  MOMENTUM_WINDOW,
  attackBreaksGuard,
  attackDuration,
  getAttackHitbox,
  hitboxesOverlap,
  momentumBonusDamage,
} from '../src/gameplay/combat/attacks';

describe('M2 attack definitions', () => {
  it('defines escalating three-hit combo timings, damage and lunge', () => {
    expect(COMBO_WINDOW).toBeGreaterThan(0);
    expect(MOMENTUM_WINDOW).toBeGreaterThan(COMBO_WINDOW);
    expect(ATTACKS[1].damage).toBe(1);
    expect(ATTACKS[2].damage).toBe(1);
    expect(ATTACKS[3].damage).toBe(2);
    expect(ATTACKS[3].knockbackX).toBeGreaterThan(ATTACKS[2].knockbackX);
    expect(ATTACKS[3].hitstop).toBeGreaterThan(ATTACKS[1].hitstop);
    expect(ATTACKS[3].hitstun).toBeGreaterThan(ATTACKS[1].hitstun);
    expect(attackBreaksGuard(1, false)).toBe(false);
    expect(attackBreaksGuard(2, false)).toBe(false);
    expect(attackBreaksGuard(3, false)).toBe(true);
    expect(attackBreaksGuard(1, true)).toBe(true);
    expect(attackDuration(1)).toBeCloseTo(
      ATTACKS[1].startup + ATTACKS[1].active + ATTACKS[1].recovery,
      10,
    );
  });

  it('converts hook release speed into bounded bonus damage', () => {
    expect(momentumBonusDamage(0)).toBe(0);
    expect(momentumBonusDamage(MOMENTUM_MIN_SPEED - 0.01)).toBe(0);
    expect(momentumBonusDamage(MOMENTUM_MIN_SPEED)).toBe(1);
    expect(momentumBonusDamage(MOMENTUM_MIN_SPEED + MOMENTUM_SPEED_STEP - 0.01)).toBe(1);
    expect(momentumBonusDamage(MOMENTUM_MIN_SPEED + MOMENTUM_SPEED_STEP)).toBe(2);
    expect(momentumBonusDamage(MOMENTUM_MIN_SPEED + MOMENTUM_SPEED_STEP * 2)).toBe(3);
    expect(momentumBonusDamage(MOMENTUM_MIN_SPEED + MOMENTUM_SPEED_STEP * 3)).toBe(4);
    expect(momentumBonusDamage(10_000)).toBe(MOMENTUM_MAX_BONUS);
    expect(momentumBonusDamage(Number.NaN)).toBe(0);
  });

  it('places hitboxes in front of the facing direction and enlarges them for momentum slashes', () => {
    const right = getAttackHitbox(1, 100, 100, 1, false);
    expect(right.x).toBe(100 + ATTACKS[1].hitbox.offsetX);
    expect(right.y).toBe(100 + ATTACKS[1].hitbox.offsetY);
    expect(right.halfW).toBe(ATTACKS[1].hitbox.halfW);
    expect(right.halfH).toBe(ATTACKS[1].hitbox.halfH);

    const left = getAttackHitbox(1, 100, 100, -1, false);
    expect(left.x).toBe(100 - ATTACKS[1].hitbox.offsetX);

    const boosted = getAttackHitbox(1, 100, 100, 1, true);
    expect(boosted.x).toBe(right.x + 4);
    expect(boosted.halfW).toBe(right.halfW + MOMENTUM_REACH_BONUS);
    expect(boosted.halfH).toBe(right.halfH + MOMENTUM_HEIGHT_BONUS);

    const finisher = getAttackHitbox(3, 0, 0, 1, false);
    expect(finisher.halfW).toBeGreaterThan(right.halfW);
    expect(finisher.halfH).toBeGreaterThan(right.halfH);
  });

  it('detects overlapping hitboxes including exact edge contact', () => {
    const a = { x: 0, y: 0, halfW: 5, halfH: 5 };
    expect(hitboxesOverlap(a, { x: 10, y: 0, halfW: 5, halfH: 5 })).toBe(true);
    expect(hitboxesOverlap(a, { x: 10.01, y: 0, halfW: 5, halfH: 5 })).toBe(false);
    expect(hitboxesOverlap(a, { x: 0, y: -10, halfW: 5, halfH: 5 })).toBe(true);
    expect(hitboxesOverlap(a, { x: 0, y: 10.5, halfW: 5, halfH: 5 })).toBe(false);
    expect(hitboxesOverlap(a, { x: 9, y: 9, halfW: 5, halfH: 5 })).toBe(true);
  });
});
