import { Router, type RequestHandler } from 'express';
import { doctorIdSchema, doctorSearchSchema } from '../schemas/doctors';
import { getDoctor, searchDoctors } from '../services/doctor.service';

const noLimit: RequestHandler = (_req, _res, next) => next();

// Browsing doctors is public (no login needed), like looking at a clinic's noticeboard.
// It only shows what the clinic wants public: name, speciality, bio and fee.
export function createDoctorsRouter(limiter: RequestHandler = noLimit): Router {
  const router = Router();

  // GET /doctors?q=cardio&speciality=...&page=1&limit=20
  router.get('/', limiter, async (req, res) => {
    const query = doctorSearchSchema.parse(req.query);
    res.json(await searchDoctors(query));
  });

  // GET /doctors/:id
  router.get('/:id', limiter, async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    res.json({ doctor: await getDoctor(id) });
  });

  return router;
}
