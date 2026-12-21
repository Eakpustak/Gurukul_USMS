import { describe, expect, it } from 'vitest';
import {
  contrast,
  HARDEST_SURFACES,
  mixColours,
  SCHOOL_COLOUR_PRESETS,
  isLightShade,
  isSchoolColours,
  schoolColourTokens,
  type ThemeMode,
} from './school-colours.js';
import { LightShadeSchema, SchoolColoursSchema } from './schemas/school-colours.js';

const awkward = ['#ffffff', '#000000', '#ffff00', '#00ff00', '#0000ff', '#808080', '#ff0000'];
const all = [
  ...SCHOOL_COLOUR_PRESETS.map((p) => p.colours),
  ...awkward.map((c) => ({ primary: c, secondary: c, tertiary: c })),
];

describe('school colours', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it.each(['light', 'dark'] as ThemeMode[])('any colour stays readable in a %s theme', (mode) => {
    for (const colours of all) {
      const t = schoolColourTokens(colours, mode);
      const why = `${JSON.stringify(colours)} ${mode}`;
      expect(contrast(t['--brand']!, t['--on-brand']!), why).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--brand-hover']!, t['--on-brand']!), why).toBeGreaterThanOrEqual(4.5);
      for (const s of HARDEST_SURFACES[mode]) {
        expect(contrast(t['--brand']!, s), why).toBeGreaterThanOrEqual(3);
        expect(contrast(t['--card-accent']!, s), why).toBeGreaterThanOrEqual(3);
        for (const k of ['--brand-text', '--nav-active-text', '--card-icon'])
          expect(contrast(t[k]!, s), `${why} ${k}`).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(t['--brand-text']!, mixColours(s, t['--brand']!, 0.15)),
          why,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('leaves a colour that already works as it is', () => {
    expect(schoolColourTokens(SCHOOL_COLOUR_PRESETS[0]!.colours, 'light')['--brand']).toBe(
      '#1d4ed8',
    );
  });

  it('takes only full hex colours', () => {
    const ok = { primary: '#0A72EF', secondary: '#112233', tertiary: '#445566' };
    expect(SchoolColoursSchema.parse(ok).primary).toBe('#0a72ef');
    for (const bad of ['red', '#fff', '#0a72ef;}', 'url(x)'])
      expect(SchoolColoursSchema.safeParse({ ...ok, primary: bad }).success).toBe(false);
  });
});

describe('plain checks agree with the schemas (UX-022: no zod on the first page)', () => {
  const colours = [
    { primary: '#1d4ed8', secondary: '#0e7490', tertiary: '#d97706' },
    { primary: '#1D4ED8', secondary: '#0e7490', tertiary: '#d97706' },
    { primary: '#1d4ed8', secondary: '#0e7490' },
    { primary: 'blue', secondary: '#0e7490', tertiary: '#d97706' },
    null,
    'x',
  ];
  it('school colours', () => {
    // Upper case is lowered by the schema; a remembered value was stored after it, so lower only.
    expect(colours.map(isSchoolColours)).toEqual([true, false, false, false, false, false]);
    expect(SchoolColoursSchema.safeParse(colours[0]).success).toBe(true);
    for (const c of colours.slice(2)) expect(SchoolColoursSchema.safeParse(c).success).toBe(false);
  });
  it('light shade', () => {
    for (const v of ['soft', 'dim', 'warm', 'white', 'grey', null, 3])
      expect(isLightShade(v)).toBe(LightShadeSchema.safeParse(v).success);
  });
});
