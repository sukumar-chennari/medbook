import { describe, expect, it } from 'vitest';
import { minutesUntil, timeAgo } from '../src/lib/relative-time';

const at = (day: number, clock: string) => `2026-12-${day}T${clock}:00+05:30`;
const now = new Date(at(24, '09:00'));

describe('timeAgo', () => {
  it.each([
    [at(24, '09:00'), 'just now'],
    [at(24, '08:59'), '1 minute ago'],
    [at(24, '08:01'), '59 minutes ago'],
    [at(24, '08:00'), '1 hour ago'],
    [at(24, '00:00'), '9 hours ago'],
    [at(23, '23:59'), 'yesterday'],
    [at(23, '00:00'), 'yesterday'],
    [at(22, '23:59'), '2 days ago'],
  ])('%s is %s', (moment, text) => expect(timeAgo(moment, now)).toBe(text));

  it('counts minutes across midnight', () =>
    expect(timeAgo(at(23, '23:50'), new Date(at(24, '00:10')))).toBe('20 minutes ago'));

  it('says "just now" when the clock of the server is a little ahead', () =>
    expect(timeAgo(at(24, '09:01'), now)).toBe('just now'));
});

describe('minutesUntil', () => {
  it.each([
    [at(24, '10:00'), 'in 60 minutes'],
    [at(24, '09:01'), 'in 1 minute'],
    [at(24, '09:00'), 'now'],
    [at(24, '08:50'), 'now'],
  ])('%s is %s', (moment, text) => expect(minutesUntil(moment, now)).toBe(text));
});
