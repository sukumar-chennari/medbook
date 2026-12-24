import { Schema, model } from 'mongoose';

// booked    = the patient holds the slot
// cancelled = the patient, the doctor or an admin gave the slot back (step 2e)
// completed = the visit happened
export const APPOINTMENT_STATUSES = ['booked', 'cancelled', 'completed'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

// One appointment = one patient holding one slot of one doctor.
const appointmentSchema = new Schema(
  {
    patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // The doctor's USER id (decision 035), copied from the slot.
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    slotId: { type: Schema.Types.ObjectId, ref: 'Slot', required: true },
    // A copy of the slot's times (UTC), so history and reminders do not need to look the slot up.
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    status: { type: String, enum: APPOINTMENT_STATUSES, required: true, default: 'booked' },
    // Free text from the patient. It can be private health information: never log it.
    reason: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true },
);

// Second safety net against double booking. The first one is the atomic slot update in
// services/appointment.service.ts. This index says: at most ONE appointment with status "booked"
// per slot, enforced by the database itself. It is "partial" so that a cancelled appointment does
// not block the next patient from booking the same slot again.
appointmentSchema.index(
  { slotId: 1 },
  { unique: true, partialFilterExpression: { status: 'booked' } },
);

// Lists ("my appointments", "my day") filter by person and sort by time, so index exactly that.
appointmentSchema.index({ patientId: 1, start: 1 });
appointmentSchema.index({ doctorId: 1, start: 1 });
// The admin's list is by time only, for everybody.
appointmentSchema.index({ start: 1 });

export const Appointment = model('Appointment', appointmentSchema);
