import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/require-role';
import { markReadSchema } from '../schemas/notifications';
import { listNotifications, markRead } from '../services/notification.service';
import type { AuthConfig } from '../services/token.service';

// The bell. Always the messages of the person in the token; there is no way to name somebody else.
// Admins have none, because no message is for them.
export function createNotificationsRouter(auth: AuthConfig): Router {
  const router = Router();
  router.use(authenticate(auth), requireRole('patient', 'doctor'));

  router.get('/', async (req, res) => {
    const { id, role } = req.user!;
    res.json(await listNotifications({ id, role: role as 'patient' | 'doctor' }));
  });

  // POST /notifications/read   { "ids": ["...", "..."] }
  router.post('/read', async (req, res) => {
    await markRead(req.user!.id, markReadSchema.parse(req.body).ids);
    res.status(204).end();
  });

  return router;
}
