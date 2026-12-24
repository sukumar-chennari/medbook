import { Schema, model } from 'mongoose';

export const USER_ROLES = ['patient', 'doctor', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    // unique: true creates a database index, so two users can never share an email,
    // even if two register requests arrive at the same moment.
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // select: false means normal queries do NOT return the hash.
    // Only login asks for it explicitly: User.findOne(...).select('+passwordHash')
    // The one account without a password is an invited doctor who has not chosen it yet.
    passwordHash: {
      type: String,
      select: false,
      required: function (this: { inviteExpiresAt?: Date | null }) {
        return !this.inviteExpiresAt;
      },
    },
    role: { type: String, enum: USER_ROLES, required: true, default: 'patient' },
    // The switch an admin turns off when a doctor leaves (decision 063).
    active: { type: Boolean, required: true, default: true },
    // Only while an invite is waiting (decision 062). Accepting it removes both fields.
    // Like refresh tokens, we keep a hash: a leaked database holds no working links.
    inviteTokenHash: { type: String, select: false, index: { unique: true, sparse: true } },
    inviteExpiresAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// "All doctors" is asked on every doctor search, and must not read through every patient.
userSchema.index({ role: 1 });

export const User = model('User', userSchema);
