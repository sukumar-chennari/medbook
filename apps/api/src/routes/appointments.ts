import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/require-role';
import { bookAppointmentSchema } from '../schemas/appointments';
import { bookAppointment } from '../services/appointment.service';
import type { AuthConfig } from '../services/token.service';

// Everything here needs a login. Booking is for patients only (decision 050).
export function createAppointmentsRouter(auth: AuthConfig): Router {
  const router = Router();

  // POST /appointments   { "slotId": "...", "reason": "..." }
  // The patient is the person in the token, never an id from the request body.
  router.post('/', authenticate(auth), requireRole('patient'), async (req, res) => {
    const { slotId, reason } = bookAppointmentSchema.parse(req.body);
    const appointment = await bookAppointment(req.user!.id, slotId, reason);
    res.status(201).json({ appointment });
  });

  return router;
}
