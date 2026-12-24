import { useId } from 'react';
import { Icon } from './Icon';
import { input } from './styles';

interface SelectProps {
  label: string;
  hideLabel?: boolean; // still read out by screen readers
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  className?: string;
}

// The browser's own dropdown (it works everywhere, also with a keyboard) with our arrow.
// The first option means "no filter", so it is shown softer.
export function Select({ label, hideLabel, value, options, onChange, className }: SelectProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1.5 block text-sm text-ink-soft'}>
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${input} min-h-11 appearance-none pr-9 ${value === options[0].value ? 'text-ink-soft' : ''}`}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon
          name="down"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-soft"
        />
      </div>
    </div>
  );
}
