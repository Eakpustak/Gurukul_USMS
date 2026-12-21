import { z } from 'zod';
import { HEX_COLOUR, LIGHT_SHADES } from '../school-colours.js';

/** Schemas for a school's colours (ADR-028) and light shade (ADR-029); plain checks in ../school-colours.ts. */
export const HexColourSchema = z.string().toLowerCase().regex(HEX_COLOUR, 'A colour like #0a72ef');
export const SchoolColoursSchema = z.object({
  primary: HexColourSchema,
  secondary: HexColourSchema,
  tertiary: HexColourSchema,
});
export const LightShadeSchema = z.enum(LIGHT_SHADES);
