import { describe, expect, it } from 'vitest';
import type { SchoolEvent } from '@usms/shared';
import { addMonths, agenda, monthRange, timeRange } from './agenda';

const ev = (id: string, startDate: string, over: Partial<SchoolEvent> = {}): SchoolEvent => ({
  id,
  source: 'event',
  title: id,
  description: null,
  location: null,
  category: 'other',
  audience: 'everyone',
  audienceSections: [],
  startDate,
  endDate: startDate,
  startTime: null,
  endTime: null,
  updatedAt: '2026-11-01T00:00:00Z',
  ...over,
});

describe('agenda', () => {
  it('groups by day: holidays, then all-day events, then by time', () => {
    const days = agenda({
      from: '2026-12-01',
      to: '2026-12-31',
      holidays: [
        {
          id: 'h',
          title: 'Holiday',
          startDate: '2026-12-05',
          endDate: '2026-12-05',
          type: 'other',
        },
      ],
      events: [
        ev('late', '2026-12-05', { startTime: '14:00' }),
        ev('early', '2026-12-05', { startTime: '09:00' }),
        ev('allday', '2026-12-05'),
        ev('other', '2026-12-02'),
      ],
    });
    expect(days.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-05']);
    expect(days[1]!.items.map((i) => i.title)).toEqual(['Holiday', 'allday', 'early', 'late']);
  });

  it('puts an item that began before the range on the first day', () => {
    const days = agenda({
      from: '2026-12-01',
      to: '2026-12-31',
      holidays: [],
      events: [ev('trip', '2026-11-29', { endDate: '2026-12-02' })],
    });
    expect(days).toEqual([
      { date: '2026-12-01', items: [expect.objectContaining({ id: 'trip' })] },
    ]);
  });
});

describe('helpers', () => {
  it('formats times and months', () => {
    expect(timeRange({ startTime: '09:30', endTime: '12:00' })).toBe('9:30 – 12:00');
    expect(timeRange({ startTime: '09:30', endTime: null })).toBe('From 9:30');
    expect(timeRange({ startTime: null, endTime: null })).toBeNull();
    expect(monthRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
});
