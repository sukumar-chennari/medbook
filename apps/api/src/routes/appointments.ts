import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/require-role';
import {
  appointmentIdSchema,
  bookAppointmentSchema,
  rescheduleSchema,
} from '../schemas/appointments';
import {
  bookAppointment,
  cancelAppointment,
  rescheduleAppointment,
} from '../services/appointment.service';
import type { AuthConfig } from '../services/token.service';

// Everything here needs a login.
export function createAppointmentsRouter(auth: AuthConfig): Router {
  const router = Router();

  // POST /appointments   { "slotId": "...", "reason": "..." }
  // Booking is for patients only (decision 050). The patient is the person in the token, never an
  // id from the request body.
  router.post('/', authenticate(auth), requireRole('patient'), async (req, res) => {
    const { slotId, reason } = bookAppointmentSchema.parse(req.body);
    const appointment = await bookAppointment(req.user!.id, slotId, reason);
    res.status(201).json({ appointment });
  });

  // POST /appointments/:id/cancel
  // The patient who booked it, or the doctor it is with, may cancel (decision 053). The service
  // checks the appointment really belongs to the person in the token.
  router.post(
    '/:id/cancel',
    authenticate(auth),
    requireRole('patient', 'doctor'),
    async (req, res) => {
      const { id } = appointmentIdSchema.parse(req.params);
      const { id: userId, role } = req.user!;
      // requireRole above guarantees the role is one of these two.
      const appointment = await cancelAppointment(
        { id: userId, role: role as 'patient' | 'doctor' },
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
    res.json(await rescheduleAppointment(req.user!.id, id, slotId));
  });

  return router;
}
