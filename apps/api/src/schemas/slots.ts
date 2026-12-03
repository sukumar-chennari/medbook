import { z } from 'zod';
import { CLOCK_PATTERN, parseClinicDate, parseClock } from '../lib/clinic-time';

const clock = z
  .string()
  .regex(CLOCK_PATTERN, 'Use HH:mm on the hour or half hour, for example 10:00 or 10:30');

const availabilityWindow = z
  .object({
    dayOfWeek: z
      .number()
      .int()
      .min(0)
      .max(6)
      .meta({ description: '0 = Sunday, 1 = Monday ... 6 = Saturday', example: 1 }),
    startTime: clock.meta({ description: 'Indian time, 24 hour clock', example: '10:00' }),
    endTime: clock.meta({
      description: 'Indian time. The last slot must end by this time',
      example: '13:00',
    }),
  })
  .refine((w) => parseClock(w.startTime) < parseClock(w.endTime), {
    message: 'endTime must be after startTime',
    path: ['endTime'],
  });

// The doctor's whole regular week, replacing whatever was there before.
export const availabilitySchema = z.object({
  // At most 3 windows per day over 7 days. An empty list means "not available at all".
  windows: z
    .array(availabilityWindow)
    .max(21)
    .superRefine((windows, ctx) => {
      // Two windows on the same day must not overlap, or the same time would be listed twice.
      windows.forEach((current, index) => {
        const overlapsEarlier = windows.some(
          (other, otherIndex) =>
            otherIndex < index &&
            other.dayOfWeek === current.dayOfWeek &&
            parseClock(current.startTime) < parseClock(other.endTime) &&
            parseClock(other.startTime) < parseClock(current.endTime),
        );
        if (overlapsEarlier) {
          ctx.addIssue({
            code: 'custom',
            message: 'This window overlaps another window on the same day',
            path: [index, 'startTime'],
          });
        }
      });
    }),
});

export type AvailabilityInput = z.infer<typeof availabilitySchema>;

// Query string for GET /doctors/:id/slots, for example ?from=2026-12-07&to=2026-12-10
// Dates are clinic (Indian) calendar dates. A fake date like 2026-02-30 is rejected.
const clinicDate = z
  .string()
  .refine((text) => parseClinicDate(text) !== null, 'Use a real date as YYYY-MM-DD');

export const slotQuerySchema = z.object({
  from: clinicDate
    .optional()
    .meta({ description: 'First day, default today', example: '2026-12-07' }),
  to: clinicDate
    .optional()
    .meta({ description: 'Last day (included), default 6 days after from', example: '2026-12-13' }),
});

export type SlotQueryInput = z.infer<typeof slotQuerySchema>;
