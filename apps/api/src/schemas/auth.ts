import { z } from 'zod';

// .meta() adds a description and an example. They do not change validation;
// they show up in the Swagger docs (the spec is generated from these schemas).

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email'))
  .meta({ description: 'Not case sensitive. Stored in lowercase.', example: 'asha@example.com' });

export const nameField = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(100)
  .meta({ description: 'Full name', example: 'Asha Patient' });

// Minimum length protects users. The maximum stops someone sending a 10 MB "password"
// to make the server waste time hashing it.
const newPasswordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .meta({ description: 'At least 8 characters', example: 'correct-horse-battery' });

// What a client is allowed to send when registering.
// There is deliberately NO "role" here. Zod drops any field not listed, so a client
// sending { "role": "admin" } is ignored and cannot make itself an admin.
export const registerSchema = z.object({
  name: nameField,
  email: emailField,
  password: newPasswordField,
});

export type RegisterInput = z.infer<typeof registerSchema>;

// Login only checks the shape. It does NOT enforce the "8 characters" rule: that rule is for
// choosing a password, and repeating it here would tell an attacker what passwords are possible.
export const loginSchema = z.object({
  email: emailField,
  password: z
    .string()
    .min(1, 'Password is required')
    .max(128)
    .meta({ example: 'correct-horse-battery' }),
});

export type LoginInput = z.infer<typeof loginSchema>;

// Body of POST /auth/accept-invite. The token says which account it is, so there is no email here.
export const acceptInviteSchema = z.object({
  token: z
    .string()
    .min(1)
    .max(200)
    .meta({ description: 'The part of the invite link after the #' }),
  password: newPasswordField,
});

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
