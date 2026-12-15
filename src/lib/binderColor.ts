/** Per-set binder shell colors — presets plus any custom #rrggbb. */

export const DEFAULT_BINDER_HEX = '#20283a';

export type BinderColorPreset = {
  id: string;
  label: string;
  /** null = app default (clears the stored field). */
  color: string | null;
};

/** Realistic binder plastics / cloth — not neon UI accents. */
export const BINDER_COLOR_PRESETS: readonly BinderColorPreset[] = [
  { id: 'default', label: 'Default', color: null },
  { id: 'black', label: 'Black', color: '#1a1a1e' },
  { id: 'navy', label: 'Navy', color: '#1e2a4a' },
  { id: 'red', label: 'Red', color: '#8b1e24' },
  { id: 'blue', label: 'Blue', color: '#1e4a8b' },
  { id: 'green', label: 'Green', color: '#1e5c3a' },
  { id: 'purple', label: 'Purple', color: '#4a1e6b' },
  { id: 'pink', label: 'Pink', color: '#b84a7a' },
  { id: 'white', label: 'White / Silver', color: '#c5c9d2' },
  { id: 'brown', label: 'Brown', color: '#5c3d2e' },
  { id: 'orange', label: 'Orange', color: '#a8541e' },
  { id: 'teal', label: 'Teal', color: '#1a6b6b' },
  { id: 'gray', label: 'Gray', color: '#5a5f6a' },
];

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Normalize user/custom input to #rrggbb, or null if invalid. */
export function normalizeBinderColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!HEX_RE.test(s)) return undefined;
  const body = s.slice(1);
  if (body.length === 3) {
    return `#${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`.toLowerCase();
  }
  return `#${body.toLowerCase()}`;
}

export function parseHex(hex: string): { r: number; g: number; b: number } {
  const n = normalizeBinderColor(hex) ?? DEFAULT_BINDER_HEX;
  const v = n.slice(1);
  return {
    r: parseInt(v.slice(0, 2), 16),
    g: parseInt(v.slice(2, 4), 16),
    b: parseInt(v.slice(4, 6), 16),
  };
}

function srgbToLin(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance 0–1. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  return 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
}

export type BinderTone = 'light' | 'dark';

export function binderTone(hex: string): BinderTone {
  return relativeLuminance(hex) > 0.45 ? 'light' : 'dark';
}

/** Readable ink on the binder shell (pager, empty state, cover titles). */
export function contrastingInk(hex: string): string {
  return binderTone(hex) === 'light' ? '#1b2233' : '#eef2fa';
}

export function mutedInk(hex: string): string {
  return binderTone(hex) === 'light' ? '#4a5468' : '#a8b0c4';
}

function clampByte(n: number) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((x) => clampByte(x).toString(16).padStart(2, '0')).join('')}`;
}

/** Mix toward white (amount 0–1). */
export function lighten(hex: string, amount: number): string {
  const { r, g, b } = parseHex(hex);
  return toHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
}

/** Mix toward black (amount 0–1). */
export function darken(hex: string, amount: number): string {
  const { r, g, b } = parseHex(hex);
  return toHex(r * (1 - amount), g * (1 - amount), b * (1 - amount));
}

export type BinderShellVars = {
  /** CSS custom properties for `.binder-wrap`. */
  style: {
    '--binder': string;
    '--binder-ink': string;
    '--binder-ink-muted': string;
    '--binder-cover-from': string;
    '--binder-cover-to': string;
    '--binder-accent': string;
  };
  tone: BinderTone;
  hex: string;
};

/** CSS variables when a set has a chosen binder color (or default for preview). */
export function binderShellVars(color: string | null | undefined): BinderShellVars | null {
  const hex = normalizeBinderColor(color ?? undefined);
  if (!hex) return null;
  const tone = binderTone(hex);
  const ink = contrastingInk(hex);
  const muted = mutedInk(hex);
  return {
    hex,
    tone,
    style: {
      '--binder': hex,
      '--binder-ink': ink,
      '--binder-ink-muted': muted,
      '--binder-cover-from': lighten(hex, tone === 'light' ? 0.08 : 0.14),
      '--binder-cover-to': darken(hex, tone === 'light' ? 0.12 : 0.18),
      '--binder-accent': hex,
    },
  };
}

/** Accent-only vars for library tiles / headers (no shell override). */
export function binderAccentStyle(color: string | null | undefined): Record<string, string> | undefined {
  const hex = normalizeBinderColor(color ?? undefined);
  if (!hex) return undefined;
  return { '--binder-accent': hex };
}
