import {
  addClinicDays,
  CLOCK_PATTERN,
  clinicDateOf,
  clinicTimeToUtc,
  daysBetween,
  formatClinicDate,
  parseClinicDate,
  parseClock,
} from '../src/lib/clinic-time';

// 2026-12-07 is a Monday.
const monday = { year: 2026, month: 11, day: 7, dayOfWeek: 1 };

describe('clinicDateOf: which calendar date is it in India right now?', () => {
  it('can differ from the UTC date: Sunday evening in UTC is already Monday in India', () => {
    const sundayEveningUtc = new Date('2026-12-06T19:00:00Z'); // 00:30 Monday in India

    expect(sundayEveningUtc.getUTCDay()).toBe(0); // UTC says Sunday
    expect(clinicDateOf(sundayEveningUtc)).toEqual(monday); // India says Monday the 7th
  });

  it('flips to the next day exactly at 18:30 UTC (midnight in India)', () => {
    expect(clinicDateOf(new Date('2026-12-06T18:29:59Z'))).toMatchObject({ day: 6, dayOfWeek: 0 });
    expect(clinicDateOf(new Date('2026-12-06T18:30:00Z'))).toMatchObject({ day: 7, dayOfWeek: 1 });
  });
});

describe('clinicTimeToUtc: "10:00 in India" as an exact UTC moment', () => {
  it('subtracts 5 hours 30 minutes', () => {
    expect(clinicTimeToUtc(monday, parseClock('10:00')).toISOString()).toBe(
      '2026-12-07T04:30:00.000Z',
    );
    expect(clinicTimeToUtc(monday, parseClock('10:30')).toISOString()).toBe(
      '2026-12-07T05:00:00.000Z',
    );
  });

  it('puts midnight in India on the previous UTC day', () => {
    expect(clinicTimeToUtc(monday, 0).toISOString()).toBe('2026-12-06T18:30:00.000Z');
  });

  it('is the opposite of clinicDateOf', () => {
    const moment = clinicTimeToUtc(monday, parseClock('23:30'));

    expect(clinicDateOf(moment)).toEqual(monday);
  });

  it('uses the same offset in summer (India has no daylight saving)', () => {
    const wednesday = parseClinicDate('2026-07-01')!;

    expect(clinicTimeToUtc(wednesday, parseClock('10:00')).toISOString()).toBe(
      '2026-07-01T04:30:00.000Z',
    );
  });
});

describe('addClinicDays', () => {
  it('rolls over months and years and keeps the weekday right', () => {
    const newYear = addClinicDays(parseClinicDate('2026-12-30')!, 3);

    expect(formatClinicDate(newYear)).toBe('2027-01-02');
    expect(newYear.dayOfWeek).toBe(6); // Saturday
  });

  it('moves backwards too', () => {
    expect(formatClinicDate(addClinicDays(monday, -7))).toBe('2026-11-30');
  });
});

describe('parseClinicDate', () => {
  it('reads a real date', () => {
    expect(parseClinicDate('2026-12-07')).toEqual(monday);
    expect(parseClinicDate('2028-02-29')).not.toBeNull(); // 2028 is a leap year
  });

  it.each([
    '2026-02-30',
    '2027-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-12-32',
    '2026-1-1',
    '2026-12-07T00:00',
    '',
    'tomorrow',
  ])('rejects "%s" instead of quietly turning it into another date', (text) => {
    expect(parseClinicDate(text)).toBeNull();
  });
});

describe('small helpers', () => {
  it('parseClock turns a clock time into minutes after midnight', () => {
    expect(parseClock('00:00')).toBe(0);
    expect(parseClock('10:30')).toBe(630);
    expect(parseClock('23:30')).toBe(1410);
  });

  it('daysBetween counts whole days, including across a year end', () => {
    expect(daysBetween(monday, addClinicDays(monday, 6))).toBe(6);
    expect(daysBetween(addClinicDays(monday, 6), monday)).toBe(-6);
    expect(daysBetween(parseClinicDate('2026-12-30')!, parseClinicDate('2027-01-02')!)).toBe(3);
  });

  it('CLOCK_PATTERN accepts only the hour and half hour', () => {
    for (const ok of ['00:00', '10:30', '23:30']) expect(CLOCK_PATTERN.test(ok)).toBe(true);
    for (const bad of ['10:15', '24:00', '9:00', '10:00:00', '1000', '10:60']) {
      expect(CLOCK_PATTERN.test(bad)).toBe(false);
    }
  });
});
