import { describe, expect, it } from 'vitest';
import { contrast, HARDEST_SURFACES, LIGHT_SHADES, mixColours, type ThemeMode } from '@usms/shared';
import { LIGHT_SWATCHES, THEMES } from '@usms/ui';
import css from '../../../../packages/ui/src/styles/tokens.css?raw';

/** The hex tokens of the block that starts with this selector. */
const block = (selector: string): Record<string, string> => {
  const from = css.indexOf(`${selector} {`);
  const body = from < 0 ? '' : css.slice(from, css.indexOf('}', from));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
  );
};
const themes = [
  ...THEMES.filter((t) => t.mode).map((t) => ({
    ...t,
    mode: t.mode as ThemeMode,
    tokens: { ...block(`[data-theme='${t.mode}']`), ...block(`[data-palette='${t.key}']`) },
  })),
  // The other backgrounds a school's Light theme can have.
  ...LIGHT_SHADES.filter((l) => l !== 'soft').map((l) => ({
    key: l,
    label: `Light (${l})`,
    mode: 'light' as ThemeMode,
    swatch: LIGHT_SWATCHES[l],
    tokens: { ...block("[data-theme='light']"), ...block(`[data-light='${l}']`) },
  })),
];

describe('themes', () => {
  it.each(themes)('$label keeps text readable on every surface', ({ key, swatch, tokens }) => {
    if (key !== 'light' && key !== 'dark')
      expect(
        Object.keys({ ...block(`[data-palette='${key}']`), ...block(`[data-light='${key}']`) })
          .length,
      ).toBeGreaterThan(5);
    const c = (name: string) => tokens[name]!;
    const surfaces = ['--bg', '--surface-1', '--surface-2'].map(c);
    for (const s of [...surfaces, c('--surface-3')]) {
      expect(contrast(c('--text'), s)).toBeGreaterThanOrEqual(7);
      expect(contrast(c('--text-muted'), s), `muted on ${s}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const s of surfaces)
      for (const name of ['--brand-text', '--success', '--warning', '--danger', '--info'])
        expect(contrast(c(name), s), `${name} on ${s}`).toBeGreaterThanOrEqual(4.5);
    // Badges: text on a 10 % tint of itself, on a card.
    for (const name of ['--success', '--warning', '--danger', '--info'])
      expect(
        contrast(c(name), mixColours(c('--surface-1'), c(name), 0.1)),
        `${name} badge`,
      ).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c('--brand'), c('--on-brand'))).toBeGreaterThanOrEqual(4.5);
    expect(swatch).toEqual([c('--bg'), c('--surface-1'), c('--text')]);
  });

  it('no light theme uses plain white unless the school asks for it', () => {
    for (const { key, mode, swatch } of themes)
      if (mode === 'light' && key !== 'white') expect(swatch).not.toContain('#ffffff');
    expect(THEMES.find((t) => t.key === 'light')!.swatch).toEqual(LIGHT_SWATCHES.soft);
  });

  it('school colours are checked against the hardest surfaces any theme has', () => {
    for (const { mode, tokens, label } of themes) {
      const ink = mode === 'light' ? '#000000' : '#ffffff';
      const hardest = Math.min(...HARDEST_SURFACES[mode].map((s) => contrast(ink, s)));
      for (const name of ['--bg', '--surface-1', '--surface-2', '--surface-3'])
        expect(contrast(ink, tokens[name]!), `${label} ${name}`).toBeGreaterThanOrEqual(hardest);
    }
  });
});
