import { clinicClock, clinicToday, dateParts, formatTime } from '../../lib/clinic-time';
import { SlotButton, type WeekProps } from './SlotButton';

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

// The whole week side by side, for screens with room for it. Every row is one time of day, so
// 11:00 is at the same height in each column and a gap means somebody else has that time.
export function WeekGrid({ dates, slotsOn, loading, selectedId, onSelect }: WeekProps) {
  const today = clinicToday();
  // Every clock time that is free on at least one day: ["10:00", "10:30", "17:00", ...]
  const rows = [...new Set(dates.flatMap(slotsOn).map((s) => clinicClock(s.start)))].sort();

  return (
    <div className="grid grid-cols-7 divide-x divide-line overflow-hidden rounded-2xl border border-line">
      {dates.map((date) => {
        const { weekday, day, month } = dateParts(date);
        const byClock = new Map(slotsOn(date).map((s) => [clinicClock(s.start), s]));
        const empty = !loading && byClock.size === 0;
        return (
          <div
            key={date}
            role="group"
            aria-label={`${weekday} ${day} ${month}, ${byClock.size} free`}
            className={`min-h-52 px-1.5 pt-3 pb-3 xl:px-2 ${empty ? 'bg-mist/60 text-ink-soft' : ''}`}
          >
            <p aria-hidden="true" className="mb-3 text-center leading-tight">
              <span className="block text-sm text-ink-soft">
                {date === today ? 'Today' : weekday}
              </span>
              <span className={`block text-xl tracking-tight ${empty ? '' : 'font-semibold'}`}>
                {day}
              </span>
            </p>
            <div className="space-y-1.5">
              {loading && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-10" />)}
              {rows.map((clock, i) => {
                const slot = byClock.get(clock);
                // A break in the day (morning, then evening) gets a little air above it.
                const afterBreak = i > 0 && minutes(clock) - minutes(rows[i - 1]) > 60;
                const space = afterBreak ? 'mt-5' : '';
                return slot ? (
                  <SlotButton
                    key={clock}
                    slot={slot}
                    label={formatTime(slot.start)}
                    selected={slot.id === selectedId}
                    onSelect={onSelect}
                    className={`block h-10 w-full text-sm ${space}`}
                  />
                ) : (
                  <div key={clock} className={`h-10 ${space}`} />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
