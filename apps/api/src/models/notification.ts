import { Schema, model } from 'mongoose';

// Who hears about what. You are only told about things somebody ELSE did, plus the reminders.
export const AUDIENCE = {
  booked: ['doctor'],
  moved: ['doctor'],
  cancelledByPatient: ['doctor'],
  cancelledByDoctor: ['patient'],
  cancelledByClinic: ['patient', 'doctor'],
  dayBefore: ['patient'],
  hourBefore: ['patient'],
} as const;
export type NotificationKind = keyof typeof AUDIENCE;
export const NOTIFICATION_KINDS = Object.keys(AUDIENCE) as NotificationKind[];

const KEEP_SECONDS = 90 * 24 * 60 * 60;

// One message behind the bell. Only ids: the names and times are looked up when somebody opens the
// panel, so nothing private is copied and nothing can be out of date (decision 073).
const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true }, // who it is for
    kind: { type: String, enum: NOTIFICATION_KINDS, required: true },
    appointmentId: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true },
    // Only for "moved": the visit before the move, to say "was Monday, 11:00 am".
    previousId: { type: Schema.Types.ObjectId, ref: 'Appointment' },
    readAt: { type: Date }, // missing = new
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A visit is booked, moved or cancelled once. So the same message can never be there twice, even
// if a reminder job runs again after a crash.
notificationSchema.index({ userId: 1, appointmentId: 1, kind: 1 }, { unique: true });
// "My newest messages", asked every minute by every open browser tab.
notificationSchema.index({ userId: 1, createdAt: -1 });
// MongoDB deletes a message by itself when it is this old.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });

export const Notification = model('Notification', notificationSchema);
