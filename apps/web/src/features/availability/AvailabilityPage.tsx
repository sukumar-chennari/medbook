import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorBox, primaryButton, secondaryButton } from '../../components/styles';
import { useAuthStore } from '../../stores/auth';
import { getAvailability, saveAvailability, type AvailabilityWindow } from './api';
import {
  DAYS,
  fingerprint,
  MAX_BLOCKS_PER_DAY,
  problemWith,
  TIMES,
  toClock,
  toMinutes,
} from './week';

export function AvailabilityPage() {
  const user = useAuthStore((s) => s.user)!;

  if (user.role !== 'doctor') {
    return <p className="text-slate-500">Only doctors have working hours.</p>;
  }
  return <DoctorHours doctorId={user.id} />;
}

function DoctorHours({ doctorId }: { doctorId: string }) {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['availability', doctorId],
    queryFn: getAvailability,
  });

  return (
    <div>
      <h1 className="text-2xl font-bold">My hours</h1>
      <p className="mt-1 text-sm text-slate-600">
        Your usual week, in Indian time. Patients book 30 minute visits inside these blocks. Saving
        rebuilds your free times for the next 4 weeks; existing bookings are not changed.
      </p>
      {isPending && <p className="mt-5 text-slate-500">Loading…</p>}
      {isError && (
        <p role="alert" className={`${errorBox} mt-5`}>
          {error.message}
        </p>
      )}
      {/* The editor is only created once the saved week is here, so it can start from it. */}
      {data && <WeekEditor doctorId={doctorId} saved={data.windows} />}
    </div>
  );
}

// A block being edited. `key` only tells React which row is which.
type Block = AvailabilityWindow & { key: string };

const withKey = (w: AvailabilityWindow): Block => ({ ...w, key: crypto.randomUUID() });

function WeekEditor({ doctorId, saved }: { doctorId: string; saved: AvailabilityWindow[] }) {
  const queryClient = useQueryClient();
  // The draft is a local copy. Nothing reaches the server until Save.
  const [blocks, setBlocks] = useState<Block[]>(() => saved.map(withKey));

  const save = useMutation({
    mutationFn: saveAvailability,
    onSuccess: ({ windows }) => {
      queryClient.setQueryData(['availability', doctorId], { windows });
      void queryClient.invalidateQueries({ queryKey: ['slots', doctorId] });
    },
  });

  const changed = fingerprint(blocks) !== fingerprint(saved);
  const invalid = blocks.some((b) => problemWith(b, blocks) !== null);

  function update(key: string, change: Partial<AvailabilityWindow>) {
    setBlocks((all) => all.map((b) => (b.key === key ? { ...b, ...change } : b)));
  }

  function addBlock(day: number) {
    const ofDay = blocks.filter((b) => b.dayOfWeek === day);
    // The first block is a normal morning; later ones start where the last one ends.
    const latestEnd = ofDay
      .map((b) => b.endTime)
      .sort()
      .at(-1);
    const start = latestEnd ? toMinutes(latestEnd) : toMinutes('10:00');
    const end = Math.min(start + (latestEnd ? 120 : 180), toMinutes('23:30'));
    setBlocks((all) => [
      ...all,
      withKey({ dayOfWeek: day, startTime: toClock(start), endTime: toClock(end) }),
    ]);
  }

  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(
          blocks.map(({ dayOfWeek, startTime, endTime }) => ({ dayOfWeek, startTime, endTime })),
        );
      }}
    >
      <ul className="divide-y divide-slate-200 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        {DAYS.map((day) => {
          const ofDay = blocks.filter((b) => b.dayOfWeek === day.number);
          const full =
            ofDay.length >= MAX_BLOCKS_PER_DAY || ofDay.some((b) => b.endTime === '23:30');
          return (
            <li key={day.number} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
              <h2 className="w-28 shrink-0 pt-1.5 text-sm font-semibold">{day.name}</h2>
              <div className="flex-1 space-y-2">
                {ofDay.length === 0 && <p className="pt-1.5 text-sm text-slate-500">Not working</p>}
                {ofDay.map((block) => {
                  const problem = problemWith(block, blocks);
                  return (
                    <div key={block.key}>
                      <div className="flex flex-wrap items-center gap-2">
                        <TimeSelect
                          label={`${day.name} start`}
                          value={block.startTime}
                          onChange={(startTime) => update(block.key, { startTime })}
                        />
                        <span className="text-sm text-slate-500">to</span>
                        <TimeSelect
                          label={`${day.name} end`}
                          value={block.endTime}
                          onChange={(endTime) => update(block.key, { endTime })}
                        />
                        <button
                          type="button"
                          className={secondaryButton}
                          aria-label={`Remove ${day.name} ${block.startTime} to ${block.endTime}`}
                          onClick={() => setBlocks((all) => all.filter((b) => b.key !== block.key))}
                        >
                          Remove
                        </button>
                      </div>
                      {problem && (
                        <p role="alert" className="mt-1 text-sm text-red-600">
                          {problem}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                className={secondaryButton}
                disabled={full}
                aria-label={`Add hours on ${day.name}`}
                onClick={() => addBlock(day.number)}
              >
                Add hours
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-3" aria-live="polite">
        <button
          type="submit"
          className={primaryButton}
          disabled={!changed || invalid || save.isPending}
        >
          {save.isPending ? 'Saving…' : 'Save my week'}
        </button>
        {changed && <span className="text-sm text-slate-600">You have unsaved changes.</span>}
        {!changed && save.data && (
          <span role="status" className="text-sm text-teal-800">
            Saved. {save.data.slotsCreated} free times are open for the next 4 weeks.
          </span>
        )}
        {save.isError && (
          <span role="alert" className={errorBox}>
            {save.error.message}
          </span>
        )}
      </div>
    </form>
  );
}

function TimeSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
    >
      {TIMES.map((time) => (
        <option key={time} value={time}>
          {time}
        </option>
      ))}
    </select>
  );
}
