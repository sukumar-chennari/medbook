import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { errorBox, secondaryButton } from '../../components/styles';
import { addDays, clinicToday, formatDay, formatTime } from '../../lib/clinic-time';
import { listSlots, type Slot } from './api';

// The API creates slots 4 weeks ahead, so there is nothing to see after week 4.
const WEEKS = 4;

interface SlotPickerProps {
  doctorId: string;
  selectedId: string | null;
  onSelect: (slot: Slot | null) => void;
}

// One week of free times at a glance. Used both for booking and for rescheduling.
export function SlotPicker({ doctorId, selectedId, onSelect }: SlotPickerProps) {
  const [week, setWeek] = useState(0);
  const from = addDays(clinicToday(), week * 7);
  const to = addDays(from, 6);

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['slots', doctorId, from],
    queryFn: () => listSlots(doctorId, from, to),
    staleTime: 0, // other patients are booking too, so always check again
  });

  // Group the flat list into days: { "Mon, 28 Dec": [10:00, 10:30, ...] }
  const days = new Map<string, Slot[]>();
  for (const slot of data?.slots ?? []) {
    const day = formatDay(slot.start);
    days.set(day, [...(days.get(day) ?? []), slot]);
  }

  function goToWeek(next: number) {
    setWeek(next);
    onSelect(null); // the chosen time is no longer on screen, so forget it
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className={secondaryButton}
          disabled={week === 0}
          onClick={() => goToWeek(week - 1)}
        >
          Earlier week
        </button>
        <span className="text-sm text-slate-600">Times are Indian time (IST)</span>
        <button
          type="button"
          className={secondaryButton}
          disabled={week === WEEKS - 1}
          onClick={() => goToWeek(week + 1)}
        >
          Later week
        </button>
      </div>

      <div className="mt-4 space-y-4" aria-live="polite">
        {isPending && <p className="text-slate-500">Loading free times…</p>}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && days.size === 0 && <p className="text-slate-500">No free times this week.</p>}
        {[...days].map(([day, slots]) => (
          <div key={day}>
            <h3 className="text-sm font-semibold">{day}</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {slots.map((slot) => (
                <button
                  key={slot.id}
                  type="button"
                  aria-pressed={slot.id === selectedId}
                  onClick={() => onSelect(slot)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600 aria-pressed:border-teal-700 aria-pressed:bg-teal-700 aria-pressed:text-white"
                >
                  {formatTime(slot.start)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
