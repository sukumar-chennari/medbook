import { z } from 'zod';

// Every setting our two programs need, with its type. If one is missing or wrong,
// the program refuses to start (fail fast) instead of crashing later in a confusing way.

// What the API and the worker both need.
const sharedSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  MONGO_URI: z.string().min(1),
  REDIS_URL: z.string().min(1),
  // The address of the web app: the only one the browser may call us from, and the start of
  // every link in an email.
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  // The mail server, login included: smtp://user:password@host:587
  SMTP_URL: z.string().min(1),
  // Who the emails come from: MedBook <no-reply@example.com>
  MAIL_FROM: z.string().min(1).default('MedBook <no-reply@example.com>'),
});

const apiSchema = sharedSchema.extend({
  PORT: z.coerce.number().int().positive().default(4000),
  // The secret that signs access tokens (at least 32 characters).
  // If someone learns it they can forge tokens, so it never goes in git.
  JWT_ACCESS_SECRET: z.string().min(32),
  // Access token: short life, so a stolen one stops working quickly.
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  // Refresh token: long life, used only to get a new access token.
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  // How many proxies (Nginx...) stand in front of the API. 0 on a laptop, 1 behind Nginx.
  // Must be exact: it decides which IP address the rate limiter blames.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  // Where visitors find the API under the web address: nothing on a laptop, /api on the live site,
  // where the web app and the API share one address. Nginx cuts it off again, so our routes stay
  // the same. Only the login cookie and the API docs have to know it.
  PUBLIC_PATH: z
    .string()
    .regex(/^(\/[\w-]+)*$/, 'must be empty or look like /api')
    .default(''),
});

export type Env = z.infer<typeof apiSchema>;
export type WorkerEnv = z.infer<typeof sharedSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return check(apiSchema, source);
}

// The worker never sees the secret that signs tokens, because it does not need it.
export function loadWorkerEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  return check(sharedSchema, source);
}

function check<T>(schema: z.ZodType<T>, source: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(source);
  if (!result.success) {
    // prettifyError lists the variable names and problems, never the values.
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
