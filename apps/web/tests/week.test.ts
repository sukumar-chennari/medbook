import { describe, expect, it } from 'vitest';
import type { AvailabilityWindow } from '../src/features/availability/api';
import { copyDay, daysToFill, problemWith } from '../src/features/availability/week';

const MON = 1;
const TUE = 2;
const FRI = 5;

const hours = (dayOfWeek: number, startTime: string, endTime: string): AvailabilityWindow => ({
  dayOfWeek,
  startTime,
  endTime,
});
const same = (window: AvailabilityWindow) => window;

describe('copyDay', () => {
  it('gives other days every block of the day, and leaves the rest alone', () => {
    const week = [hours(MON, '10:00', '13:00'), hours(MON, '16:00', '19:00')];
    expect(copyDay(week, MON, [TUE], same)).toEqual([
      ...week,
      hours(TUE, '10:00', '13:00'),
      hours(TUE, '16:00', '19:00'),
    ]);
  });

  it('replaces what a day had, so the result never overlaps', () => {
    const week = [hours(MON, '10:00', '13:00'), hours(FRI, '12:00', '15:00')];
    const result = copyDay(week, MON, [FRI], same);
    expect(result).toEqual([hours(MON, '10:00', '13:00'), hours(FRI, '10:00', '13:00')]);
    expect(result.map((w) => problemWith(w, result))).toEqual([null, null]);
  });
});

describe('daysToFill', () => {
  it('offers the days without hours, but never Sunday', () => {
    expect(daysToFill([hours(MON, '10:00', '13:00'), hours(FRI, '10:00', '13:00')])).toEqual([
      2, 3, 4, 6,
    ]);
  });
});

describe('problemWith', () => {
  it('finds a block that ends before it starts', () => {
    const block = hours(MON, '13:00', '10:00');
    expect(problemWith(block, [block])).toMatch(/end must be after/);
  });

  it('finds an overlap on the same day only', () => {
    const block = hours(MON, '10:00', '13:00');
    expect(problemWith(block, [block, hours(MON, '12:30', '15:00')])).toMatch(/overlaps/);
    expect(problemWith(block, [block, hours(TUE, '12:30', '15:00')])).toBeNull();
    expect(problemWith(block, [block, hours(MON, '13:00', '15:00')])).toBeNull(); // back to back
  });
});
