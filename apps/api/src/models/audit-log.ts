import { Schema, model } from 'mongoose';

export const AUDIT_ACTIONS = [
  'doctor.create',
  'doctor.update',
  'doctor.invite',
  'doctor.join', // the doctor used the invite and chose a password
  'doctor.deactivate',
  'doctor.activate',
  'appointment.cancel',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// Who did what, to which record, when and from where. Only ids: never a name, an email or a
// reason for a visit, so this collection can be kept for a long time (decision 064).
const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: Schema.Types.ObjectId, required: true },
    ip: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }, // an entry is written once, never edited
);

export const AuditLog = model('AuditLog', auditLogSchema);
