/** Logical actions shared by menus and gameplay. */
export const ACTIONS = [
  'moveLeft',
  'moveRight',
  'moveUp',
  'moveDown',
  'confirm',
  'back',
  // Stage-level system action: Esc or gamepad Start. Kept separate from `back`
  // so gamepad B can be the in-game dash button without leaving the stage.
  'pause',
  'jump',
  'attack',
  'dash',
  'grapple',
  'respawn',
  'debugToggle',
] as const;

export type Action = (typeof ACTIONS)[number];

export type ActionState = Record<Action, boolean>;
