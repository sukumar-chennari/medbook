import { z } from 'zod';

// Body of POST /notifications/read
export const markReadSchema = z.object({
  ids: z
    .array(z.string().regex(/^[a-f\d]{24}$/i, 'Invalid notification id'))
    .min(1)
    .max(100)
    .meta({ description: 'The `id`s from GET /notifications that were on the screen' }),
});
