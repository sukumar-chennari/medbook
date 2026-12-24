import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Icon } from '../../components/Icon';
import {
  errorBox,
  inkPrimaryButton,
  page,
  pageTitle,
  secondaryButton,
} from '../../components/styles';
import { dateParts, longDayOf, shortDay } from '../../lib/clinic-time';
import { getStats, type DoctorStatus, type Stats } from './api';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function OverviewPage() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: getStats,
  });

  return (
    <div className={page}>
      <title>Overview · MedBook</title>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className={pageTitle}>Overview</h1>
        <Link to="/admin/doctors/new" className={secondaryButton}>
          Add a doctor
        </Link>
      </div>

      {isPending && (
        <div role="status" aria-label="Loading" className="mt-6 space-y-5">
          <div className="skeleton h-44" />
          <div className="skeleton h-80" />
        </div>
      )}
      {isError && (
        <p role="alert" className={`${errorBox} mt-6`}>
          {error.message}
        </p>
      )}
      {data && (
        <>
          <TodayCard day={data.days[0]} />
          <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-[1fr_19rem]">
            <Week days={data.days} />
            <People stats={data} />
          </div>
        </>
      )}
    </div>
  );
}

function TodayCard({ day }: { day: Stats['days'][number] }) {
  return (
    <section className="on-ink mt-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-6 rounded-2xl p-5 sm:p-7">
      <div>
        <p className="opacity-75">{longDayOf(day.date)}</p>
        <p className="title mt-1 text-3xl sm:text-5xl">
          {day.visits === 0 ? 'No visits today' : `${plural(day.visits, 'visit', 'visits')} today`}
        </p>
        <p className="mt-3 opacity-75">
          {day.free === 0
            ? 'Nothing is free any more today.'
            : `${plural(day.free, 'time', 'times')} can still be booked today.`}
        </p>
      </div>
      <Link to={`/admin/visits?day=${day.date}`} className={`${inkPrimaryButton} min-h-11`}>
        See today&rsquo;s visits
      </Link>
    </section>
  );
}

// One row per day: a bar for the shape of the week, and the two numbers next to it, so nothing
// has to be guessed from a length or a colour. The column heads are the legend.
function Week({ days }: { days: Stats['days'] }) {
  // All bars share one scale: the fullest day is as wide as the column.
  const longest = Math.max(1, ...days.map((day) => day.visits + day.free));
  const columns =
    'grid grid-cols-[4.75rem_1fr_4rem_2.5rem] items-center gap-x-2 px-1 sm:grid-cols-[5.5rem_1fr_4rem_3rem] sm:gap-x-3 sm:px-3';

  return (
    <section aria-labelledby="week-title">
      <h2 id="week-title" className="text-lg font-semibold tracking-tight">
        The next 7 days
      </h2>
      <div className={`${columns} mt-4 pb-2 text-sm text-ink-soft`} aria-hidden="true">
        <span className="col-start-3 flex items-center justify-end gap-1.5">
          <span className="size-2.5 shrink-0 rounded-xs bg-ink" /> Booked
        </span>
        <span className="flex items-center justify-end gap-1.5">
          <span className="size-2.5 shrink-0 rounded-xs bg-free-solid" /> Free
        </span>
      </div>
      <ul className="border-t border-line pt-1">
        {days.map(({ date, visits, free }) => {
          const { day, month } = dateParts(date);
          const width = (count: number) => ({ width: `${(count / longest) * 100}%` });
          return (
            <li key={date}>
              <Link
                to={`/admin/visits?day=${date}`}
                aria-label={`${longDayOf(date)}: ${visits} booked, ${free} free`}
                className={`${columns} min-h-12 rounded-lg hover:bg-mist`}
              >
                <span className="leading-tight">
                  <span className="block font-medium">{shortDay(date)}</span>
                  <span className="text-sm text-ink-soft">
                    {day} {month}
                  </span>
                </span>
                {/* The 2px gap keeps the two parts apart without relying on their colours. */}
                <span className="flex h-3.5 gap-0.5">
                  {visits > 0 && (
                    <span className="min-w-1 last:rounded-r-sm bg-ink" style={width(visits)} />
                  )}
                  {free > 0 && (
                    <span className="min-w-1 last:rounded-r-sm bg-free-solid" style={width(free)} />
                  )}
                </span>
                <span
                  className={`text-right tabular-nums ${visits ? 'font-semibold' : 'text-ink-soft'}`}
                >
                  {visits}
                </span>
                <span className="text-right text-ink-soft tabular-nums">{free}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const groups: { status: DoctorStatus; label: string; hint: string }[] = [
  { status: 'active', label: 'Active', hint: 'Patients can book them' },
  { status: 'invited', label: 'Invited', hint: 'No password chosen yet' },
  { status: 'off', label: 'Switched off', hint: 'Hidden from patients' },
];

function People({ stats }: { stats: Stats }) {
  return (
    <section aria-labelledby="people-title">
      <h2 id="people-title" className="text-lg font-semibold tracking-tight">
        Doctors
      </h2>
      <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line">
        {groups.map(({ status, label, hint }) => (
          <li key={status}>
            <Link
              to={`/admin/doctors?status=${status}`}
              className="flex items-center gap-3 p-4 -outline-offset-2 hover:bg-mist"
            >
              <span className="flex-1 leading-snug">
                <span className="block font-medium">{label}</span>
                <span className="text-sm text-ink-soft">{hint}</span>
              </span>
              <span className="text-xl font-semibold">{stats.doctors[status]}</span>
              <Icon name="right" className="size-4 text-ink-soft" />
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-ink-soft">
        {plural(stats.patients, 'patient has', 'patients have')} an account.
      </p>
    </section>
  );
}
