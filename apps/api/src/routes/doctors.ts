import { Router, type RequestHandler } from 'express';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/require-role';
import { doctorIdSchema, doctorSearchSchema } from '../schemas/doctors';
import { availabilitySchema, slotQuerySchema } from '../schemas/slots';
import { getDoctor, searchDoctors } from '../services/doctor.service';
import { getOwnAvailability, listFreeSlots, setAvailability } from '../services/slot.service';
import type { AuthConfig } from '../services/token.service';

const noLimit: RequestHandler = (_req, _res, next) => next();

// Browsing doctors and their free slots is public (like a clinic noticeboard).
// Changing a doctor's own availability needs a login as a doctor.
export function createDoctorsRouter(auth: AuthConfig, limiter: RequestHandler = noLimit): Router {
  const router = Router();
  const doctorOnly = [authenticate(auth), requireRole('doctor')];

  // GET /doctors?q=cardio&speciality=...&page=1&limit=20
  router.get('/', limiter, async (req, res) => {
    const query = doctorSearchSchema.parse(req.query);
    res.json(await searchDoctors(query));
  });

  // The doctor's OWN weekly availability. The doctor is always the person in the token, never an
  // id from the request, so a doctor can never change somebody else's calendar.
  // (These two routes have an extra path part, so they never clash with /:id below.)
  router.get('/me/availability', ...doctorOnly, async (req, res) => {
    res.json({ windows: await getOwnAvailability(req.user!.id) });
  });

  router.put('/me/availability', ...doctorOnly, async (req, res) => {
    const { windows } = availabilitySchema.parse(req.body);
    res.json(await setAvailability(req.user!.id, windows));
  });

  // GET /doctors/:id/slots?from=2026-12-07&to=2026-12-13
  router.get('/:id/slots', limiter, async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    const query = slotQuerySchema.parse(req.query);
    res.json(await listFreeSlots(id, query));
  });

  // GET /doctors/:id
  router.get('/:id', limiter, async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    res.json({ doctor: await getDoctor(id) });
  });

  return router;
}
