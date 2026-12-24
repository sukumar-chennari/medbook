import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Pager } from '../../components/Pager';
import { errorBox, page as pageBox, pageTitle, primaryButton } from '../../components/styles';
import { addDays, clinicToday } from '../../lib/clinic-time';
import { useAuthStore } from '../../stores/auth';
import { listAppointments, type ListParams } from './api';
import { AppointmentCard } from './AppointmentCard';

const PAGE_SIZE = 10;

type View = 'today' | 'upcoming' | 'all';

// Each tab is just a different set of filters for the same endpoint.
function filtersFor(view: View): Pick<ListParams, 'from' | 'to' | 'status'> {
  const today = clinicToday();
  if (view === 'today') return { from: today, to: today };
  if (view === 'upcoming') return { from: today, status: 'booked' };
  // The API allows at most 366 days at a time: six months back and six months ahead.
  return { from: addDays(today, -180), to: addDays(today, 180) };
}

const labels: Record<View, string> = { today: 'Today', upcoming: 'Upcoming', all: 'All' };

const emptyText: Record<View, string> = {
  today: 'Nobody is booked today.',
  upcoming: 'No visits coming up.',
  all: 'No visits in the last six months or the next six.',
};

export function AppointmentsPage() {
  const user = useAuthStore((s) => s.user)!;
  const location = useLocation();
  // Set by the doctor page right after a booking.
  const bookedId = (location.state as { bookedId?: string } | null)?.bookedId;
  const isDoctor = user.role === 'doctor';
  const views: View[] = isDoctor ? ['today', 'upcoming', 'all'] : ['upcoming', 'all'];
  const [view, setView] = useState<View>(views[0]);
  const [page, setPage] = useState(1);
  const title = isDoctor ? 'My patients' : 'My visits';

  const { data, isPending, isError, error, isPlaceholderData } = useQuery({
    // The user id is part of the key, so one person can never be shown another's cached list.
    queryKey: ['appointments', user.id, view, page],
    queryFn: () => listAppointments({ ...filtersFor(view), page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  // Say "booked" only while that appointment really is booked: cancelling or moving it hides this.
  const justBooked = data?.appointments.some((a) => a.id === bookedId && a.status === 'booked');

  // The list is sorted by time, so the first booked visit still to come is the next one.
  const next =
    view !== 'all' && page === 1
      ? data?.appointments.find((a) => a.status === 'booked' && new Date(a.start) > new Date())
      : undefined;
  const others = data?.appointments.filter((a) => a !== next) ?? [];

  return (
    <div className={pageBox}>
      <title>{`${title} · MedBook`}</title>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className={pageTitle}>{title}</h1>
        <div
          className="flex rounded-lg bg-mist p-1 max-sm:w-full"
          role="group"
          aria-label="Which visits to show"
        >
          {views.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === view}
              onClick={() => {
                setView(v);
                setPage(1);
              }}
              className="min-h-9 flex-1 rounded-md px-4 font-medium text-ink-soft hover:text-ink aria-pressed:bg-page aria-pressed:text-ink aria-pressed:shadow-sm"
            >
              {labels[v]}
            </button>
          ))}
        </div>
      </div>

      {justBooked && (
        <p role="status" className="mt-6 rounded-lg bg-free-tint px-4 py-3 font-medium text-free">
          Your visit is booked.
        </p>
      )}

      <div className="mt-6" aria-live="polite" aria-busy={isPending}>
        {isPending && (
          <div className="space-y-4">
            <span className="sr-only">Loading visits</span>
            <div className="skeleton h-52" />
            <div className="skeleton h-20" />
          </div>
        )}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.appointments.length === 0 && (
          <div className="py-10">
            <p className="text-lg font-medium">{emptyText[view]}</p>
            {!isDoctor && (
              <Link to="/" className={`${primaryButton} mt-5`}>
                Find a doctor
              </Link>
            )}
          </div>
        )}
        {data && data.appointments.length > 0 && (
          <>
            <div className={`transition-opacity ${isPlaceholderData ? 'opacity-50' : ''}`}>
              {next && <AppointmentCard key={next.id} appointment={next} next />}
              {others.length > 0 && (
                <ul className="mt-5 divide-y divide-line overflow-hidden rounded-2xl border border-line">
                  {others.map((a) => (
                    <li key={a.id}>
                      <AppointmentCard appointment={a} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Pager
              page={data.page}
              total={data.total}
              limit={data.limit}
              busy={isPlaceholderData}
              onChange={setPage}
            />
          </>
        )}
      </div>
    </div>
  );
}
