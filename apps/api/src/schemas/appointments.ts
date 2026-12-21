import { z } from 'zod';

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
