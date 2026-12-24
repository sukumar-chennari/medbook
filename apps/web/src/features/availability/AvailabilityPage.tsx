import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  errorBox,
  inkPrimaryButton,
  inkSecondaryButton,
  page,
  pageTitle,
  quietButton,
  secondaryButton,
} from '../../components/styles';
import { useAuthStore } from '../../stores/auth';
import { getAvailability, saveAvailability, type AvailabilityWindow } from './api';
import { CopyDayPanel } from './CopyDayPanel';
import {
  clockLabel,
  copyDay,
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
    return <p className={`${page} text-ink-soft`}>Only doctors have working hours.</p>;
  }
  return <DoctorHours doctorId={user.id} />;
}

function DoctorHours({ doctorId }: { doctorId: string }) {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['availability', doctorId],
    queryFn: getAvailability,
  });

  return (
    <div className={page}>
      <title>My hours · MedBook</title>
      <h1 className={pageTitle}>My hours</h1>
      <p className="mt-2 max-w-2xl text-ink-soft">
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
  // The day whose "Copy to other days" row is open. One at a time.
  const [copying, setCopying] = useState<number | null>(null);

  const save = useMutation({
    mutationFn: saveAvailability,
    onSuccess: ({ windows }) => {
      queryClient.setQueryData(['availability', doctorId], { windows });
      void queryClient.invalidateQueries({ queryKey: ['slots', doctorId] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', doctorId] });
      void queryClient.invalidateQueries({ queryKey: ['doctors'] });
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

  function closeCopy(day: number) {
    setCopying(null);
    // The row is gone, so a keyboard user goes back to the button that opened it.
    document.getElementById(`copy-${day}`)?.focus();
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
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {DAYS.map((day) => {
          const ofDay = blocks.filter((b) => b.dayOfWeek === day.number);
          const full =
            ofDay.length >= MAX_BLOCKS_PER_DAY || ofDay.some((b) => b.endTime === '23:30');
          return (
            <li
              key={day.number}
              className="grid grid-cols-1 gap-x-8 gap-y-3 p-4 sm:p-5 lg:grid-cols-[8rem_1fr_27rem] lg:items-start"
            >
              <div className="flex items-center justify-between lg:block lg:pt-2">
                <h2 className="font-medium">{day.name}</h2>
                {ofDay.length > 0 && (
                  <button
                    id={`copy-${day.number}`}
                    type="button"
                    className="rounded-sm text-sm text-ink-soft underline decoration-edge underline-offset-4 hover:text-ink hover:decoration-ink max-lg:min-h-10"
                    aria-label={`Copy ${day.name} to other days`}
                    aria-expanded={copying === day.number}
                    onClick={() => setCopying(copying === day.number ? null : day.number)}
                  >
                    Copy to other days
                  </button>
                )}
              </div>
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
                        <p role="alert" className="mt-1 text-sm text-alert">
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
              {copying === day.number && ofDay.length > 0 && (
                <CopyDayPanel
                  from={day}
                  week={blocks}
                  disabled={ofDay.some((b) => problemWith(b, blocks) !== null)}
                  onCopy={(to) => {
                    setBlocks((all) => copyDay(all, day.number, to, withKey));
                    closeCopy(day.number);
                  }}
                  onClose={() => closeCopy(day.number)}
                />
              )}
            </li>
          );
        })}
      </ul>

      {/* While something is unsaved, this turns to ink and stays in view. */}
      {save.isError && (
        <p role="alert" className={`${errorBox} mt-4`}>
          {save.error.message}
        </p>
      )}
      <div
        className={`bottom-20 z-10 mt-5 flex flex-wrap items-center gap-x-3 gap-y-3 rounded-2xl p-4 sm:pl-6 md:bottom-4 ${
          changed
            ? 'on-ink sticky shadow-xl'
            : `border border-line bg-page ${save.isSuccess ? 'sticky' : ''}`
        }`}
      >
        <p className="mr-auto leading-snug" aria-live="polite">
          <span className="block font-semibold">
            {hours} {hours === 1 ? 'hour' : 'hours'} a week, up to {hours * 2} visits
          </span>
          {changed && <span className="text-sm opacity-75">Not saved yet</span>}
          {!changed && save.data && (
            <span className="text-sm text-free">
              Saved. {save.data.slotsCreated} times are open for the next 4 weeks.
            </span>
          )}
        </p>
        {changed && (
          <>
            <button
              type="button"
              className={inkSecondaryButton}
              disabled={save.isPending}
              onClick={() => {
                setBlocks(saved.map(withKey));
                setCopying(null);
              }}
            >
              Undo changes
            </button>
            <button type="submit" className={inkPrimaryButton} disabled={invalid || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save my week'}
            </button>
          </>
        )}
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
      <div className="relative h-9 overflow-hidden rounded-lg bg-mist">
        {marks.map((m) => (
          <span
            key={m}
            className="absolute inset-y-0 w-px bg-line"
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
              className={`absolute inset-y-0 rounded-lg transition-[left,width] duration-200 motion-reduce:transition-none ${problem ? 'bg-alert' : 'bg-free-solid'}`}
              style={{ left: `${percent(start)}%`, width: `${(length / (to - from)) * 100}%` }}
            />
          );
        })}
      </div>
      <div className="relative mt-1 h-5 text-xs text-ink-soft">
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
      className="min-h-11 min-w-0 flex-1 basis-24 rounded-lg border border-edge bg-page px-2.5 max-sm:px-1.5 text-base hover:border-ink-soft aria-invalid:border-alert"
    >
      {TIMES.map((time) => (
        <option key={time} value={time}>
          {clockLabel(time)}
        </option>
      ))}
    </select>
  );
}
