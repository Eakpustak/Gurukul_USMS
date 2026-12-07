import { describe, expect, it } from 'vitest';
import { GstinSchema, gstinCheckChar, isGstin } from './schemas/gst.js';

describe('GSTIN', () => {
  it('accepts a published sample and works out its check character', () => {
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V');
    expect(isGstin('27AAPFU0939F1ZV')).toBe(true);
  });
  it('refuses a wrong check character, an unknown state and a bad shape', () => {
    expect(isGstin('27AAPFU0939F1ZX')).toBe(false);
    const first = '99AAPFU0939F1Z';
    expect(isGstin(first + gstinCheckChar(first))).toBe(false);
    expect(isGstin('27AAPFU0939F1V')).toBe(false);
  });
  it('upper-cases and trims what was typed', () => {
    expect(GstinSchema.parse(' 27aapfu0939f1zv ')).toBe('27AAPFU0939F1ZV');
  });
});
