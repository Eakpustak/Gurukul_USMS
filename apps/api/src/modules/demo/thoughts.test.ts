import { describe, expect, it } from 'vitest';
import { THOUGHTS, thoughtFor } from './services/thoughts.js';

describe('thoughtFor', () => {
  it('is stable across an IST day and changes the next day', () => {
    const morning = thoughtFor(new Date('2026-11-22T00:45:00+05:30'));
    const night = thoughtFor(new Date('2026-11-22T23:30:00+05:30'));
    const tomorrow = thoughtFor(new Date('2026-11-23T00:10:00+05:30'));
    expect(morning).toBe(night);
    expect(tomorrow).not.toBe(morning);
    expect(THOUGHTS).toContain(tomorrow);
  });
});
