import { z } from 'zod';
import { APPOINTMENT_STATUSES } from '../models/appointment';
import { USER_ROLES } from '../models/user';
import { bookAppointmentSchema, rescheduleSchema } from '../schemas/appointments';
import { loginSchema, registerSchema } from '../schemas/auth';
import { availabilitySchema } from '../schemas/slots';

// The OpenAPI document: a machine-readable description of every endpoint.
// Swagger UI turns it into the page at /docs, and later the AI agent can read it too.
//
// The request bodies are generated from the same Zod schemas the API validates with,
// so the docs cannot say "8 characters" while the code says 10.
// Everything else (paths, responses) is written by hand below. A test checks that
// every real route is listed here, so a new endpoint without docs fails CI.

type Json = Record<string, unknown>;

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });
const jsonBody = (schema: Json): Json => ({ content: { 'application/json': { schema } } });

// Zod turns the schema into JSON Schema. The email format is lost through .pipe(), so put it back.
function fromZod(schema: z.ZodType): Json {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }) as Json;
  const properties = json.properties as Record<string, Json> | undefined;
  if (properties?.email) properties.email.format = 'email';
  return json;
}

// One reusable way to describe an error response, with example codes.
function errorResponse(description: string, examples: Record<string, [string, string]>): Json {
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

const validationError: Json = {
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

const refreshCookieHeader: Json = {
  'Set-Cookie': {
    description:
      'Sets `refresh_token`: httpOnly, SameSite=Strict, Path=/auth (Secure in production). ' +
      'The browser stores it and sends it back to /auth/refresh and /auth/logout by itself.',
    schema: { type: 'string' },
  },
};

// The "slow down" answer, shared by every rate-limited endpoint. `rule` says what the limit is.
function rateLimited(rule: string): Json {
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

export function buildOpenApiSpec(): Json {
  return {
    openapi: '3.0.3',
    info: {
      title: 'MedBook API',
      version: '0.1.0',
      description: [
        'Medical appointment and pharmacy platform. Portfolio project, **synthetic data only**.',
        '',
        '### How to try the protected endpoints',
        '1. Call **POST /auth/register**, then **POST /auth/login**.',
        '2. Copy the `accessToken` from the login response.',
        '3. Click **Authorize** (top right), paste the token, and confirm.',
        '4. Now **GET /auth/me** works. The access token lives 15 minutes.',
        '',
        'The refresh token is an httpOnly cookie. Your browser sends it to `/auth/refresh` and ' +
          '`/auth/logout` automatically, so those two work in this page after logging in.',
        '',
        '### Rate limits',
        'Register, login and refresh are limited per IP address (login: 5 per minute). Past the ' +
          'limit you get **429** with a `Retry-After` header. Trying Swagger "Execute" on login ' +
          'six times in a minute will show it.',
        '',
        '### Errors',
        'Every error has the same shape: `{ "error": { "code", "message", "details?" } }`. ' +
          'Switch on `code`, not on the message. **401** means "we do not know who you are"; ' +
          '**403** means "we know who you are, and this is not allowed".',
      ].join('\n'),
    },
    servers: [{ url: '/', description: 'This server' }],
    tags: [
      { name: 'Health', description: 'Is the service and its dependencies up?' },
      { name: 'Doctors', description: 'Find doctors (public)' },
      { name: 'Appointments', description: 'Book, cancel, reschedule and list appointments' },
      { name: 'Auth', description: 'Register, log in, refresh, log out, who am I' },
    ],
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Health check',
          description:
            'Pings MongoDB and Redis. Returns 503 if any dependency is down, so Docker, ' +
            'load balancers and uptime monitors know not to send traffic here.',
          responses: {
            '200': {
              description: 'Everything is up',
              ...jsonBody(ref('HealthResponse')),
            },
            '503': {
              description: 'At least one dependency is down',
              ...jsonBody(ref('HealthResponse')),
            },
          },
        },
      },
      '/doctors': {
        get: {
          tags: ['Doctors'],
          summary: 'Search doctors',
          description:
            'Public: no login needed. `q` matches part of the name OR the speciality ' +
            '(case does not matter); `speciality` narrows by speciality. Results are sorted by ' +
            'name and paged (`limit` is at most 50). The doctor email is never shown.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              description: 'Part of a doctor name or speciality',
              schema: { type: 'string', minLength: 1, maxLength: 100 },
              example: 'cardio',
            },
            {
              name: 'speciality',
              in: 'query',
              description: 'Only doctors whose speciality contains this text',
              schema: { type: 'string', minLength: 1, maxLength: 100 },
              example: 'Pediatrics',
            },
            {
              name: 'page',
              in: 'query',
              description: 'Page number, starting at 1',
              schema: { type: 'integer', minimum: 1, default: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Doctors per page',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
            },
          ],
          responses: {
            '200': { description: 'A page of doctors', ...jsonBody(ref('DoctorList')) },
            '400': validationError,
            '429': rateLimited('60 requests per minute per IP address'),
          },
        },
      },
      '/doctors/me/availability': {
        get: {
          tags: ['Doctors'],
          summary: 'My weekly availability (doctors only)',
          description:
            'The regular week of the logged-in doctor, in Indian time. ' +
            'Needs a doctor access token (seeded: anika.rao@example.com).',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'The weekly windows', ...jsonBody(ref('AvailabilityResponse')) },
            '401': errorResponse('Missing, invalid or expired token', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
            }),
            '403': errorResponse('Logged in, but not as a doctor', {
              forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
            }),
            '404': errorResponse('The account has no doctor profile', {
              noProfile: ['PROFILE_NOT_FOUND', 'This account has no doctor profile'],
            }),
          },
        },
        put: {
          tags: ['Doctors'],
          summary: 'Set my weekly availability (doctors only)',
          description:
            'Replaces the whole weekly pattern and re-makes the slots for the next 4 weeks. ' +
            'Times are Indian time, on the hour or half hour; every slot is 30 minutes. ' +
            'Future FREE slots are replaced; booked and blocked slots are never touched. ' +
            'Send `{ "windows": [] }` to stop taking appointments.',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonBody(ref('AvailabilityRequest')) },
          responses: {
            '200': {
              description: 'Saved. `slotsCreated` is how many new slots were made.',
              ...jsonBody(ref('AvailabilityResponse')),
            },
            '400': validationError,
            '401': errorResponse('Missing, invalid or expired token', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
            }),
            '403': errorResponse('Logged in, but not as a doctor', {
              forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
            }),
            '404': errorResponse('The account has no doctor profile', {
              noProfile: ['PROFILE_NOT_FOUND', 'This account has no doctor profile'],
            }),
          },
        },
      },
      '/doctors/{id}/slots': {
        get: {
          tags: ['Doctors'],
          summary: 'Free slots of one doctor',
          description:
            'Public. Only FREE slots that have not started yet, oldest first. `from` and `to` ' +
            'are Indian calendar dates (default: today and the next 6 days; at most 31 days). ' +
            'Times are UTC: show them to people in `timezone`. Use a slot `id` to book it ' +
            'with POST /appointments.',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Doctor id from GET /doctors',
              schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
              example: '65f1c0a8e4b0a1b2c3d4e5f6',
            },
            {
              name: 'from',
              in: 'query',
              description: 'First day, YYYY-MM-DD (default today)',
              schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
              example: '2026-12-07',
            },
            {
              name: 'to',
              in: 'query',
              description: 'Last day included, YYYY-MM-DD (default 6 days after from)',
              schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
              example: '2026-12-13',
            },
          ],
          responses: {
            '200': { description: 'The free slots', ...jsonBody(ref('SlotList')) },
            '400': errorResponse('A bad id, a fake date, or a range that is too long', {
              invalidRange: ['INVALID_DATE_RANGE', 'Ask for at most 31 days at a time'],
            }),
            '404': errorResponse('No doctor with this id', {
              notFound: ['DOCTOR_NOT_FOUND', 'No doctor with this id'],
            }),
            '429': rateLimited('60 requests per minute per IP address'),
          },
        },
      },
      '/doctors/{id}': {
        get: {
          tags: ['Doctors'],
          summary: 'Get one doctor',
          description:
            'Public. The id is the doctor account id returned by the search ' +
            '(the same id that slots and appointments will use).',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Doctor id: 24 hexadecimal characters',
              schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
              example: '65f1c0a8e4b0a1b2c3d4e5f6',
            },
          ],
          responses: {
            '200': { description: 'The doctor', ...jsonBody(ref('DoctorResponse')) },
            '400': validationError,
            '404': errorResponse('No doctor with this id', {
              notFound: ['DOCTOR_NOT_FOUND', 'No doctor with this id'],
            }),
            '429': rateLimited('60 requests per minute per IP address'),
          },
        },
      },
      '/appointments': {
        get: {
          tags: ['Appointments'],
          summary: 'My appointments (patient) or my day (doctor)',
          description:
            'Returns the appointments of the person in the token, soonest first: a patient sees ' +
            'the ones they booked (with the doctor\u2019s name and speciality), a doctor sees the ' +
            'ones with them (with the patient\u2019s name and the reason). Nobody else\u2019s ' +
            'appointments, and never an email address. `from` and `to` are Indian calendar ' +
            'dates; by default the list starts today and has no end date. For a doctor\u2019s ' +
            'day, send the same date as `from` and `to`. All statuses are included unless you ' +
            'filter. Needs a patient or doctor token (seeded: asha.patient@example.com or ' +
            'anika.rao@example.com).',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              name: 'status',
              in: 'query',
              description: 'Only this status (default: all)',
              schema: { type: 'string', enum: [...APPOINTMENT_STATUSES] },
            },
            {
              name: 'from',
              in: 'query',
              description: 'First day included, YYYY-MM-DD (default today)',
              schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
              example: '2026-12-22',
            },
            {
              name: 'to',
              in: 'query',
              description: 'Last day included, YYYY-MM-DD (default: no end). At most 366 days',
              schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
              example: '2026-12-28',
            },
            {
              name: 'page',
              in: 'query',
              description: 'Page number, starting at 1',
              schema: { type: 'integer', minimum: 1, default: 1 },
            },
            {
              name: 'limit',
              in: 'query',
              description: 'Appointments per page',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
            },
          ],
          responses: {
            '200': { description: 'A page of appointments', ...jsonBody(ref('AppointmentList')) },
            '400': errorResponse('Bad input, or a date range that runs backwards or is too long', {
              invalidRange: ['INVALID_DATE_RANGE', '"from" must not be after "to"'],
            }),
            '401': errorResponse('Missing, invalid or expired token', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
            }),
            '403': errorResponse('Logged in, but as an admin', {
              forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
            }),
          },
        },
        post: {
          tags: ['Appointments'],
          summary: 'Book a slot (patients only)',
          description:
            'Books one FREE slot for the logged-in patient. The patient is taken from the ' +
            'access token, never from the body. The slot is claimed in one atomic database step, ' +
            'so if two patients book the same slot at the same instant exactly one gets **201** ' +
            'and the other gets **409 SLOT_TAKEN**. A slot that already started cannot be booked. ' +
            'Needs a patient token (seeded: asha.patient@example.com).',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, ...jsonBody(ref('BookAppointmentRequest')) },
          responses: {
            '201': { description: 'Booked', ...jsonBody(ref('AppointmentResponse')) },
            '400': validationError,
            '401': errorResponse('Missing, invalid or expired token', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
            }),
            '403': errorResponse('Logged in, but not as a patient', {
              forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
            }),
            '404': errorResponse('No slot with this id', {
              notFound: ['SLOT_NOT_FOUND', 'No slot with this id'],
            }),
            '409': errorResponse('The slot cannot be booked', {
              taken: ['SLOT_TAKEN', 'This slot is no longer available. Please pick another'],
              past: ['SLOT_IN_THE_PAST', 'This slot has already started'],
            }),
          },
        },
      },
      '/appointments/{id}/cancel': {
        post: {
          tags: ['Appointments'],
          summary: 'Cancel an appointment (its patient or its doctor)',
          description:
            'Cancels a **booked** appointment that has not started, and gives its slot back so ' +
            'others can book it. Allowed for the patient who booked it and for the doctor it is ' +
            'with. The appointment is cancelled in one atomic step, so tapping Cancel twice frees ' +
            'the slot only once. An appointment that is not yours gets **404**, the same answer as ' +
            'one that does not exist, so nobody can discover other people\u2019s appointment ids.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Appointment id from the booking response',
              schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
              example: '65f1c0a8e4b0a1b2c3d4e5f8',
            },
          ],
          responses: {
            '200': { description: 'Cancelled', ...jsonBody(ref('AppointmentResponse')) },
            '400': validationError,
            '401': errorResponse('Missing, invalid or expired token', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
            }),
            '403': errorResponse('Logged in, but as an admin', {
              forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
            }),
            '404': errorResponse('No such appointment, or it is not yours', {
              notFound: ['APPOINTMENT_NOT_FOUND', 'No appointment with this id'],
            }),
            '409': errorResponse('It cannot be cancelled any more', {
              notCancellable: [
                'APPOINTMENT_NOT_CANCELLABLE',
                'This appointment is already cancelled or completed',
              ],
              started: ['APPOINTMENT_STARTED', 'This appointment has already started'],
            }),
          },
        },
      },
      '/appointments/{id}/reschedule': {
        post: {
          tags: ['Appointments'],
          summary: 'Move my appointment to another slot of the same doctor (patients only)',
          description:
            'Books the new slot FIRST, then cancels the old appointment, and frees the old slot. ' +
            'If the new slot is taken, the old appointment stays exactly as it was. If cancelling ' +
            'the old one fails, the new booking is undone, so you never hold two appointments and ' +
            'never end up with none. The reason is carried over. The new slot must be free, in the ' +
            'future, and belong to the same doctor.',
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'The id of the appointment to move',
              schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
              example: '65f1c0a8e4b0a1b2c3d4e5f8',
            },
          ],
          requestBody: { required: true, ...jsonBody(ref('RescheduleRequest')) },
          responses: {
            '200': { description: 'Moved', ...jsonBody(ref('RescheduleResponse')) },
            '400': errorResponse('Bad input, the same slot, or a slot of another doctor', {
              sameSlot: ['SAME_SLOT', 'Pick a different slot than the one you already have'],
              otherDoctor: ['DIFFERENT_DOCTOR', 'You can only move to a slot of the same doctor'],
            }),
            '401': errorResponse('Missing, invalid or expired token', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
            }),
            '403': errorResponse('Logged in, but not as a patient', {
              forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
            }),
            '404': errorResponse('No such appointment (or not yours), or no such new slot', {
              noAppointment: ['APPOINTMENT_NOT_FOUND', 'No appointment with this id'],
              noSlot: ['SLOT_NOT_FOUND', 'No slot with this id'],
            }),
            '409': errorResponse('The old appointment cannot be moved, or the new slot is gone', {
              taken: ['SLOT_TAKEN', 'This slot is no longer available. Please pick another'],
              past: ['SLOT_IN_THE_PAST', 'This slot has already started'],
              notMovable: [
                'APPOINTMENT_NOT_CANCELLABLE',
                'This appointment is already cancelled or completed',
              ],
              started: ['APPOINTMENT_STARTED', 'This appointment has already started'],
            }),
          },
        },
      },
      '/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Create a patient account',
          description:
            'The role is always `patient`. Any `role` sent by the client is ignored. ' +
            'Doctors and admins are created by an admin or the seed script.',
          requestBody: { required: true, ...jsonBody(ref('RegisterRequest')) },
          responses: {
            '201': { description: 'Account created', ...jsonBody(ref('UserResponse')) },
            '400': validationError,
            '409': errorResponse('That email is already registered', {
              emailTaken: ['EMAIL_TAKEN', 'An account with this email already exists'],
            }),
            '429': rateLimited('10 registrations per hour per IP address'),
          },
        },
      },
      '/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Log in',
          description:
            'Returns a 15 minute access token in the body and sets the refresh token as an ' +
            'httpOnly cookie. A wrong password and an unknown email give the identical 401.',
          requestBody: { required: true, ...jsonBody(ref('LoginRequest')) },
          responses: {
            '200': {
              description: 'Logged in',
              headers: refreshCookieHeader,
              ...jsonBody(ref('AuthResponse')),
            },
            '400': validationError,
            '401': errorResponse('Wrong email or password', {
              invalidCredentials: ['INVALID_CREDENTIALS', 'Incorrect email or password'],
            }),
            '429': rateLimited('5 login attempts per minute per IP address (right or wrong)'),
          },
        },
      },
      '/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Swap the refresh token for a new access token',
          description:
            'No body: uses the `refresh_token` cookie. Each refresh token works **once**; ' +
            'the response sets a new one. If an already used token is presented again, the whole ' +
            'login session is cancelled (theft detection) and the user must log in again.',
          responses: {
            '200': {
              description: 'New access token and a new refresh cookie',
              headers: refreshCookieHeader,
              ...jsonBody(ref('AuthResponse')),
            },
            '401': errorResponse('No cookie, or the token is unknown, expired, used or cancelled', {
              noCookie: ['NO_REFRESH_TOKEN', 'Please log in'],
              invalid: ['INVALID_REFRESH_TOKEN', 'Session is no longer valid. Please log in again'],
            }),
            '429': rateLimited('30 refreshes per minute per IP address'),
          },
        },
      },
      '/auth/logout': {
        post: {
          tags: ['Auth'],
          summary: 'Log out',
          description:
            'Cancels the refresh token and clears the cookie. Always answers 204, even with no ' +
            'cookie. The current access token keeps working until it expires (up to 15 minutes).',
          responses: { '204': { description: 'Logged out' } },
        },
      },
      '/auth/me': {
        get: {
          tags: ['Auth'],
          summary: 'Who am I?',
          description: 'Returns the logged-in user. Needs a valid access token.',
          security: [{ bearerAuth: [] }],
          responses: {
            '200': { description: 'The current user', ...jsonBody(ref('UserResponse')) },
            '401': errorResponse('Missing, invalid or expired token, or the account is gone', {
              noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
              expired: ['TOKEN_EXPIRED', 'Access token has expired'],
              invalid: ['INVALID_TOKEN', 'Access token is invalid'],
            }),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'The `accessToken` from /auth/login or /auth/refresh. Valid for 15 minutes.',
        },
      },
      schemas: {
        RegisterRequest: fromZod(registerSchema),
        LoginRequest: fromZod(loginSchema),
        User: {
          type: 'object',
          required: ['id', 'name', 'email', 'role', 'createdAt'],
          properties: {
            id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
            name: { type: 'string', example: 'Asha Patient' },
            email: { type: 'string', format: 'email', example: 'asha@example.com' },
            role: { type: 'string', enum: [...USER_ROLES], example: 'patient' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        Doctor: {
          type: 'object',
          required: ['id', 'name', 'speciality', 'bio', 'consultationFee', 'nextFreeAt'],
          properties: {
            id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
            name: { type: 'string', example: 'Anika Rao' },
            speciality: { type: 'string', example: 'Cardiology' },
            bio: { type: 'string', example: 'Heart health and blood pressure.' },
            consultationFee: {
              type: 'integer',
              description: 'In whole rupees',
              example: 800,
            },
            nextFreeAt: {
              type: 'string',
              format: 'date-time',
              nullable: true,
              description: 'Start of the first free slot, or null when nothing is free',
              example: '2026-12-07T04:30:00.000Z',
            },
          },
        },
        AvailabilityRequest: fromZod(availabilitySchema),
        AvailabilityWindow: {
          type: 'object',
          required: ['dayOfWeek', 'startTime', 'endTime'],
          properties: {
            dayOfWeek: { type: 'integer', minimum: 0, maximum: 6, example: 1 },
            startTime: { type: 'string', example: '10:00' },
            endTime: { type: 'string', example: '13:00' },
          },
        },
        AvailabilityResponse: {
          type: 'object',
          required: ['windows'],
          properties: {
            windows: { type: 'array', items: ref('AvailabilityWindow') },
            slotsCreated: {
              type: 'integer',
              description: 'New slots made by this save (only in the PUT response)',
              example: 120,
            },
          },
        },
        Slot: {
          type: 'object',
          required: ['id', 'start', 'end'],
          properties: {
            id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f7' },
            start: { type: 'string', format: 'date-time', example: '2026-12-07T04:30:00.000Z' },
            end: { type: 'string', format: 'date-time', example: '2026-12-07T05:00:00.000Z' },
          },
        },
        SlotList: {
          type: 'object',
          required: ['doctorId', 'timezone', 'from', 'to', 'slots'],
          properties: {
            doctorId: { type: 'string' },
            timezone: { type: 'string', example: 'Asia/Kolkata' },
            from: { type: 'string', example: '2026-12-07' },
            to: { type: 'string', example: '2026-12-13' },
            slots: { type: 'array', items: ref('Slot') },
          },
        },
        BookAppointmentRequest: fromZod(bookAppointmentSchema),
        Appointment: {
          type: 'object',
          required: ['id', 'doctorId', 'slotId', 'start', 'end', 'status', 'reason', 'createdAt'],
          properties: {
            id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f8' },
            doctorId: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
            slotId: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f7' },
            start: { type: 'string', format: 'date-time', example: '2026-12-07T04:30:00.000Z' },
            end: { type: 'string', format: 'date-time', example: '2026-12-07T05:00:00.000Z' },
            status: { type: 'string', enum: [...APPOINTMENT_STATUSES], example: 'booked' },
            reason: { type: 'string', example: 'Chest discomfort when climbing stairs' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        AppointmentListItem: {
          type: 'object',
          required: ['id', 'doctorId', 'slotId', 'start', 'end', 'status', 'reason', 'createdAt'],
          properties: {
            id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f8' },
            doctorId: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
            slotId: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f7' },
            start: { type: 'string', format: 'date-time', example: '2026-12-22T04:30:00.000Z' },
            end: { type: 'string', format: 'date-time', example: '2026-12-22T05:00:00.000Z' },
            status: { type: 'string', enum: [...APPOINTMENT_STATUSES], example: 'booked' },
            reason: { type: 'string', example: 'Chest discomfort when climbing stairs' },
            createdAt: { type: 'string', format: 'date-time' },
            doctor: {
              type: 'object',
              description: 'Only in a patient\u2019s list',
              properties: {
                id: { type: 'string' },
                name: { type: 'string', example: 'Anika Rao' },
                speciality: { type: 'string', example: 'Cardiology' },
              },
            },
            patient: {
              type: 'object',
              description: 'Only in a doctor\u2019s list',
              properties: {
                id: { type: 'string' },
                name: { type: 'string', example: 'Asha Patient' },
              },
            },
          },
        },
        AppointmentList: {
          type: 'object',
          required: ['timezone', 'page', 'limit', 'total', 'appointments'],
          properties: {
            timezone: { type: 'string', example: 'Asia/Kolkata' },
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            total: {
              type: 'integer',
              description: 'How many appointments match in all, across every page',
              example: 3,
            },
            appointments: { type: 'array', items: ref('AppointmentListItem') },
          },
        },
        RescheduleRequest: fromZod(rescheduleSchema),
        RescheduleResponse: {
          type: 'object',
          required: ['appointment', 'cancelled'],
          properties: {
            // appointment = the new booking, cancelled = the old one (now cancelled)
            appointment: ref('Appointment'),
            cancelled: ref('Appointment'),
          },
        },
        AppointmentResponse: {
          type: 'object',
          required: ['appointment'],
          properties: { appointment: ref('Appointment') },
        },
        DoctorResponse: {
          type: 'object',
          required: ['doctor'],
          properties: { doctor: ref('Doctor') },
        },
        DoctorList: {
          type: 'object',
          required: ['doctors', 'page', 'limit', 'total'],
          properties: {
            doctors: { type: 'array', items: ref('Doctor') },
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            total: {
              type: 'integer',
              description: 'How many doctors match in all, across every page',
              example: 8,
            },
          },
        },
        UserResponse: {
          type: 'object',
          required: ['user'],
          properties: { user: ref('User') },
        },
        AuthResponse: {
          type: 'object',
          required: ['user', 'accessToken'],
          properties: {
            user: ref('User'),
            accessToken: {
              type: 'string',
              description: 'JWT, valid for 15 minutes. Send as `Authorization: Bearer <token>`.',
            },
          },
        },
        ErrorResponse: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string' },
                details: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { field: { type: 'string' }, message: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
        HealthResponse: {
          type: 'object',
          required: ['status', 'uptimeSeconds', 'dependencies'],
          properties: {
            status: { type: 'string', enum: ['ok', 'degraded'] },
            uptimeSeconds: { type: 'integer', example: 120 },
            dependencies: {
              type: 'object',
              additionalProperties: { type: 'string', enum: ['up', 'down'] },
              example: { mongo: 'up', redis: 'up' },
            },
          },
        },
      },
    },
  };
}
