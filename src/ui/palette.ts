/** Shared pixel-art palette: mossy post-apocalyptic ruins with amber/cyan accents. */
export const palette = {
  ink: 0x070d0f,
  night: 0x0b181b,
  deep: 0x0f2224,
  mossDark: 0x1c3b2c,
  moss: 0x3c6b45,
  mossLight: 0x7da85e,
  leaf: 0xa9c97a,
  rust: 0x9c5636,
  rustDark: 0x6b3a28,
  amber: 0xffc857,
  amberDim: 0xb98b3a,
  cyan: 0x74e0cf,
  paper: 0xe9e4d0,
  paperDim: 0x9fb0a5,
  paperMuted: 0x677c73,
  danger: 0xe0604f,
} as const;

/** Convert a 0xRRGGBB color to a CSS string for Phaser Text styles. */
export function css(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
