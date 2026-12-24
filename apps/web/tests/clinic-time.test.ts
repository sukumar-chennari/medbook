import { describe, expect, it } from 'vitest';
import { addDays, clinicDateOf, daysAway, formatTime, shortDay } from '../src/lib/clinic-time';

describe('clinic time', () => {
  it('runs on a computer that is not in India, or these tests prove nothing', () => {
    expect(new Date('2026-12-24T12:00:00Z').getHours()).toBe(7); // New York
  });

  it('shows Indian time', () => {
    expect(formatTime('2026-12-24T05:30:00Z')).toBe('11:00 am');
  });

  it('starts a new day at midnight in India, not at midnight UTC', () => {
    expect(clinicDateOf('2026-12-24T18:29:00Z')).toBe('2026-12-24'); // 11:59 pm
    expect(clinicDateOf('2026-12-24T18:30:00Z')).toBe('2026-12-25'); // 12:00 am
  });

  it('counts days across the end of a year', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it.each([
    ['2026-12-24', 'Today', 'today'],
    ['2026-12-25', 'Tomorrow', 'tomorrow'],
    ['2026-12-28', 'Mon', 'in 4 days'],
    ['2027-01-04', '4 Jan', 'in 11 days'],
  ])('names %s "%s" and "%s"', (date, short, away) => {
    expect(shortDay(date)).toBe(short);
    expect(daysAway(date)).toBe(away);
  });
});
