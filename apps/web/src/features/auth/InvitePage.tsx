import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { AuthCard } from '../../components/AuthCard';
import { Field } from '../../components/Field';
import { errorBox, primaryButton } from '../../components/styles';
import { ApiError } from '../../lib/api';
import { useAuthStore } from '../../stores/auth';
import { acceptInvite } from './api';

// The link works only once, and there is no "forgot password" yet. So a typing mistake would lock
// the doctor out: that is why this form asks twice, unlike the register form.
const schema = z
  .object({
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    repeat: z.string(),
  })
  .refine((values) => values.password === values.repeat, {
    message: 'The two passwords are not the same',
    path: ['repeat'],
  });
type FormValues = z.infer<typeof schema>;

// "/invite#<token>": where a new doctor chooses a password.
export function InvitePage() {
  // The part after the # stays in the browser: it is never sent to a server, so never logged.
  const token = useLocation().hash.slice(1);
  const loggedInAs = useAuthStore((s) => s.user?.name);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async ({ password }) => {
    setServerError(null);
    try {
      await acceptInvite(token, password);
      queryClient.clear(); // nothing of whoever was logged in before
      // Without weekly hours nobody can book, so that is the first page. `replace` also takes the
      // used link out of the browser history.
      void navigate('/availability', { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Could not reach the server');
    }
  });

  if (!token) {
    return (
      <AuthCard title="This link is not complete">
        <p className="text-ink-soft">
          Please open the whole link you got from the clinic, or ask them for a new one.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Welcome. Choose your password">
      {loggedInAs && (
        <p className="mb-6 rounded-lg bg-mist px-4 py-3 text-ink-soft">
          You are logged in as {loggedInAs}. Saving a password here logs you in as the new doctor
          instead.
        </p>
      )}
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-5">
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Field
          label="Repeat the password"
          type="password"
          autoComplete="new-password"
          error={errors.repeat?.message}
          {...register('repeat')}
        />
        {serverError && (
          <p role="alert" className={errorBox}>
            {serverError}
          </p>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className={`${primaryButton} min-h-11 w-full`}
        >
          {isSubmitting ? 'Saving…' : 'Save and log in'}
        </button>
      </form>
      <p className="mt-7 text-pretty text-ink-soft">
        Only you know this password. The clinic cannot see it.
      </p>
    </AuthCard>
  );
}
