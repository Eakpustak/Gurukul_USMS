import { z } from 'zod';

/** Parent app languages besides English; EakPustak switches them on per school (I18N.md). */
export const PARENT_LANGUAGES = ['hi', 'or'] as const;
export const ParentLanguageSchema = z.enum(PARENT_LANGUAGES);
export type ParentLanguage = z.infer<typeof ParentLanguageSchema>;
export const PARENT_LANGUAGE_LABEL: Record<ParentLanguage, string> = { hi: 'Hindi', or: 'Odia' };
