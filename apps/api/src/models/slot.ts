import { Schema, model } from 'mongoose';

// free    = anyone can book it
// booked  = a patient has it (step 2d)
// blocked = the doctor took it off the market (for example to run a long consultation)
export const SLOT_STATUSES = ['free', 'booked', 'blocked'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

// One slot = one bookable 30 minute box in one doctor's calendar.
const slotSchema = new Schema(
  {
    // The doctor's USER id (decision 035).
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Stored in UTC. Display in Indian time is the client's job (see lib/clinic-time.ts).
    start: { type: Date, required: true },
    end: {
      type: Date,
      required: true,
      validate: {
        validator(this: { start: Date }, end: Date) {
          return end > this.start;
        },
        message: 'end must be after start',
      },
    },
    status: { type: String, enum: SLOT_STATUSES, required: true, default: 'free' },
  },
  { timestamps: true },
);

// THE important line of this file. The database itself refuses a second slot for the same
// doctor at the same start time, even if two requests create it in the same instant.
// It also makes "look up a doctor's slots between two times" fast, because the index is
// sorted by doctor first, then by time.
slotSchema.index({ doctorId: 1, start: 1 }, { unique: true });

export const Slot = model('Slot', slotSchema);
