import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router';
import { z } from 'zod';
import { AuthCard } from '../../components/AuthCard';
import { Field } from '../../components/Field';
import { errorBox, primaryButton, textLink } from '../../components/styles';
import { ApiError } from '../../lib/api';
import { useAuthStore } from '../../stores/auth';
import { register as registerAccount } from './api';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});
type FormValues = z.infer<typeof schema>;

export function RegisterPage() {
  const status = useAuthStore((s) => s.status);
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  if (status === 'authenticated') return <Navigate to="/" replace />;

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await registerAccount(values);
      void navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
        setError('email', { message: err.message }); // show it under the email box
      } else {
        setServerError(err instanceof ApiError ? err.message : 'Could not reach the server');
      }
    }
  });

  return (
    <AuthCard title="Create your account">
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-5">
        <Field
          label="Full name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password')}
        />
        {serverError && (
          <p role="alert" className={errorBox}>
            {serverError}
          </p>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className={`${primaryButton} min-h-12 w-full text-lg`}
        >
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="mt-7 text-ink-soft">
        Already have an account?{' '}
        <Link to="/login" className={textLink}>
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}
