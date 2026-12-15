import { ACTIONS, type Action, type ActionState } from './actions';
import { DEFAULT_BINDINGS, type ActionBinding } from './bindings';

export interface GamepadButtonLike {
  pressed: boolean;
  value?: number;
}

export interface GamepadLike {
  buttons: readonly GamepadButtonLike[];
  axes: readonly number[];
}

export type GamepadProvider = () => readonly (GamepadLike | null | undefined)[];

export interface InputServiceOptions {
  bindings?: Record<Action, ActionBinding>;
  deadzone?: number;
  /** Call preventDefault on bound keys/buttons (blocks page scroll on Space/arrows). */
  preventDefault?: boolean;
  getGamepads?: GamepadProvider;
}

function createEmptyState(): ActionState {
  return Object.fromEntries(ACTIONS.map((action) => [action, false])) as ActionState;
}

function defaultGetGamepads(): readonly (GamepadLike | null | undefined)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  return navigator.getGamepads();
}

/**
 * Frame-based input abstraction for keyboard + mouse + gamepad.
 *
 * The owner calls beginFrame() once before scene updates and endFrame() once
 * after them (main.ts hooks Phaser's PRE_STEP / POST_STEP). During the frame,
 * isDown / wasPressed / wasReleased are valid for every logical action.
 * Hard-coded bindings can later be swapped for player-defined ones.
 */
export class InputService {
  private readonly bindings: Record<Action, ActionBinding>;
  private readonly deadzone: number;
  private readonly preventDefault: boolean;
  private readonly getGamepads: GamepadProvider;
  private readonly boundKeys: Set<string>;
  private readonly boundMouseButtons: Set<number>;

  private readonly keysDown = new Set<string>();
  private readonly mouseDown = new Set<number>();
  // A tap can start and end between two frames. Down events are latched until
  // the next beginFrame() so quick presses are never dropped.
  private readonly latchedKeys = new Set<string>();
  private readonly latchedMouseButtons = new Set<number>();
  private attached = false;

  private current: ActionState = createEmptyState();
  private readonly pressed = new Set<Action>();
  private readonly released = new Set<Action>();
  /** Gamepad snapshot sampled in the most recent beginFrame(). */
  private pad: GamepadLike | null = null;

  constructor(
    private readonly target: EventTarget = window,
    options: InputServiceOptions = {},
  ) {
    this.bindings = options.bindings ?? DEFAULT_BINDINGS;
    this.deadzone = options.deadzone ?? 0.4;
    this.preventDefault = options.preventDefault ?? true;
    this.getGamepads = options.getGamepads ?? defaultGetGamepads;
    this.boundKeys = new Set(Object.values(this.bindings).flatMap((binding) => binding.keys));
    this.boundMouseButtons = new Set(
      Object.values(this.bindings).flatMap((binding) => binding.mouse),
    );
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.target.addEventListener('keydown', this.onKeyDown);
    this.target.addEventListener('keyup', this.onKeyUp);
    this.target.addEventListener('mousedown', this.onMouseDown);
    this.target.addEventListener('mouseup', this.onMouseUp);
    this.target.addEventListener('contextmenu', this.onContextMenu);
    this.target.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('mousedown', this.onMouseDown);
    this.target.removeEventListener('mouseup', this.onMouseUp);
    this.target.removeEventListener('contextmenu', this.onContextMenu);
    this.target.removeEventListener('blur', this.onBlur);
  }

  /** Sample all devices and compute press/release edges for this frame. */
  beginFrame(): void {
    const pad = this.readPrimaryGamepad();
    this.pad = pad;
    const previous = this.current;
    const next = createEmptyState();
    for (const action of ACTIONS) {
      next[action] = this.computeDown(action, pad);
    }
    this.current = next;
    this.latchedKeys.clear();
    this.latchedMouseButtons.clear();
    this.pressed.clear();
    this.released.clear();
    for (const action of ACTIONS) {
      if (next[action] && !previous[action]) this.pressed.add(action);
      if (!next[action] && previous[action]) this.released.add(action);
    }
  }

  /** Clear edges once every scene has updated for this frame. */
  endFrame(): void {
    this.pressed.clear();
    this.released.clear();
  }

  isDown(action: Action): boolean {
    return this.current[action];
  }

  wasPressed(action: Action): boolean {
    return this.pressed.has(action);
  }

  wasReleased(action: Action): boolean {
    return this.released.has(action);
  }

  /**
   * Analog stick vector with radial deadzone and rescaling, sampled on the
   * last beginFrame(). Returns zero when no gamepad is connected.
   * Left stick: axes 0/1. Right stick: axes 2/3 (standard mapping).
   */
  getStick(which: 'left' | 'right'): { x: number; y: number } {
    const pad = this.pad;
    if (!pad) return { x: 0, y: 0 };
    const offset = which === 'left' ? 0 : 2;
    const x = pad.axes[offset] ?? 0;
    const y = pad.axes[offset + 1] ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 };
    const magnitude = Math.hypot(x, y);
    if (magnitude < this.deadzone) return { x: 0, y: 0 };
    const scaled = Math.min(1, (magnitude - this.deadzone) / (1 - this.deadzone));
    return { x: (x / magnitude) * scaled, y: (y / magnitude) * scaled };
  }

  /** Swallow a press edge so later handlers in the same frame ignore it. */
  consume(action: Action): void {
    this.pressed.delete(action);
    this.released.delete(action);
  }

  /** Test/debug helper: simulate a gamepad disconnect + key release. */
  resetDevices(): void {
    this.keysDown.clear();
    this.mouseDown.clear();
    this.latchedKeys.clear();
    this.latchedMouseButtons.clear();
  }

  private computeDown(action: Action, pad: GamepadLike | null): boolean {
    const binding = this.bindings[action];
    for (const code of binding.keys) {
      if (this.keysDown.has(code) || this.latchedKeys.has(code)) return true;
    }
    for (const button of binding.mouse) {
      if (this.mouseDown.has(button) || this.latchedMouseButtons.has(button)) return true;
    }
    if (pad) {
      for (const buttonIndex of binding.padButtons) {
        if (pad.buttons[buttonIndex]?.pressed) return true;
      }
      for (const axisBinding of binding.padAxes) {
        const value = pad.axes[axisBinding.axis] ?? 0;
        if (axisBinding.direction < 0 ? value <= -this.deadzone : value >= this.deadzone) {
          return true;
        }
      }
    }
    return false;
  }

  private readPrimaryGamepad(): GamepadLike | null {
    let pads: readonly (GamepadLike | null | undefined)[];
    try {
      pads = this.getGamepads();
    } catch {
      return null;
    }
    for (const pad of pads) {
      if (pad) return pad;
    }
    return null;
  }

  private readonly onKeyDown = (event: Event): void => {
    if (!(event instanceof Object) || !('code' in event)) return;
    const keyboardEvent = event as KeyboardEvent;
    const code = keyboardEvent.code;
    if (!this.boundKeys.has(code)) return;
    if (this.preventDefault) keyboardEvent.preventDefault();
    if (keyboardEvent.repeat) return;
    this.keysDown.add(code);
    this.latchedKeys.add(code);
  };

  private readonly onKeyUp = (event: Event): void => {
    if (!(event instanceof Object) || !('code' in event)) return;
    this.keysDown.delete((event as KeyboardEvent).code);
  };

  private readonly onMouseDown = (event: Event): void => {
    if (!(event instanceof Object) || !('button' in event)) return;
    const mouseEvent = event as MouseEvent;
    if (!this.boundMouseButtons.has(mouseEvent.button)) return;
    if (this.preventDefault) mouseEvent.preventDefault();
    this.mouseDown.add(mouseEvent.button);
    this.latchedMouseButtons.add(mouseEvent.button);
  };

  private readonly onMouseUp = (event: Event): void => {
    if (!(event instanceof Object) || !('button' in event)) return;
    this.mouseDown.delete((event as MouseEvent).button);
  };

  private readonly onContextMenu = (event: Event): void => {
    // Right click is the mouse grapple button, so suppress the browser menu.
    if (this.boundMouseButtons.has(2)) event.preventDefault();
  };

  private readonly onBlur = (): void => {
    this.resetDevices();
  };
}
