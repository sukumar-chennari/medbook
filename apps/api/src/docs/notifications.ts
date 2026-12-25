import { NOTIFICATION_KINDS } from '../models/notification';
import { markReadSchema } from '../schemas/notifications';
import { errorResponse, fromZod, jsonBody, ref, validationError, type Json } from './helpers';

// The /notifications part of the OpenAPI document.

const bell = { tags: ['Notifications'], security: [{ bearerAuth: [] }] };
const patientOrDoctor: Json = {
  '401': errorResponse('Missing, invalid or expired token', {
    noToken: ['NO_TOKEN', 'Send an access token as "Authorization: Bearer <token>"'],
  }),
  '403': errorResponse('Admins have no notifications', {
    forbidden: ['FORBIDDEN', 'You do not have permission to do this'],
  }),
};

export const notificationPaths: Json = {
  '/notifications': {
    get: {
      ...bell,
      summary: 'My newest messages (the bell)',
      description:
        'At most 30, newest first. You hear about what somebody **else** did: a doctor when a ' +
        'patient books, moves or cancels, a patient when the doctor or the clinic cancels, and ' +
        'one day and one hour before a visit. The answer has a `kind` and not a finished ' +
        'sentence, so the app can write it in its own words. It never has the reason for a ' +
        'visit. A reminder disappears once it is not true any more. Messages are deleted after ' +
        '90 days.',
      responses: {
        '200': { description: 'My messages', ...jsonBody(ref('NotificationList')) },
        ...patientOrDoctor,
      },
    },
  },
  '/notifications/read': {
    post: {
      ...bell,
      summary: 'Mark messages as read',
      description:
        'Name the messages that were on the screen, so one that arrived a second ago stays new. ' +
        'Doing it twice changes nothing, and ids that are not yours are ignored.',
      requestBody: { required: true, ...jsonBody(ref('MarkReadRequest')) },
      responses: {
        '204': { description: 'Done, nothing to say' },
        '400': validationError,
        ...patientOrDoctor,
      },
    },
  },
};

const moment: Json = { type: 'string', format: 'date-time' };

export const notificationSchemas: Json = {
  MarkReadRequest: fromZod(markReadSchema),
  NotificationList: {
    type: 'object',
    required: ['unread', 'notifications'],
    properties: {
      unread: { type: 'integer', example: 2, description: 'The number on the bell' },
      notifications: { type: 'array', items: ref('Notification') },
    },
  },
  Notification: {
    type: 'object',
    required: ['id', 'kind', 'read', 'createdAt', 'visit'],
    properties: {
      id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
      kind: { type: 'string', enum: NOTIFICATION_KINDS },
      read: { type: 'boolean' },
      createdAt: moment,
      visit: {
        type: 'object',
        required: ['id', 'start'],
        description: 'A patient gets `doctor`, a doctor gets `patient`',
        properties: {
          id: { type: 'string', example: '65f1c0a8e4b0a1b2c3d4e5f6' },
          start: moment,
          doctor: {
            type: 'object',
            required: ['id', 'name', 'speciality'],
            properties: {
              id: { type: 'string' },
              name: { type: 'string', example: 'Anika Rao' },
              speciality: { type: 'string', example: 'Cardiology' },
            },
          },
          patient: {
            type: 'object',
            required: ['id', 'name'],
            properties: {
              id: { type: 'string' },
              name: { type: 'string', example: 'Asha Patient' },
            },
          },
        },
      },
      previousStart: { ...moment, description: 'Only for `moved`: when the visit was before' },
    },
  },
};
