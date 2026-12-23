import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { AuthCard } from '../../components/AuthCard';
import { Field } from '../../components/Field';
import { errorBox, primaryButton, textLink } from '../../components/styles';
import { ApiError } from '../../lib/api';
import { useAuthStore } from '../../stores/auth';
import { login } from './api';

// The browser checks the shape first (fast feedback). The API checks again: never trust the browser.
const schema = z.object({
  email: z.email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});
type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const status = useAuthStore((s) => s.status);
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  // Where the guard sent us from, so after login we go back there.
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  if (status === 'authenticated') return <Navigate to={from} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await login(values);
      void navigate(from, { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Could not reach the server');
    }
  });

  return (
    <AuthCard title="Log in">
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-5">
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
          autoComplete="current-password"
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
          {isSubmitting ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <p className="mt-7 text-ink-soft">
        New here?{' '}
        <Link to="/register" className={textLink}>
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
