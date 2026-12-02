import { Schema, model } from 'mongoose';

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
  },
  { timestamps: true },
);

export const DoctorProfile = model('DoctorProfile', doctorProfileSchema);
