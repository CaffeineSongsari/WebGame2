import type { Action } from './actions';

export interface AxisBinding {
  axis: number;
  direction: -1 | 1;
}

export interface ActionBinding {
  /** KeyboardEvent.code values. */
  keys: readonly string[];
  /** MouseEvent.button values (0 = left, 2 = right). */
  mouse: readonly number[];
  /** Standard-mapping gamepad button indices. */
  padButtons: readonly number[];
  /** Analog axes with deadzone. */
  padAxes: readonly AxisBinding[];
}

/**
 * Default bindings: keyboard + mouse (primary) and standard gamepad.
 * - Move A/D or arrows, jump Space only (W/S are reserved for rope reel while
 *   hooked), dash Shift/L or B/RB, attack J/left click, grapple K/right click
 *   or RT/LB (hold to stay attached), respawn R, debug F1/backquote, pause Esc
 *   or Start.
 * - Menus: Up/Down/Left/Right, confirm Enter/Space/A, back Escape/B.
 * Rebinding UI comes in a later milestone; InputService reads this map.
 */
export const DEFAULT_BINDINGS: Record<Action, ActionBinding> = {
  moveLeft: {
    keys: ['KeyA', 'ArrowLeft'],
    mouse: [],
    padButtons: [14],
    padAxes: [{ axis: 0, direction: -1 }],
  },
  moveRight: {
    keys: ['KeyD', 'ArrowRight'],
    mouse: [],
    padButtons: [15],
    padAxes: [{ axis: 0, direction: 1 }],
  },
  moveUp: {
    keys: ['KeyW', 'ArrowUp'],
    mouse: [],
    padButtons: [12],
    padAxes: [{ axis: 1, direction: -1 }],
  },
  moveDown: {
    keys: ['KeyS', 'ArrowDown'],
    mouse: [],
    padButtons: [13],
    padAxes: [{ axis: 1, direction: 1 }],
  },
  confirm: {
    keys: ['Enter', 'Space'],
    mouse: [],
    padButtons: [0],
    padAxes: [],
  },
  back: {
    keys: ['Escape'],
    mouse: [],
    padButtons: [1],
    padAxes: [],
  },
  pause: {
    keys: ['Escape'],
    mouse: [],
    padButtons: [9],
    padAxes: [],
  },
  jump: {
    keys: ['Space'],
    mouse: [],
    padButtons: [0],
    padAxes: [],
  },
  attack: {
    keys: ['KeyJ'],
    mouse: [0],
    padButtons: [2],
    padAxes: [],
  },
  dash: {
    keys: ['ShiftLeft', 'ShiftRight', 'KeyL'],
    mouse: [],
    padButtons: [1, 5],
    padAxes: [],
  },
  grapple: {
    keys: ['KeyK'],
    mouse: [2],
    padButtons: [7, 4],
    padAxes: [],
  },
  respawn: {
    keys: ['KeyR'],
    mouse: [],
    padButtons: [],
    padAxes: [],
  },
  debugToggle: {
    keys: ['F1', 'Backquote'],
    mouse: [],
    padButtons: [],
    padAxes: [],
  },
};
