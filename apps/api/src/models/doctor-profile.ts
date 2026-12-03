import { Schema, model } from 'mongoose';
import { CLOCK_PATTERN } from '../lib/clinic-time';

// One working period in the doctor's regular week, in INDIAN time: "Mondays 10:00 to 13:00".
// Slots are made from these (see services/slot.service.ts).
const availabilityWindowSchema = new Schema(
  {
    dayOfWeek: {
      type: Number,
      required: true,
      min: 0, // 0 = Sunday ... 6 = Saturday
      max: 6,
      validate: { validator: Number.isInteger, message: 'dayOfWeek must be a whole number' },
    },
    // Only on the hour or half hour, because slots are 30 minutes long.
    startTime: { type: String, required: true, match: CLOCK_PATTERN },
    endTime: { type: String, required: true, match: CLOCK_PATTERN },
  },
  { _id: false },
);

// Extra details for users whose role is "doctor". The login account (email, password, role)
// stays in the users collection; this holds what patients see when they browse doctors.
const doctorProfileSchema = new Schema(
  {
    // One profile per doctor account. unique: true also makes the database refuse a second
    // profile for the same doctor, even if two requests arrive at the same moment.
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    // A COPY of the doctor's name, kept here on purpose, so searching and sorting doctors
    // needs only this one collection (see decision 036). Only an admin changes it.
    name: { type: String, required: true, trim: true, index: true },
    speciality: { type: String, required: true, trim: true, index: true },
    bio: { type: String, trim: true, maxlength: 1000, default: '' },
    // Whole rupees. A fee is money, so never a decimal number: 499.99 style values drift
    // because computers store decimals in binary. Whole numbers are exact.
    consultationFee: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'consultationFee must be a whole number' },
    },
    // The regular week. Empty means "not taking appointments".
    weeklyAvailability: { type: [availabilityWindowSchema], default: [] },
  },
  { timestamps: true },
);

export const DoctorProfile = model('DoctorProfile', doctorProfileSchema);
