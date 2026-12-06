import { describe, expect, it } from 'vitest';
import {
  BellScheduleInputSchema,
  SAMPLE_BELL_SCHEDULE,
  fromMinutes,
  toMinutes,
  weekdaysLabel,
} from './index.js';

describe('timetable: bell schedules (slice 1)', () => {
  it('weekday labels run consecutive days together', () => {
    expect(weekdaysLabel([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(weekdaysLabel([6])).toBe('Sat');
    expect(weekdaysLabel([1, 2])).toBe('Mon, Tue');
    expect(weekdaysLabel([5, 1, 3, 6, 7])).toBe('Mon, Wed, Fri–Sun');
    expect(weekdaysLabel([])).toBe('');
  });

  it('times round-trip', () => {
    expect(toMinutes('08:40')).toBe(520);
    expect(fromMinutes(520)).toBe('08:40');
    expect(fromMinutes(0)).toBe('00:00');
  });

  it('the sample is valid', () => {
    expect(BellScheduleInputSchema.safeParse(SAMPLE_BELL_SCHEDULE).success).toBe(true);
  });

  it('a break may touch the period before; overlaps and repeats are caught', () => {
    const r = BellScheduleInputSchema.safeParse({
      name: 'X',
      plans: [
        {
          weekdays: [1, 1],
          periods: [
            { name: 'P1', start: '08:00', end: '08:40' },
            { name: 'P1', start: '08:39', end: '09:00' },
          ],
        },
      ],
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path.join('.')).sort()).toEqual([
      'name',
      'plans.0.periods.1.name',
      'plans.0.periods.1.start',
      'plans.0.weekdays',
    ]);
  });
});
