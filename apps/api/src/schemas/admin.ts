import { z } from 'zod';
import { DOCTOR_STATUSES } from '../services/doctor-status';
import { appointmentListSchema } from './appointments';
import { emailField, nameField } from './auth';
import { doctorSearchSchema } from './doctors';

const speciality = z.string().trim().min(1, 'Speciality is required').max(100).meta({
  example: 'Cardiology',
});
const bio = z.string().trim().max(1000).meta({
  description: 'A few words patients see on the doctor page',
  example: 'Heart health and blood pressure.',
});
const consultationFee = z
  .number()
  .int('Use whole rupees')
  .min(0)
  .max(100_000)
  .meta({ description: 'In whole rupees', example: 800 });

// Body of POST /admin/doctors. No password here: the doctor chooses it with the invite link.
export const createDoctorSchema = z.object({
  name: nameField,
  email: emailField,
  speciality,
  bio: bio.default(''),
  consultationFee,
});
export type CreateDoctorInput = z.infer<typeof createDoctorSchema>;

// Body of PATCH /admin/doctors/:id: only the fields to change. The email is the login, so it cannot
// be changed here. (`bio` must not have a default in this one: a missing bio means "leave it", and
// a default would quietly erase it.)
export const updateDoctorSchema = z
  .object({ name: nameField, speciality, bio, consultationFee })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, 'Send at least one field to change');
export type UpdateDoctorInput = z.infer<typeof updateDoctorSchema>;

// Query string of GET /admin/doctors.
export const adminDoctorListSchema = doctorSearchSchema.extend({
  status: z.enum(DOCTOR_STATUSES).optional(),
});
export type AdminDoctorListInput = z.infer<typeof adminDoctorListSchema>;

// Query string of GET /admin/appointments: the normal filters, plus one doctor.
export const adminAppointmentListSchema = appointmentListSchema.extend({
  doctorId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, 'Invalid doctor id')
    .optional(),
});
export type AdminAppointmentListInput = z.infer<typeof adminAppointmentListSchema>;
