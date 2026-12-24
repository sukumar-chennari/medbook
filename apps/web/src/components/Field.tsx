import type { ComponentProps, ReactNode } from 'react';
import { input } from './styles';

interface FrameProps {
  id?: string;
  label: string;
  error?: string;
  children: ReactNode;
}

// The label above and the error message below, for any kind of input.
function Frame({ id, label, error, children }: FrameProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

// Ties the input to its error message, so screen readers announce them together.
const describe = (id?: string, error?: string) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-error` : undefined,
});

interface FieldProps extends ComponentProps<'input'> {
  label: string;
  error?: string;
}

export function Field({ label, error, id, ...inputProps }: FieldProps) {
  const inputId = id ?? inputProps.name;
  return (
    <Frame id={inputId} label={label} error={error}>
      <input {...describe(inputId, error)} className={`${input} min-h-11`} {...inputProps} />
    </Frame>
  );
}

interface TextAreaProps extends ComponentProps<'textarea'> {
  label: string;
  error?: string;
}

export function TextArea({ label, error, id, ...areaProps }: TextAreaProps) {
  const areaId = id ?? areaProps.name;
  return (
    <Frame id={areaId} label={label} error={error}>
      <textarea {...describe(areaId, error)} className={`${input} py-2.5`} {...areaProps} />
    </Frame>
  );
}
