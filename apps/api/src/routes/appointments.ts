import { Router } from 'express';
import type { ReminderPlanner } from '../jobs/reminders';
import type { Doorbell } from '../live/doorbell';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/require-role';
import {
  appointmentIdSchema,
  appointmentListSchema,
  bookAppointmentSchema,
  rescheduleSchema,
} from '../schemas/appointments';
import {
  bookAppointment,
  cancelAppointment,
  listAppointments,
  rescheduleAppointment,
} from '../services/appointment.service';
import { notify } from '../services/notification.service';
import type { AuthConfig } from '../services/token.service';

// Everything here needs a login.
export function createAppointmentsRouter(
  auth: AuthConfig,
  { reminders, doorbell }: { reminders: ReminderPlanner; doorbell: Doorbell },
): Router {
  const router = Router();

  // GET /appointments?from=2026-12-22&to=2026-12-22&status=booked&page=1&limit=20
  // "My appointments" for a patient, "my day" for a doctor (decision 055). The page is always the
  // one of the person in the token; there is no id in the URL to change.
  router.get('/', authenticate(auth), requireRole('patient', 'doctor'), async (req, res) => {
    const query = appointmentListSchema.parse(req.query);
    const { id, role } = req.user!;
    res.json(await listAppointments({ id, role: role as 'patient' | 'doctor' }, query));
  });

  // POST /appointments   { "slotId": "...", "reason": "..." }
  // Booking is for patients only (decision 050). The patient is the person in the token, never an
  // id from the request body.
  router.post('/', authenticate(auth), requireRole('patient'), async (req, res) => {
    const { slotId, reason } = bookAppointmentSchema.parse(req.body);
    const appointment = await bookAppointment(req.user!.id, slotId, reason);
    await Promise.all([
      reminders.plan(appointment),
      notify({ log: req.log, doorbell }, 'booked', appointment.id), // tells the doctor
    ]);
    res.status(201).json({ appointment });
  });

  // POST /appointments/:id/cancel
  // The patient who booked it, or the doctor it is with, may cancel (decision 053). The service
  // checks the appointment really belongs to the person in the token. (Admins have their own
  // route in routes/admin.ts, which writes the audit log and never returns the reason.)
  router.post(
    '/:id/cancel',
    authenticate(auth),
    requireRole('patient', 'doctor'),
    async (req, res) => {
      const { id } = appointmentIdSchema.parse(req.params);
      const appointment = await cancelAppointment(req.user!, id);
      // Tells the other one of the two.
      const byDoctor = req.user!.role === 'doctor';
      await notify(
        { log: req.log, doorbell },
        byDoctor ? 'cancelledByDoctor' : 'cancelledByPatient',
        id,
      );
      res.json({ appointment });
    },
  );

  // POST /appointments/:id/reschedule   { "slotId": "..." }
  // Patients only (decision 054): move MY appointment to another slot of the same doctor.
  router.post('/:id/reschedule', authenticate(auth), requireRole('patient'), async (req, res) => {
    const { id } = appointmentIdSchema.parse(req.params);
    const { slotId } = rescheduleSchema.parse(req.body);
    const moved = await rescheduleAppointment(req.user!.id, id, slotId);
    // The old visit is cancelled, so its own reminders will find that out and stay silent.
    // And the doctor hears "moved" once, instead of one booking and one cancellation.
    await Promise.all([
      reminders.plan(moved.appointment),
      notify({ log: req.log, doorbell }, 'moved', moved.appointment.id, moved.cancelled.id),
    ]);
    res.json(moved);
  });

  return router;
}
