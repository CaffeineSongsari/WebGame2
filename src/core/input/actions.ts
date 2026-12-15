/** Logical actions shared by menus and (from M1) gameplay. */
export const ACTIONS = [
  'moveLeft',
  'moveRight',
  'moveUp',
  'moveDown',
  'confirm',
  'back',
  'jump',
  'attack',
  'dash',
  'grapple',
] as const;

export type Action = (typeof ACTIONS)[number];

export type ActionState = Record<Action, boolean>;
