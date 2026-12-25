import { APPOINTMENT_STATUSES } from '../models/appointment';
import { createDoctorSchema, updateDoctorSchema } from '../schemas/admin';
import { DOCTOR_STATUSES } from '../services/doctor-status';
import {
  adminOnly,
  errorResponse,
  fromZod,
  idParameter,
  jsonBody,
  pageParameters,
  ref,
  validationError,
  type Json,
} from './helpers';

// The /admin part of the OpenAPI document.

const admin = { tags: ['Admin'], security: [{ bearerAuth: [] }] };

const doctorId = idParameter('Doctor id from GET /admin/doctors');
const noDoctor = errorResponse('No doctor with this id', {
  notFound: ['DOCTOR_NOT_FOUND', 'No doctor with this id'],
});
const theDoctor = (description: string): Json => ({
  description,
  ...jsonBody(ref('AdminDoctorResponse')),
});
const date = (name: string, description: string): Json => ({
  name,
  in: 'query',
  description,
  schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  example: '2026-12-24',
});

export const adminPaths: Json = {
  '/admin/stats': {
    get: {
      ...admin,
      summary: 'Numbers for today and the next six days',
      description:
        'How many doctors (by status) and patients there are, and for each of seven Indian ' +
        'calendar days how many visits are booked and how many times can still be booked. ' +
        'Cancelled visits are not counted. Needs an admin token (seeded: admin@example.com).',
      responses: {
        '200': { description: 'The numbers', ...jsonBody(ref('AdminStats')) },
        ...adminOnly,
      },
    },
  },
  '/admin/doctors': {
    get: {
      ...admin,
      summary: 'All doctors, also invited and switched-off ones',
      description:
        'Like the public search, plus what only an admin may see: email, status, and the number ' +
        'of visits still to come.',
      parameters: [
        {
          name: 'q',
          in: 'query',
          description: 'Part of a doctor name or speciality',
          schema: { type: 'string', minLength: 1, maxLength: 100 },
        },
        {
          name: 'speciality',
          in: 'query',
          description: 'Only doctors whose speciality contains this text',
          schema: { type: 'string', minLength: 1, maxLength: 100 },
        },
        {
          name: 'status',
          in: 'query',
          description: 'Only this status (default: all)',
          schema: { type: 'string', enum: [...DOCTOR_STATUSES] },
        },
        ...pageParameters('Doctors'),
      ],
      responses: {
        '200': { description: 'A page of doctors', ...jsonBody(ref('AdminDoctorList')) },
        '400': validationError,
        ...adminOnly,
      },
    },
    post: {
      ...admin,
      summary: 'Add a doctor and get their invite link',
      description:
        'Creates the account **without a password** and emails the doctor a link to choose one. ' +
        '`invite.emailed` says whether the email went out. If it did not, give them the link ' +
        '`<web app>/invite#<token>` yourself: `invite.token` is shown this one time only, the ' +
        'database keeps just a hash. Until the doctor has a password they are `invited`, and ' +
        'patients do not see them.',
      requestBody: { required: true, ...jsonBody(ref('CreateDoctorRequest')) },
      responses: {
        '201': { description: 'Created', ...jsonBody(ref('InviteResponse')) },
        '400': validationError,
        ...adminOnly,
        '409': errorResponse('That email is already registered', {
          emailTaken: ['EMAIL_TAKEN', 'An account with this email already exists'],
        }),
      },
    },
  },
  '/admin/doctors/{id}': {
    get: {
      ...admin,
      summary: 'One doctor, as the admin sees them',
      parameters: [doctorId],
      responses: {
        '200': theDoctor('The doctor'),
        '400': validationError,
        ...adminOnly,
        '404': noDoctor,
      },
    },
    patch: {
      ...admin,
      summary: 'Change a doctor\u2019s name, speciality, text or fee',
      description:
        'Send only the fields to change; the others stay. The email is the login and cannot be ' +
        'changed here. The weekly hours belong to the doctor (PUT /doctors/me/availability).',
      parameters: [doctorId],
      requestBody: { required: true, ...jsonBody(ref('UpdateDoctorRequest')) },
      responses: {
        '200': theDoctor('Saved'),
        '400': validationError,
        ...adminOnly,
        '404': noDoctor,
      },
    },
  },
  '/admin/doctors/{id}/invite': {
    post: {
      ...admin,
      summary: 'Make a new invite link',
      description:
        'For a doctor who lost the link or was too late. It is emailed like the first one, and the ' +
        'old link stops working. Not possible once the doctor has a password, so it can never be ' +
        'used to take over an account.',
      parameters: [doctorId],
      responses: {
        '200': { description: 'The new link', ...jsonBody(ref('InviteResponse')) },
        '400': validationError,
        ...adminOnly,
        '404': noDoctor,
        '409': errorResponse('This doctor cannot be invited', {
          joined: ['ALREADY_JOINED', 'This doctor has already chosen a password'],
          off: ['DOCTOR_OFF', 'Switch this doctor on before you invite them'],
        }),
      },
    },
  },
  '/admin/doctors/{id}/deactivate': {
    post: {
      ...admin,
      summary: 'Switch a doctor off',
      description:
        'The doctor disappears from the search, cannot be booked and cannot log in. **Booked ' +
        'visits stay**: see `upcomingVisits`, and cancel them one by one if needed. An access ' +
        'token the doctor already has keeps working for up to 15 minutes. Safe to repeat.',
      parameters: [doctorId],
      responses: {
        '200': theDoctor('Switched off'),
        '400': validationError,
        ...adminOnly,
        '404': noDoctor,
      },
    },
  },
  '/admin/doctors/{id}/activate': {
    post: {
      ...admin,
      summary: 'Switch a doctor on again',
      description: 'Their weekly hours were kept, so free times appear again. Safe to repeat.',
      parameters: [doctorId],
      responses: {
        '200': theDoctor('Switched on'),
        '400': validationError,
        ...adminOnly,
        '404': noDoctor,
      },
    },
  },
  '/admin/appointments': {
    get: {
      ...admin,
      summary: 'Every visit of the clinic',
      description:
        'Soonest first, with both names. The reason for a visit is private to the patient and ' +
        'their doctor, so it is **not** in the answer. `from` and `to` are Indian calendar ' +
        'dates; by default the list starts today and has no end date.',
      parameters: [
        {
          name: 'doctorId',
          in: 'query',
          description: 'Only visits with this doctor',
          schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
        },
        {
          name: 'status',
          in: 'query',
          description: 'Only this status (default: all)',
          schema: { type: 'string', enum: [...APPOINTMENT_STATUSES] },
        },
        date('from', 'First day included, YYYY-MM-DD (default today)'),
        date('to', 'Last day included, YYYY-MM-DD (default: no end). At most 366 days'),
        ...pageParameters('Visits'),
      ],
      responses: {
        '200': { description: 'A page of visits', ...jsonBody(ref('AdminAppointmentList')) },
        '400': errorResponse('Bad input, or a date range that runs backwards or is too long', {
          invalidRange: ['INVALID_DATE_RANGE', '"from" must not be after "to"'],
        }),
        ...adminOnly,
      },
    },
  },
  '/admin/appointments/{id}/cancel': {
    post: {
      ...admin,
      summary: 'Cancel any visit that has not started',
      description:
        'The same atomic cancel as for patients and doctors. The time becomes free again (but ' +
        'nobody can book it while the doctor is switched off).',
      parameters: [idParameter('Appointment id from GET /admin/appointments')],
      responses: {
        '200': { description: 'Cancelled', ...jsonBody(ref('AdminCancelResponse')) },
        '400': validationError,
        ...adminOnly,
        '404': errorResponse('No appointment with this id', {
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
};

const visitFields = {
  id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f8' },
  doctorId: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
  slotId: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f7' },
  start: { type: 'string', format: 'date-time', example: '2026-12-24T04:30:00.000Z' },
  end: { type: 'string', format: 'date-time', example: '2026-12-24T05:00:00.000Z' },
  status: { type: 'string', enum: [...APPOINTMENT_STATUSES], example: 'booked' },
  createdAt: { type: 'string', format: 'date-time' },
};
const whole = (example: number, description?: string): Json => ({
  type: 'integer',
  example,
  ...(description ? { description } : {}),
});

export const adminSchemas: Json = {
  CreateDoctorRequest: fromZod(createDoctorSchema),
  UpdateDoctorRequest: fromZod(updateDoctorSchema),
  AdminDoctor: {
    type: 'object',
    required: [
      'id',
      'name',
      'email',
      'speciality',
      'bio',
      'consultationFee',
      'status',
      'inviteExpiresAt',
      'upcomingVisits',
      'nextFreeAt',
    ],
    properties: {
      id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
      name: { type: 'string', example: 'Anika Rao' },
      email: { type: 'string', format: 'email', example: 'anika.rao@example.com' },
      speciality: { type: 'string', example: 'Cardiology' },
      bio: { type: 'string', example: 'Heart health and blood pressure.' },
      consultationFee: whole(800, 'In whole rupees'),
      status: {
        type: 'string',
        enum: [...DOCTOR_STATUSES],
        description: 'invited = no password chosen yet; off = switched off by an admin',
      },
      inviteExpiresAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
        description: 'Until when the invite link works, or null once it was used',
      },
      upcomingVisits: whole(4, 'Booked visits that have not started yet'),
      nextFreeAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
        description: 'Start of the first free slot. Always null unless the doctor is active',
      },
    },
  },
  AdminDoctorResponse: {
    type: 'object',
    required: ['doctor'],
    properties: { doctor: ref('AdminDoctor') },
  },
  AdminDoctorList: {
    type: 'object',
    required: ['doctors', 'page', 'limit', 'total'],
    properties: {
      doctors: { type: 'array', items: ref('AdminDoctor') },
      page: whole(1),
      limit: whole(20),
      total: whole(8, 'How many doctors match in all, across every page'),
    },
  },
  InviteResponse: {
    type: 'object',
    required: ['doctor', 'invite'],
    properties: {
      doctor: ref('AdminDoctor'),
      invite: {
        type: 'object',
        required: ['token', 'expiresAt', 'emailed'],
        properties: {
          token: { type: 'string', description: 'Shown once. Put it after /invite# in the link' },
          expiresAt: { type: 'string', format: 'date-time' },
          emailed: {
            type: 'boolean',
            description:
              'true = the mail server accepted the email. false = send the link yourself',
          },
        },
      },
    },
  },
  AdminAppointmentList: {
    type: 'object',
    required: ['timezone', 'page', 'limit', 'total', 'appointments'],
    properties: {
      timezone: { type: 'string', example: 'Asia/Kolkata' },
      page: whole(1),
      limit: whole(20),
      total: whole(42, 'How many visits match in all, across every page'),
      appointments: {
        type: 'array',
        items: {
          type: 'object',
          required: [...Object.keys(visitFields), 'doctor', 'patient'],
          properties: {
            ...visitFields,
            doctor: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string', example: 'Anika Rao' },
                speciality: { type: 'string', example: 'Cardiology' },
              },
            },
            patient: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string', example: 'Asha Patient' },
              },
            },
          },
        },
      },
    },
  },
  AdminCancelResponse: {
    type: 'object',
    required: ['appointment'],
    properties: {
      appointment: {
        type: 'object',
        required: Object.keys(visitFields),
        properties: visitFields,
      },
    },
  },
  AdminStats: {
    type: 'object',
    required: ['timezone', 'doctors', 'patients', 'days'],
    properties: {
      timezone: { type: 'string', example: 'Asia/Kolkata' },
      doctors: {
        type: 'object',
        required: [...DOCTOR_STATUSES],
        properties: { active: whole(8), invited: whole(1), off: whole(0) },
      },
      patients: whole(3),
      days: {
        type: 'array',
        description: 'Today and the next six days, also days with nothing on them',
        items: {
          type: 'object',
          required: ['date', 'visits', 'free'],
          properties: {
            date: { type: 'string', example: '2026-12-24' },
            visits: whole(5, 'Booked (or completed) visits on this day'),
            free: whole(37, 'Times that can still be booked'),
          },
        },
      },
    },
  },
};
