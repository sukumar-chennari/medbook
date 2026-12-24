import { useId } from 'react';
import { useThemeStore, type Theme } from '../stores/theme';

const choices: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'device', label: 'Device' },
];

// Real radio buttons under the styling, so arrow keys and screen readers work without extra code.
export function ThemeSwitch() {
  const { theme, setTheme } = useThemeStore();
  const name = useId();
  return (
    <fieldset className="flex rounded-lg bg-mist p-1">
      <legend className="sr-only">Theme</legend>
      {choices.map(({ value, label }) => (
        <label
          key={value}
          className="flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium text-ink-soft hover:text-ink has-checked:bg-page has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-ink"
        >
          <input
            type="radio"
            name={name}
            value={value}
            checked={theme === value}
            onChange={() => setTheme(value)}
            className="sr-only"
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
