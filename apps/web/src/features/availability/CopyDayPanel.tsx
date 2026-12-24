import { useState } from 'react';
import { primaryButton, quietButton } from '../../components/styles';
import type { AvailabilityWindow } from './api';
import { DAYS, daysToFill } from './week';

interface CopyDayPanelProps {
  from: (typeof DAYS)[number];
  week: AvailabilityWindow[];
  disabled: boolean; // the hours to copy have a mistake in them
  onCopy: (to: number[]) => void;
  onClose: () => void;
}

// "Copy Monday's hours to: Tue, Wed, ..." It only fills in the page. Saving is still a separate step.
export function CopyDayPanel({ from, week, disabled, onCopy, onClose }: CopyDayPanelProps) {
  const [picked, setPicked] = useState(() => daysToFill(week));
  const others = DAYS.filter((day) => day.number !== from.number);
  const replaced = others.filter(
    ({ number }) => picked.includes(number) && week.some((w) => w.dayOfWeek === number),
  );

  function toggle(day: number) {
    setPicked((all) => (all.includes(day) ? all.filter((d) => d !== day) : [...all, day]));
  }

  return (
    <div className="order-last rounded-xl bg-mist p-4 motion-safe:animate-rise lg:col-span-3">
      <fieldset>
        <legend className="mb-2.5 font-medium">Copy {from.name}&rsquo;s hours to</legend>
        <div className="flex flex-wrap gap-2">
          {others.map(({ number, name }) => (
            <label
              key={number}
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-edge bg-page px-3 hover:border-ink-soft has-checked:border-ink"
            >
              <input
                type="checkbox"
                aria-label={name}
                checked={picked.includes(number)}
                onChange={() => toggle(number)}
                className="size-4 accent-ink"
              />
              {name.slice(0, 3)}
            </label>
          ))}
        </div>
      </fieldset>
      <p aria-live="polite" className="mt-3 text-sm empty:mt-0">
        {disabled
          ? `Please fix ${from.name}’s times first.`
          : replaced.length > 0 &&
            `${new Intl.ListFormat('en').format(replaced.map((day) => day.name))} already ${
              replaced.length === 1 ? 'has' : 'have'
            } hours. They will be replaced.`}
      </p>
      {/* On the left on purpose: after a copy this row closes and the next day moves up. On the right,
          its "Remove" would land under the mouse, and a double click would delete hours. */}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          className={primaryButton}
          disabled={disabled || picked.length === 0}
          onClick={() => onCopy(picked)}
        >
          {picked.length === 0
            ? 'Pick a day'
            : `Copy to ${picked.length} ${picked.length === 1 ? 'day' : 'days'}`}
        </button>
        <button type="button" className={quietButton} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
