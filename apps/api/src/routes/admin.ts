import { Router } from 'express';
import { audit } from '../lib/audit';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/require-role';
import {
  adminAppointmentListSchema,
  adminDoctorListSchema,
  createDoctorSchema,
  updateDoctorSchema,
} from '../schemas/admin';
import { appointmentIdSchema } from '../schemas/appointments';
import { doctorIdSchema } from '../schemas/doctors';
import {
  createDoctor,
  getDoctorForAdmin,
  getStats,
  listDoctors,
  renewInvite,
  setDoctorActive,
  updateDoctor,
} from '../services/admin.service';
import { cancelAsAdmin, listAllAppointments } from '../services/appointment.service';
import type { AuthConfig } from '../services/token.service';

// Everything the clinic's admin does. Each change writes one line in the audit log.
export function createAdminRouter(auth: AuthConfig): Router {
  const router = Router();

  // The guards stand at the door of the whole router, not on each route, so a route added later
  // cannot be left open by accident.
  router.use(authenticate(auth), requireRole('admin'));

  // GET /admin/stats
  router.get('/stats', async (_req, res) => {
    res.json(await getStats());
  });

  // GET /admin/doctors?q=rao&status=invited&page=1&limit=20
  router.get('/doctors', async (req, res) => {
    res.json(await listDoctors(adminDoctorListSchema.parse(req.query)));
  });

  // POST /admin/doctors   { name, email, speciality, bio, consultationFee }
  // The answer holds the invite token. It is shown this one time only.
  router.post('/doctors', async (req, res) => {
    const created = await createDoctor(createDoctorSchema.parse(req.body));
    await audit(req, req.user!.id, 'doctor.create', created.doctor.id);
    res.status(201).json(created);
  });

  router.get('/doctors/:id', async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    res.json({ doctor: await getDoctorForAdmin(id) });
  });

  router.patch('/doctors/:id', async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    const doctor = await updateDoctor(id, updateDoctorSchema.parse(req.body));
    await audit(req, req.user!.id, 'doctor.update', id);
    res.json({ doctor });
  });

  // A new invite link. The old one stops working.
  router.post('/doctors/:id/invite', async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    const renewed = await renewInvite(id);
    await audit(req, req.user!.id, 'doctor.invite', id);
    res.json(renewed);
  });

  router.post('/doctors/:id/deactivate', async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    const doctor = await setDoctorActive(id, false);
    await audit(req, req.user!.id, 'doctor.deactivate', id);
    res.json({ doctor });
  });

  router.post('/doctors/:id/activate', async (req, res) => {
    const { id } = doctorIdSchema.parse(req.params);
    const doctor = await setDoctorActive(id, true);
    await audit(req, req.user!.id, 'doctor.activate', id);
    res.json({ doctor });
  });

  // GET /admin/appointments?doctorId=...&from=2026-12-24&to=2026-12-24&status=booked
  router.get('/appointments', async (req, res) => {
    res.json(await listAllAppointments(adminAppointmentListSchema.parse(req.query)));
  });

  router.post('/appointments/:id/cancel', async (req, res) => {
    const { id } = appointmentIdSchema.parse(req.params);
    const appointment = await cancelAsAdmin(req.user!.id, id);
    await audit(req, req.user!.id, 'appointment.cancel', id);
    res.json({ appointment });
  });

  return router;
}
