import { z } from 'zod';

// Query string rules for GET /doctors, e.g.  /doctors?q=cardio&page=2
// Everything arrives as text, so numbers are converted (coerce) and then range-checked.
// Because every field must be a plain string or number, an attacker cannot smuggle a
// MongoDB operator object (like {"$ne": ""}) into the database query.
export const doctorSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .meta({ description: 'Matches part of the doctor name OR speciality', example: 'cardio' }),
  speciality: z.string().trim().min(1).max(100).optional().meta({
    description: 'Only doctors whose speciality contains this text',
    example: 'Pediatrics',
  }),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  // Capped at 50 so nobody can ask for a million rows in one request.
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type DoctorSearchInput = z.infer<typeof doctorSearchSchema>;

// A MongoDB id is 24 hexadecimal characters. Checking it first means a garbage id gets a
// clean 400 instead of crashing inside the database driver.
export const doctorIdSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid doctor id'),
});
