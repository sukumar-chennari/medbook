import { formatLongDay } from '../../lib/clinic-time';
import type { Slot } from './api';

// What both ways of drawing a week need to know.
export interface WeekProps {
  dates: string[]; // seven days, "2026-12-24"
  slotsOn: (date: string) => Slot[];
  loading: boolean;
  selectedId: string | null;
  onSelect: (slot: Slot | null) => void;
}

// One free time. Green says "free"; the chosen one turns to ink.
export function SlotButton({
  slot,
  label,
  selected,
  onSelect,
  className,
}: {
  slot: Slot;
  label: string;
  selected: boolean;
  onSelect: (slot: Slot) => void;
  className: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${formatLongDay(slot.start)}, ${label}`}
      onClick={() => onSelect(slot)}
      className={`rounded-lg bg-free-tint font-medium text-free tabular-nums transition-colors hover:bg-free-hover aria-pressed:bg-ink aria-pressed:text-page ${className}`}
    >
      {label}
    </button>
  );
}
