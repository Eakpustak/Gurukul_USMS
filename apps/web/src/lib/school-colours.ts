import {
  isLightShade,
  isSchoolColours,
  schoolColourTokens,
  type LightShade,
  type SchoolColours,
} from '@usms/shared';
import type { ThemeColours } from '@usms/ui';

/** Kept on the device so the sign-in page and the first paint already have the school's colours. */
const KEY = 'usms.school-colours';

export const themeColours = (c: SchoolColours | null): ThemeColours | null =>
  c ? { dark: schoolColourTokens(c, 'dark'), light: schoolColourTokens(c, 'light') } : null;

export function rememberedColours(): ThemeColours | null {
  try {
    // Plain check, not the zod schema: this runs on first paint (UX-022).
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return isSchoolColours(saved) ? themeColours(saved) : null;
  } catch {
    return null;
  }
}

export function rememberColours(c: SchoolColours | null) {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

const LIGHT_KEY = 'usms.school-light';

export function rememberedLight(): LightShade {
  try {
    const saved = localStorage.getItem(LIGHT_KEY);
    return isLightShade(saved) ? saved : 'soft';
  } catch {
    return 'soft';
  }
}

export function rememberLight(shade: LightShade) {
  try {
    localStorage.setItem(LIGHT_KEY, shade);
  } catch {
    /* private mode */
  }
}
