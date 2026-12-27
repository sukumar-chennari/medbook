import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { buildOpenApiSpec } from './docs/openapi';
import type { RateLimits } from './config/rate-limits';
import type { Logger } from './lib/logger';
import type { Mailer } from './lib/mailer';
import type { RateLimitStore } from './lib/rate-limit-store';
import type { ReminderPlanner } from './jobs/reminders';
import type { Doorbell } from './live/doorbell';
import { errorHandler } from './middleware/error-handler';
import { rateLimit } from './middleware/rate-limit';
import { createAdminRouter } from './routes/admin';
import { createAppointmentsRouter } from './routes/appointments';
import { createAuthRouter } from './routes/auth';
import { createDoctorsRouter } from './routes/doctors';
import { healthRouter, type HealthChecks } from './routes/health';
import { createNotificationsRouter } from './routes/notifications';
import type { AuthConfig } from './services/token.service';

export interface AppDeps {
  logger: Logger;
  corsOrigin: string;
  healthChecks: HealthChecks;
  auth: AuthConfig;
  rateLimitStore: RateLimitStore;
  rateLimits: RateLimits;
  mailer: Mailer;
  reminders: ReminderPlanner;
  doorbell: Doorbell;
  // How many proxies (like Nginx) sit between the internet and this app. 0 = none.
  trustProxyHops?: number;
}

// The app is built from "ingredients" passed in. Tests hand in fake ones,
// so they run without a real database.
export function createApp({
  logger,
  corsOrigin,
  healthChecks,
  auth,
  rateLimitStore,
  rateLimits,
  mailer,
  reminders,
  doorbell,
  trustProxyHops = 0,
}: AppDeps): Express {
  const app = express();

  // Needed so req.ip is the real visitor and not the proxy. Set it to the EXACT number of
  // proxies in front of us: too low means everyone shares the proxy's IP (one bad visitor
  // blocks everybody); too high or "true" lets an attacker fake their IP with a header and
  // dodge the limiter.
  if (trustProxyHops > 0) app.set('trust proxy', trustProxyHops);

  // Safe default security headers. "Only HTTPS from now on" is for our own address: helmet would also
  // say it for every subdomain, and we do not know what will run there.
  app.use(helmet({ strictTransportSecurity: { includeSubDomains: false } }));
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/health' }, // keep health-check noise out
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser()); // fills req.cookies

  // API documentation. /openapi.json is the machine-readable spec; /docs is the Swagger page.
  const spec = buildOpenApiSpec(auth.publicPath);
  app.get('/openapi.json', (_req, res) => void res.json(spec));
  app.use(
    '/docs',
    // Helmet's default policy adds "upgrade-insecure-requests", which makes some browsers
    // try https:// for the page's own files and fail on http://localhost. Only the docs
    // page drops that one directive; every other route keeps helmet's full defaults.
    helmet.contentSecurityPolicy({
      useDefaults: true,
      directives: { 'upgrade-insecure-requests': null },
    }),
    swaggerUi.serve,
    swaggerUi.setup(spec, { customSiteTitle: 'MedBook API docs' }),
  );

  app.use('/health', healthRouter(healthChecks));
  const limiter = (name: keyof RateLimits) =>
    rateLimit({ store: rateLimitStore, name, ...rateLimits[name] });
  app.use('/doctors', createDoctorsRouter(auth, limiter('search')));
  app.use('/appointments', createAppointmentsRouter(auth, { reminders, doorbell }));
  app.use('/notifications', createNotificationsRouter(auth));
  app.use('/admin', createAdminRouter(auth, { mailer, doorbell, webUrl: corsOrigin }));
  app.use(
    '/auth',
    createAuthRouter(auth, {
      register: limiter('register'),
      login: limiter('login'),
      refresh: limiter('refresh'),
      invite: limiter('invite'),
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  app.use(errorHandler); // must be last

  return app;
}
