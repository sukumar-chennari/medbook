import { z } from 'zod';
import { parseClinicDate } from '../lib/clinic-time';
import { APPOINTMENT_STATUSES } from '../models/appointment';

// Body of POST /appointments.
// The patient is NOT in here on purpose: it always comes from the access token, so nobody can
// book on behalf of somebody else.
export const bookAppointmentSchema = z.object({
  // A MongoDB id is 24 hexadecimal characters. A garbage id gets a clean 400, not a database crash.
  slotId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, 'Invalid slot id')
    .meta({ description: 'The `id` of a free slot from GET /doctors/{id}/slots' }),
  reason: z.string().trim().max(500).default('').meta({
    description: 'Why the patient wants to see the doctor (optional, at most 500 characters)',
    example: 'Chest discomfort when climbing stairs',
  }),
});

export type BookAppointmentInput = z.infer<typeof bookAppointmentSchema>;

// The id in the path of /appointments/:id/... (24 hexadecimal characters).
export const appointmentIdSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid appointment id'),
});

// Body of POST /appointments/:id/reschedule. Only the new slot: the patient comes from the token,
// the reason is carried over from the old appointment.
export const rescheduleSchema = z.object({
  slotId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, 'Invalid slot id')
    .meta({ description: 'The `id` of a free slot of the SAME doctor' }),
});

// Query string for GET /appointments, for example ?from=2026-12-22&to=2026-12-22&status=booked
// Dates are clinic (Indian) calendar dates, like in the slots list. A fake date is rejected.
const clinicDate = z
  .string()
  .refine((text) => parseClinicDate(text) !== null, 'Use a real date as YYYY-MM-DD');

export const appointmentListSchema = z.object({
  status: z
    .enum(APPOINTMENT_STATUSES)
    .optional()
    .meta({ description: 'Only appointments with this status (default: all statuses)' }),
  from: clinicDate
    .optional()
    .meta({ description: 'First day included, default today', example: '2026-12-22' }),
  to: clinicDate.optional().meta({
    description: 'Last day included. Default: no end date. At most 366 days after `from`',
    example: '2026-12-28',
  }),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type AppointmentListInput = z.infer<typeof appointmentListSchema>;
