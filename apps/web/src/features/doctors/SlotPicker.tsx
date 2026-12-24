import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { errorBox, secondaryButton } from '../../components/styles';
import { addDays, clinicDateOf, clinicToday, dateParts, daysBetween } from '../../lib/clinic-time';
import { ApiError } from '../../lib/api';
import { useRoomForWeek } from '../../lib/useMediaQuery';
import { listSlots, type Slot } from './api';
import { DayByDay } from './DayByDay';
import { WeekGrid } from './WeekGrid';

// The API creates slots 4 weeks ahead, so there is nothing to see after week 4.
const WEEKS = 4;

interface SlotPickerProps {
  title: string;
  doctorId: string;
  nextFreeAt?: string | null;
  selectedId: string | null;
  onSelect: (slot: Slot | null) => void;
}

// Free times, one week at a time. Used both for booking and for rescheduling.
export function SlotPicker({ title, doctorId, nextFreeAt, selectedId, onSelect }: SlotPickerProps) {
  const today = clinicToday();
  // Open the week that has the first free time, so nobody starts on an empty calendar.
  const [week, setWeek] = useState(() => {
    if (!nextFreeAt) return 0;
    const wanted = Math.floor(daysBetween(today, clinicDateOf(nextFreeAt)) / 7);
    return Math.min(Math.max(wanted, 0), WEEKS - 1);
  });
  const Week = useRoomForWeek() ? WeekGrid : DayByDay;

  const from = addDays(today, week * 7);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(from, i));

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['slots', doctorId, from],
    queryFn: () => listSlots(doctorId, from, dates[6]),
    staleTime: 0, // other patients are booking too, so always check again
  });

  // Group the flat list into days: { "2026-12-28": [10:00, 10:30, ...] }
  const byDate = new Map<string, Slot[]>();
  for (const slot of data?.slots ?? []) {
    const date = clinicDateOf(slot.start);
    byDate.set(date, [...(byDate.get(date) ?? []), slot]);
  }

  // Another week takes the chosen time off the screen, so forget it.
  function goToWeek(next: number) {
    setWeek(next);
    onSelect(null);
  }

  const first = dateParts(dates[0]);
  const last = dateParts(dates[6]);
  const range = `${first.day}${first.month === last.month ? '' : ` ${first.month}`} to ${last.day} ${last.month}`;

  return (
    <section>
      <div className="mb-4 flex items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold tracking-tight">{title}</h2>
        <p className="mr-1 text-ink-soft" aria-live="polite">
          {range}
        </p>
        <button
          type="button"
          className={`${secondaryButton} px-2.5`}
          disabled={week === 0}
          onClick={() => goToWeek(week - 1)}
          aria-label="Earlier week"
        >
          <Icon name="left" className="size-4.5" />
        </button>
        <button
          type="button"
          className={`${secondaryButton} px-2.5`}
          disabled={week === WEEKS - 1}
          onClick={() => goToWeek(week + 1)}
          aria-label="Later week"
        >
          <Icon name="right" className="size-4.5" />
        </button>
      </div>

      {isError ? (
        <p role="alert" className={errorBox}>
          {/* Someone moving a visit knows this doctor, so "no doctor with this id" would confuse. */}
          {error instanceof ApiError && error.code === 'DOCTOR_NOT_FOUND'
            ? 'This doctor is not taking new visits right now.'
            : error.message}
        </p>
      ) : (
        <Week
          key={from}
          dates={dates}
          slotsOn={(date) => byDate.get(date) ?? []}
          loading={isPending}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      )}
      <p className="mt-3 text-sm text-ink-soft" aria-live="polite">
        {isError
          ? ''
          : data?.slots.length === 0
            ? `Nothing is free this week.${week < WEEKS - 1 ? ' Try a later one.' : ''}`
            : 'All times are Indian time.'}
      </p>
    </section>
  );
}
