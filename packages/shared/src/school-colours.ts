/**
 * A school's own colours (ADR-028), chosen by EakPustak in the console. Any colour may be chosen:
 * the shades on screen are worked out here so text and controls always pass WCAG AA.
 *   primary:   buttons, links, focus, switches
 *   secondary: the selected page in the menu
 *   tertiary:  cards on the dashboard and the parent home
 * Green, amber and red keep their meaning and are never changed.
 *
 * No zod here: the web shell reads remembered colours on first paint, and zod would add 26 kB to
 * the first page (UX-022). The schemas are in schemas/school-colours.ts.
 */
export interface SchoolColours {
  primary: string;
  secondary: string;
  tertiary: string;
}

/** `#0a72ef`: six hex digits, lower case. */
export const HEX_COLOUR = /^#[0-9a-f]{6}$/;

export const isSchoolColours = (v: unknown): v is SchoolColours =>
  !!v &&
  typeof v === 'object' &&
  (['primary', 'secondary', 'tertiary'] as const).every((k) => {
    const c = (v as Record<string, unknown>)[k];
    return typeof c === 'string' && HEX_COLOUR.test(c);
  });

/**
 * The background of the Light theme at a school (ADR-029). `soft` is the default: plain white is
 * too bright for many people. The shades are in packages/ui tokens.css (`data-light`).
 */
export const LIGHT_SHADES = ['soft', 'dim', 'warm', 'white'] as const;
export type LightShade = (typeof LIGHT_SHADES)[number];

export const isLightShade = (v: unknown): v is LightShade =>
  (LIGHT_SHADES as readonly unknown[]).includes(v);

export const SCHOOL_COLOUR_PRESETS: ReadonlyArray<{ name: string; colours: SchoolColours }> = [
  {
    name: 'Royal blue',
    colours: { primary: '#1d4ed8', secondary: '#0e7490', tertiary: '#d97706' },
  },
  { name: 'Maroon', colours: { primary: '#9f1239', secondary: '#7c2d12', tertiary: '#ca8a04' } },
  {
    name: 'Forest green',
    colours: { primary: '#15803d', secondary: '#0f766e', tertiary: '#ca8a04' },
  },
  { name: 'Teal', colours: { primary: '#0f766e', secondary: '#1d4ed8', tertiary: '#ea580c' } },
  { name: 'Purple', colours: { primary: '#7e22ce', secondary: '#4338ca', tertiary: '#db2777' } },
  { name: 'Saffron', colours: { primary: '#c2410c', secondary: '#1e3a8a', tertiary: '#15803d' } },
];

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** `share` of b mixed into a (0–1). */
export const mixColours = (a: string, b: string, share: number): string => {
  const [x, y] = [rgb(a), rgb(b)];
  return hex(x.map((v, i) => v + (y[i]! - v) * share) as Rgb);
};
const luminance = (c: string) => {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast ratio, 1–21. */
export const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

export type ThemeMode = 'light' | 'dark';
const WHITE = '#ffffff';
const INK = '#0a0a0a';
/** The least helpful card and page shades of every theme in tokens.css (checked by a test). */
export const HARDEST_SURFACES: Record<ThemeMode, readonly string[]> = {
  light: ['#ffffff', '#cacfd5'],
  dark: ['#000000', '#343a44'],
};

/** The nearest shade of `colour` that reaches `ratio` on every background given by `on`. */
function readable(colour: string, mode: ThemeMode, ratio: number, on: (c: string) => string[]) {
  const towards = mode === 'light' ? '#000000' : WHITE;
  for (let share = 0; share < 1; share += 0.02) {
    const c = mixColours(colour, towards, share);
    if (on(c).every((b) => contrast(c, b) >= ratio)) return c;
  }
  return towards;
}

/** CSS variables (packages/ui tokens.css) for a school's colours in a light or dark theme. */
export function schoolColourTokens(
  colours: SchoolColours,
  mode: ThemeMode,
): Record<string, string> {
  const surfaces = [...HARDEST_SURFACES[mode]];
  const control = (c: string) => readable(c, mode, 3, () => surfaces);
  // Text also sits on a 15 % tint of its own colour (badges, the selected page).
  const text = (c: string) => {
    const base = control(c);
    return readable(c, mode, 4.5, () => [
      ...surfaces,
      ...surfaces.map((s) => mixColours(s, base, 0.15)),
    ]);
  };
  const brand = control(colours.primary);
  const onBrand = contrast(brand, WHITE) >= contrast(brand, INK) ? WHITE : INK;
  return {
    '--brand': brand,
    '--brand-hover': mixColours(brand, onBrand === WHITE ? '#000000' : WHITE, 0.14),
    '--brand-text': text(colours.primary),
    '--on-brand': onBrand,
    '--nav-active': `color-mix(in srgb, ${control(colours.secondary)} 15%, var(--surface-1))`,
    '--nav-active-text': text(colours.secondary),
    '--card-accent': control(colours.tertiary),
    '--card-accent-width': '3px',
    '--card-icon': text(colours.tertiary),
  };
}
