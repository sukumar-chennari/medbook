import { useState } from 'react';
import { clinicClock, clinicToday, dateParts, formatTime } from '../../lib/clinic-time';
import { SlotButton, type WeekProps } from './SlotButton';

const PARTS_OF_DAY = [
  { name: 'Morning', from: '00:00', to: '12:00' },
  { name: 'Afternoon', from: '12:00', to: '17:00' },
  { name: 'Evening', from: '17:00', to: '24:00' },
];

// The same week on a phone, where seven columns of times do not fit: first a day, then a time.
export function DayByDay({ dates, slotsOn, loading, selectedId, onSelect }: WeekProps) {
  const today = clinicToday();
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  // Until a day is picked, open the first one that has something free.
  const openDay = pickedDay ?? dates.find((date) => slotsOn(date).length > 0);
  const times = openDay ? slotsOn(openDay) : [];

  return (
    <div>
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Days">
        {dates.map((date) => {
          const { weekday, day, month } = dateParts(date);
          const free = slotsOn(date).length;
          return (
            <button
              key={date}
              type="button"
              disabled={free === 0}
              aria-pressed={date === openDay}
              aria-label={`${weekday} ${day} ${month}${date === today ? ', today' : ''}, ${free} free`}
              onClick={() => {
                setPickedDay(date);
                onSelect(null); // the chosen time is no longer on the screen
              }}
              className="flex flex-col items-center rounded-xl py-2 leading-tight transition-colors disabled:cursor-not-allowed disabled:text-ink-soft aria-pressed:bg-mist"
            >
              <span className="text-xs text-ink-soft">{date === today ? 'Today' : weekday}</span>
              <span className={`text-xl tracking-tight ${free > 0 ? 'font-semibold' : ''}`}>
                {day}
              </span>
              {/* A green dot: this day has free times. */}
              <span
                className={`mt-1 size-1.5 rounded-full ${free > 0 ? 'bg-free-solid' : 'bg-transparent'}`}
              />
            </button>
          );
        })}
      </div>

      <div className="mt-5 space-y-5" aria-live="polite">
        {loading && <div className="skeleton h-28" />}
        {pickedDay && !loading && times.length === 0 && (
          <p className="text-ink-soft">That day has just filled up. Pick another day.</p>
        )}
        {PARTS_OF_DAY.map((part) => {
          const slots = times.filter((s) => {
            const clock = clinicClock(s.start);
            return clock >= part.from && clock < part.to;
          });
          if (slots.length === 0) return null;
          return (
            <section key={part.name}>
              <h3 className="mb-2 text-sm font-medium text-ink-soft">{part.name}</h3>
              <div className="grid grid-cols-3 gap-2">
                {slots.map((slot) => (
                  <SlotButton
                    key={slot.id}
                    slot={slot}
                    label={formatTime(slot.start)}
                    selected={slot.id === selectedId}
                    onSelect={onSelect}
                    className="min-h-12"
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
