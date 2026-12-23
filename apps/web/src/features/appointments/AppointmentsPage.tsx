import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Pager } from '../../components/Pager';
import { errorBox, pageTitle, primaryButton } from '../../components/styles';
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
  const title = isDoctor ? 'My patients' : 'My appointments';

  const { data, isPending, isError, error, isPlaceholderData } = useQuery({
    // The user id is part of the key, so one person can never be shown another's cached list.
    queryKey: ['appointments', user.id, view, page],
    queryFn: () => listAppointments({ ...filtersFor(view), page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  // Say "booked" only while that appointment really is booked: cancelling or moving it hides this.
  const justBooked = data?.appointments.some((a) => a.id === bookedId && a.status === 'booked');

  return (
    <div className="mx-auto max-w-4xl">
      <title>{`${title} · MedBook`}</title>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className={pageTitle}>{title}</h1>
        <div
          className="flex rounded-lg bg-dado p-1 max-sm:w-full"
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
              className="min-h-10 flex-1 rounded-md px-5 font-semibold text-ink hover:text-enamel aria-pressed:bg-white aria-pressed:text-enamel"
            >
              {labels[v]}
            </button>
          ))}
        </div>
      </div>

      {justBooked && (
        <p
          role="status"
          className="mt-6 rounded-md bg-enamel-tint px-4 py-3 font-semibold text-enamel-deep"
        >
          Your visit is booked.
        </p>
      )}

      <div className="mt-6" aria-live="polite" aria-busy={isPending}>
        {isPending && (
          <div className="space-y-4">
            <span className="sr-only">Loading visits</span>
            <div className="skeleton h-32" />
            <div className="skeleton h-32" />
          </div>
        )}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.appointments.length === 0 && (
          <div className="py-10">
            <p className="text-xl font-semibold">{emptyText[view]}</p>
            {!isDoctor && (
              <Link to="/" className={`${primaryButton} mt-5`}>
                Find a doctor
              </Link>
            )}
          </div>
        )}
        {data && data.appointments.length > 0 && (
          <>
            <ul className={`space-y-4 transition-opacity ${isPlaceholderData ? 'opacity-50' : ''}`}>
              {data.appointments.map((a) => (
                <AppointmentCard key={a.id} appointment={a} />
              ))}
            </ul>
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
