import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  errorBox,
  pageTitle,
  primaryButton,
  quietButton,
  secondaryButton,
} from '../../components/styles';
import { useAuthStore } from '../../stores/auth';
import { getAvailability, saveAvailability, type AvailabilityWindow } from './api';
import {
  clockLabel,
  DAYS,
  fingerprint,
  MAX_BLOCKS_PER_DAY,
  problemWith,
  TIMES,
  toClock,
  toMinutes,
  workingMinutes,
} from './week';

export function AvailabilityPage() {
  const user = useAuthStore((s) => s.user)!;

  if (user.role !== 'doctor') {
    return <p className="text-lg text-ink-soft">Only doctors have working hours.</p>;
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
      <title>My hours · MedBook</title>
      <h1 className={pageTitle}>My hours</h1>
      <p className="mt-2 max-w-2xl text-lg text-ink-soft">
        Your usual week, in Indian time. Saving opens these times to patients for the next 4 weeks.
        Visits already booked stay as they are.
      </p>
      {isPending && <div className="skeleton mt-8 h-96" role="status" aria-label="Loading" />}
      {isError && (
        <p role="alert" className={`${errorBox} mt-8`}>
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

  // The part of the day the timelines show: 8 am to 8 pm, or wider if someone works outside that.
  const dayStart = Math.min(8 * 60, ...blocks.map((b) => toMinutes(b.startTime)));
  const dayEnd = Math.max(20 * 60, ...blocks.map((b) => toMinutes(b.endTime)));
  const hours = workingMinutes(blocks) / 60;

  return (
    <form
      className="mt-8"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(
          blocks.map(({ dayOfWeek, startTime, endTime }) => ({ dayOfWeek, startTime, endTime })),
        );
      }}
    >
      <ul className="divide-y divide-line rounded-xl border border-line bg-white">
        {DAYS.map((day) => {
          const ofDay = blocks.filter((b) => b.dayOfWeek === day.number);
          const full =
            ofDay.length >= MAX_BLOCKS_PER_DAY || ofDay.some((b) => b.endTime === '23:30');
          return (
            <li
              key={day.number}
              className="grid grid-cols-1 gap-x-8 gap-y-3 p-4 sm:p-5 lg:grid-cols-[8rem_1fr_27rem] lg:items-start"
            >
              <h2 className="lettering text-xl lg:pt-2.5">{day.name}</h2>
              <Timeline blocks={ofDay} from={dayStart} to={dayEnd} />
              <div className="space-y-2 lg:order-last">
                {ofDay.map((block, index) => {
                  const problem = problemWith(block, blocks);
                  return (
                    <div key={block.key}>
                      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                        <TimeSelect
                          label={`${day.name} start`}
                          value={block.startTime}
                          invalid={problem !== null}
                          onChange={(startTime) => update(block.key, { startTime })}
                        />
                        <span className="text-ink-soft">to</span>
                        <TimeSelect
                          label={`${day.name} end`}
                          value={block.endTime}
                          invalid={problem !== null}
                          onChange={(endTime) => update(block.key, { endTime })}
                        />
                        <button
                          type="button"
                          className={`${quietButton} px-3 max-sm:px-1`}
                          aria-label={`Remove ${day.name} ${clockLabel(block.startTime)} to ${clockLabel(block.endTime)}`}
                          onClick={() => setBlocks((all) => all.filter((b) => b.key !== block.key))}
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          className={`${quietButton} px-3 max-sm:px-1 ${index === ofDay.length - 1 && !full ? 'max-sm:-ml-1' : 'invisible max-sm:hidden'}`}
                          aria-label={`Add another block on ${day.name}`}
                          onClick={() => addBlock(day.number)}
                        >
                          Add
                        </button>
                      </div>
                      {problem && (
                        <p role="alert" className="mt-1 text-alert">
                          {problem}
                        </p>
                      )}
                    </div>
                  );
                })}
                {ofDay.length === 0 && (
                  <button
                    type="button"
                    className={secondaryButton}
                    aria-label={`Add hours on ${day.name}`}
                    onClick={() => addBlock(day.number)}
                  >
                    Add hours
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {/* Stays in view while editing a long week. On a phone it sits above the tab bar. */}
      <div className="sticky bottom-16 bg-wall pt-4 pb-4 md:bottom-0">
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-white p-4"
          aria-live="polite"
        >
          <p className="mr-auto">
            <span className="font-semibold">
              {hours} {hours === 1 ? 'hour' : 'hours'} a week
            </span>
            <span className="text-ink-soft">, up to {hours * 2} visits</span>
            {!changed && save.data && (
              <span role="status" className="block text-enamel">
                Saved. {save.data.slotsCreated} times are open for the next 4 weeks.
              </span>
            )}
            {changed && <span className="block text-ink-soft">Not saved yet</span>}
          </p>
          {save.isError && (
            <p role="alert" className={errorBox}>
              {save.error.message}
            </p>
          )}
          {changed && (
            <button
              type="button"
              className={quietButton}
              disabled={save.isPending}
              onClick={() => setBlocks(saved.map(withKey))}
            >
              Undo changes
            </button>
          )}
          <button
            type="submit"
            className={primaryButton}
            disabled={!changed || invalid || save.isPending}
          >
            {save.isPending ? 'Saving…' : 'Save my week'}
          </button>
        </div>
      </div>
    </form>
  );
}

// One day drawn as a strip, so the shape of the week is visible without reading any numbers.
// The dropdowns beside it say the same thing in words, so screen readers skip this.
function Timeline({ blocks, from, to }: { blocks: Block[]; from: number; to: number }) {
  const percent = (minutes: number) => ((minutes - from) / (to - from)) * 100;
  const marks: number[] = [];
  for (let m = Math.ceil(from / 180) * 180; m <= to; m += 180) marks.push(m);

  return (
    <div aria-hidden="true" className="lg:pt-1">
      <div className="relative h-9 overflow-hidden rounded-md bg-wall">
        {marks.map((m) => (
          <span
            key={m}
            className="absolute inset-y-0 w-px bg-dado"
            style={{ left: `${percent(m)}%` }}
          />
        ))}
        {blocks.map((b) => {
          const start = toMinutes(b.startTime);
          const length = toMinutes(b.endTime) - start;
          if (length <= 0) return null; // backwards block: the error text explains it
          const problem = problemWith(b, blocks) !== null;
          return (
            <span
              key={b.key}
              className={`absolute inset-y-0 rounded-md transition-[left,width] duration-200 motion-reduce:transition-none ${problem ? 'bg-alert/70' : 'bg-enamel'}`}
              style={{ left: `${percent(start)}%`, width: `${(length / (to - from)) * 100}%` }}
            />
          );
        })}
      </div>
      <div className="relative mt-1 h-5 text-sm text-ink-soft">
        {marks.map((m) => {
          const at = percent(m);
          // Keep the first and last labels inside the strip instead of hanging over the edge.
          const shift = at < 3 ? '0%' : at > 97 ? '-100%' : '-50%';
          return (
            <span
              key={m}
              className="absolute whitespace-nowrap"
              style={{ left: `${at}%`, transform: `translateX(${shift})` }}
            >
              {clockLabel(toClock(m)).replace(':00', '')}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function TimeSelect({
  label,
  value,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-11 min-w-0 flex-1 basis-24 rounded-md border border-line bg-white px-2.5 max-sm:px-1.5 text-base font-medium hover:border-enamel/50 aria-invalid:border-alert"
    >
      {TIMES.map((time) => (
        <option key={time} value={time}>
          {clockLabel(time)}
        </option>
      ))}
    </select>
  );
}
