import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Field, TextArea } from '../../components/Field';
import {
  errorBox,
  inkPrimaryButton,
  inkSecondaryButton,
  primaryButton,
} from '../../components/styles';
import { ApiError } from '../../lib/api';
import { useSpecialities } from '../doctors/useSpecialities';
import type { AdminDoctor } from './api';

// The same limits as the API (apps/api/src/schemas/admin.ts), for quick feedback.
const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.email('Enter a valid email'),
  speciality: z.string().trim().min(1, 'Speciality is required').max(100),
  consultationFee: z
    .number('Enter the fee in rupees')
    .int('Use whole rupees')
    .min(0, 'The fee cannot be negative')
    .max(100_000, 'At most ₹1,00,000'),
  bio: z.string().trim().max(1000, 'At most 1000 characters'),
});
type FormValues = z.infer<typeof schema>;

interface DoctorFormProps {
  doctor?: AdminDoctor; // missing = a new doctor
  onSave: (values: FormValues) => Promise<void>;
}

export function DoctorForm({ doctor, onSave }: DoctorFormProps) {
  const specialities = useSpecialities();
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: doctor && {
      name: doctor.name,
      email: doctor.email,
      speciality: doctor.speciality,
      consultationFee: doctor.consultationFee,
      bio: doctor.bio,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await onSave(values);
      if (doctor) {
        reset(values); // these are the saved values now, so nothing counts as changed
        setSaved(true);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
        setError('email', { message: err.message });
      } else {
        setServerError(err instanceof ApiError ? err.message : 'Could not reach the server');
      }
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="mt-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Name, without Dr."
          autoComplete="off"
          error={errors.name?.message}
          {...register('name')}
        />
        {/* The email is the login, so it is only asked for a new doctor. */}
        {!doctor && (
          <Field
            label="Email"
            type="email"
            autoComplete="off"
            error={errors.email?.message}
            {...register('email')}
          />
        )}
        {/* Suggests the specialities we already have, so "Cardiology" is not spelled three ways. */}
        <Field
          label="Speciality"
          list="specialities"
          autoComplete="off"
          error={errors.speciality?.message}
          {...register('speciality')}
        />
        <datalist id="specialities">
          {specialities.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field
          label="Fee for 30 minutes, in rupees"
          type="number"
          min={0}
          inputMode="numeric"
          error={errors.consultationFee?.message}
          {...register('consultationFee', { valueAsNumber: true })}
        />
        <div className="sm:col-span-2">
          <TextArea
            label="About the doctor (optional, patients see this)"
            rows={3}
            error={errors.bio?.message}
            {...register('bio')}
          />
        </div>
      </div>

      {serverError && (
        <p role="alert" className={`${errorBox} mt-5`}>
          {serverError}
        </p>
      )}

      {!doctor && (
        <button type="submit" disabled={isSubmitting} className={`${primaryButton} mt-6 min-h-11`}>
          {isSubmitting ? 'Adding…' : 'Add and send the invite'}
        </button>
      )}
      {doctor && isDirty && (
        <div className="on-ink sticky bottom-20 z-10 mt-6 flex flex-wrap items-center gap-3 rounded-2xl p-4 shadow-xl motion-safe:animate-rise sm:pl-6 md:bottom-4">
          <p className="mr-auto font-semibold">Not saved yet</p>
          <button
            type="button"
            className={inkSecondaryButton}
            disabled={isSubmitting}
            onClick={() => reset()}
          >
            Undo changes
          </button>
          <button type="submit" className={inkPrimaryButton} disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
      <p role="status" className="mt-4 font-medium text-free">
        {saved && !isDirty && 'Saved.'}
      </p>
    </form>
  );
}
