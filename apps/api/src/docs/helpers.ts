import { z } from 'zod';

// Small building blocks for the OpenAPI document (openapi.ts and admin.ts).

export type Json = Record<string, unknown>;

export const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });
export const jsonBody = (schema: Json): Json => ({ content: { 'application/json': { schema } } });

// Zod turns the schema into JSON Schema. The email format is lost through .pipe(), so put it back.
export function fromZod(schema: z.ZodType): Json {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }) as Json;
  const properties = json.properties as Record<string, Json> | undefined;
  if (properties?.email) properties.email.format = 'email';
  return json;
}

// One reusable way to describe an error response, with example codes.
export function errorResponse(
  description: string,
  examples: Record<string, [string, string]>,
): Json {
  return {
    description,
    content: {
      'application/json': {
        schema: ref('ErrorResponse'),
        examples: Object.fromEntries(
          Object.entries(examples).map(([name, [code, message]]) => [
            name,
            { value: { error: { code, message } } },
          ]),
        ),
      },
    },
  };
}

export const validationError: Json = {
  description: 'The input is invalid. `details` names each wrong field (never its value).',
  content: {
    'application/json': {
      schema: ref('ErrorResponse'),
      example: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid input',
          details: [{ field: 'password', message: 'Password must be at least 8 characters' }],
        },
      },
    },
  },
};

export const refreshCookieHeader: Json = {
  'Set-Cookie': {
    description:
      'Sets `refresh_token`: httpOnly, SameSite=Strict, Path=/auth (Secure in production). ' +
      'The browser stores it and sends it back to /auth/refresh and /auth/logout by itself.',
    schema: { type: 'string' },
  },
};

// The "slow down" answer, shared by every rate-limited endpoint. `rule` says what the limit is.
export function rateLimited(rule: string): Json {
  return {
    description: `Too many requests from this IP address. Limit: ${rule}. Wait \`Retry-After\` seconds.`,
    headers: {
      'Retry-After': {
        description: 'Seconds until you may try again',
        schema: { type: 'integer' },
      },
      'RateLimit-Limit': {
        description: 'Requests allowed per window',
        schema: { type: 'integer' },
      },
      'RateLimit-Remaining': {
        description: 'Requests left in this window',
        schema: { type: 'integer' },
      },
      'RateLimit-Reset': {
        description: 'Seconds until the window resets',
        schema: { type: 'integer' },
      },
    },
    content: {
      'application/json': {
        schema: ref('ErrorResponse'),
        example: {
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in 42 seconds' },
        },
      },
    },
  };
}

// The two answers every admin route can give before it does anything.
export const adminOnly: Json = {
  '401': errorResponse('Missing, invalid or expired token', {
    noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
  }),
  '403': errorResponse('Logged in, but not as an admin', {
    forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
  }),
};

export const idParameter = (description: string): Json => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
  example: '65f1c0a8e4b0a1b2c3d4e5f6',
});

export const pageParameters = (what: string): Json[] => [
  {
    name: 'page',
    in: 'query',
    description: 'Page number, starting at 1',
    schema: { type: 'integer', minimum: 1, default: 1 },
  },
  {
    name: 'limit',
    in: 'query',
    description: `${what} per page`,
    schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
  },
];
