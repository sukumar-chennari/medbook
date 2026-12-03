import { clinicDateOf } from '../src/lib/clinic-time';
import { planSlots, type AvailabilityWindow } from '../src/services/slot.service';

// 2026-12-07 is a Monday. 03:00 UTC is 08:30 in India.
const mondayMorning = new Date('2026-12-07T03:00:00Z');

const weekdays = [1, 2, 3, 4, 5];
const tenToOne: AvailabilityWindow[] = weekdays.map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '10:00',
  endTime: '13:00',
}));

// "10:00 to 13:00" in India is 6 slots: 10:00, 10:30, 11:00, 11:30, 12:00, 12:30.
describe('planSlots', () => {
  it('makes 6 slots a day, on weekdays only, for 28 days (120 slots)', () => {
    const slots = planSlots(tenToOne, mondayMorning, 28);

    expect(slots).toHaveLength(120); // 20 weekdays x 6
    for (const slot of slots) {
      const day = clinicDateOf(slot.start).dayOfWeek;
      expect(day).toBeGreaterThanOrEqual(1);
      expect(day).toBeLessThanOrEqual(5);
    }
  });

  it('converts Indian time to UTC correctly', () => {
    const slots = planSlots(tenToOne, mondayMorning, 1);

    expect(slots).toHaveLength(6);
    expect(slots[0].start.toISOString()).toBe('2026-12-07T04:30:00.000Z'); // 10:00 IST
    expect(slots[0].end.toISOString()).toBe('2026-12-07T05:00:00.000Z');
    expect(slots[5].start.toISOString()).toBe('2026-12-07T07:00:00.000Z'); // 12:30 IST
    expect(slots[5].end.toISOString()).toBe('2026-12-07T07:30:00.000Z'); // ends at 13:00 IST
  });

  it('makes every slot exactly 30 minutes, in order, with no repeated start', () => {
    const slots = planSlots(tenToOne, mondayMorning, 28);

    for (const slot of slots) expect(slot.end.getTime() - slot.start.getTime()).toBe(30 * 60_000);
    const starts = slots.map((s) => s.start.getTime());
    expect(new Set(starts).size).toBe(starts.length);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it('never makes a slot that has already started', () => {
    const lateMorning = new Date('2026-12-07T06:00:00Z'); // 11:30 IST on Monday

    const slots = planSlots(tenToOne, lateMorning, 1);

    // 10:00, 10:30, 11:00 are past, and 11:30 starts exactly now (also skipped).
    expect(slots.map((s) => s.start.toISOString())).toEqual([
      '2026-12-07T06:30:00.000Z', // 12:00 IST
      '2026-12-07T07:00:00.000Z', // 12:30 IST
    ]);
  });

  it('uses the INDIAN date, not the UTC date (Sunday evening UTC is already Monday)', () => {
    const sundayEveningUtc = new Date('2026-12-06T19:00:00Z'); // 00:30 Monday in India

    const mondaySlots = planSlots(tenToOne, sundayEveningUtc, 1);
    const sundayOnly = planSlots(
      [{ dayOfWeek: 0, startTime: '10:00', endTime: '13:00' }],
      sundayEveningUtc,
      1,
    );

    expect(mondaySlots).toHaveLength(6); // today (in India) is Monday, so Monday slots exist
    expect(sundayOnly).toHaveLength(0); // and there are no Sunday slots left
  });

  it('only makes slots that fit completely inside the window', () => {
    const window = (startTime: string, endTime: string) => [{ dayOfWeek: 1, startTime, endTime }];

    expect(planSlots(window('10:00', '10:30'), mondayMorning, 1)).toHaveLength(1);
    expect(planSlots(window('10:00', '11:30'), mondayMorning, 1)).toHaveLength(3);
    expect(planSlots(window('10:00', '10:00'), mondayMorning, 1)).toHaveLength(0);
  });

  it('handles several windows on one day (a morning and an afternoon)', () => {
    const split: AvailabilityWindow[] = [
      { dayOfWeek: 1, startTime: '10:00', endTime: '11:00' },
      { dayOfWeek: 1, startTime: '14:00', endTime: '15:00' },
    ];

    const slots = planSlots(split, mondayMorning, 1);

    expect(slots.map((s) => s.start.toISOString())).toEqual([
      '2026-12-07T04:30:00.000Z', // 10:00
      '2026-12-07T05:00:00.000Z', // 10:30
      '2026-12-07T08:30:00.000Z', // 14:00
      '2026-12-07T09:00:00.000Z', // 14:30
    ]);
  });

  it('makes nothing for an empty week or zero days', () => {
    expect(planSlots([], mondayMorning, 28)).toEqual([]);
    expect(planSlots(tenToOne, mondayMorning, 0)).toEqual([]);
  });

  it('gives the same answer for the same input (it is a pure function)', () => {
    expect(planSlots(tenToOne, mondayMorning, 28)).toEqual(planSlots(tenToOne, mondayMorning, 28));
  });
});
