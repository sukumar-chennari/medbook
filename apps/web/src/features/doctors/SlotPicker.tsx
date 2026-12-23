import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { errorBox, secondaryButton } from '../../components/styles';
import {
  addDays,
  clinicDateOf,
  clinicHour,
  clinicToday,
  dateParts,
  formatTime,
} from '../../lib/clinic-time';
import { listSlots, type Slot } from './api';

// The API creates slots 4 weeks ahead, so there is nothing to see after week 4.
const WEEKS = 4;

const PARTS_OF_DAY = [
  { name: 'Morning', from: 0, to: 12 },
  { name: 'Afternoon', from: 12, to: 17 },
  { name: 'Evening', from: 17, to: 24 },
];

interface SlotPickerProps {
  doctorId: string;
  selectedId: string | null;
  onSelect: (slot: Slot | null) => void;
}

// First a day, then a time. Used both for booking and for rescheduling.
export function SlotPicker({ doctorId, selectedId, onSelect }: SlotPickerProps) {
  const today = clinicToday();
  const [week, setWeek] = useState(0);
  const [pickedDay, setPickedDay] = useState<string | null>(null);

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
  // Until a day is picked, open the first one that has something free.
  const openDay = pickedDay ?? dates.find((d) => byDate.has(d)) ?? null;
  const times = openDay ? (byDate.get(openDay) ?? []) : [];

  // Changing the day or week takes the chosen time off the screen, so forget it.
  function goToWeek(next: number) {
    setWeek(next);
    setPickedDay(null);
    onSelect(null);
  }
  function goToDay(date: string) {
    setPickedDay(date);
    onSelect(null);
  }

  const first = dateParts(dates[0]);
  const last = dateParts(dates[6]);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className={`${secondaryButton} px-3`}
          disabled={week === 0}
          onClick={() => goToWeek(week - 1)}
          aria-label="Earlier week"
        >
          <Icon name="left" />
        </button>
        <p className="font-semibold" aria-live="polite">
          {first.day} {first.month} to {last.day} {last.month}
        </p>
        <button
          type="button"
          className={`${secondaryButton} px-3`}
          disabled={week === WEEKS - 1}
          onClick={() => goToWeek(week + 1)}
          aria-label="Later week"
        >
          <Icon name="right" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 sm:gap-2" role="group" aria-label="Days">
        {dates.map((date) => {
          const { weekday, day, month } = dateParts(date);
          const free = byDate.get(date)?.length ?? 0;
          return (
            <button
              key={date}
              type="button"
              disabled={free === 0}
              aria-pressed={date === openDay}
              aria-label={`${weekday} ${day} ${month}${date === today ? ', today' : ''}, ${free} free`}
              onClick={() => goToDay(date)}
              className="relative flex flex-col items-center rounded-lg border border-line bg-white pt-2.5 pb-2 text-enamel enabled:hover:border-enamel disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent disabled:text-ink-soft aria-pressed:border-enamel aria-pressed:bg-enamel aria-pressed:text-white"
            >
              {date === today && (
                <span className="absolute inset-x-3 top-0 h-1 rounded-b-sm bg-marigold" />
              )}
              <span className="text-sm font-medium">{date === today ? 'Today' : weekday}</span>
              <span className="lettering text-xl sm:text-2xl">{day}</span>
              <span className="text-xs font-medium sm:text-sm">
                {isPending ? '…' : free === 0 ? 'None' : free}
                {free > 0 && <span className="max-sm:hidden"> free</span>}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-6 space-y-5" aria-live="polite">
        {isPending && <div className="skeleton h-28" />}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.slots.length === 0 && (
          <p className="text-ink-soft">
            Nothing free this week.{week < WEEKS - 1 && ' Try a later week.'}
          </p>
        )}
        {data && data.slots.length > 0 && times.length === 0 && (
          <p className="text-ink-soft">That day has just filled up. Pick another day.</p>
        )}
        {PARTS_OF_DAY.map((part) => {
          const slots = times.filter((s) => {
            const hour = clinicHour(s.start);
            return hour >= part.from && hour < part.to;
          });
          if (slots.length === 0) return null;
          return (
            <section key={part.name}>
              <h3 className="font-semibold">{part.name}</h3>
              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]">
                {slots.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    aria-pressed={slot.id === selectedId}
                    onClick={() => onSelect(slot)}
                    className="min-h-12 rounded-md border border-line bg-white font-semibold text-enamel tabular-nums hover:border-enamel aria-pressed:border-enamel aria-pressed:bg-enamel aria-pressed:text-white"
                  >
                    {formatTime(slot.start)}
                  </button>
                ))}
              </div>
            </section>
          );
        })}
        {times.length > 0 && <p className="text-sm text-ink-soft">All times are Indian time.</p>}
      </div>
    </div>
  );
}
