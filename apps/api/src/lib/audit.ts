import type { Request } from 'express';
import { AuditLog, type AuditAction } from '../models/audit-log';
import { clientIp } from './client-ip';

// Writes one line in the audit log. Call it AFTER the work succeeded, so the log never claims
// something that did not happen.
//
// If the line cannot be saved, the work is already done. Answering "error" would make the admin
// try again, so we shout in the server log instead and let the request succeed.
export async function audit(
  req: Request,
  actorId: string,
  action: AuditAction,
  resourceId: string,
): Promise<void> {
  try {
    await AuditLog.create({
      actorId,
      action,
      resourceType: action.split('.')[0], // "doctor.create" -> "doctor"
      resourceId,
      ip: clientIp(req),
    });
  } catch (err) {
    req.log.error({ err, actorId, action, resourceId }, 'audit log entry could not be saved');
  }
}
