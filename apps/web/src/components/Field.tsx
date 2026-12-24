import type { ComponentProps } from 'react';
import { input } from './styles';

interface FieldProps extends ComponentProps<'input'> {
  label: string;
  error?: string;
}

// A label, an input and an error message that screen readers announce together.
export function Field({ label, error, id, ...inputProps }: FieldProps) {
  const inputId = id ?? inputProps.name;
  return (
    <div>
      <label htmlFor={inputId} className="mb-1.5 block font-medium">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`${input} min-h-11`}
        {...inputProps}
      />
      {error && (
        <p id={`${inputId}-error`} role="alert" className="mt-1.5 text-sm text-alert">
          {error}
        </p>
      )}
    </div>
  );
}
