import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { errorBox, secondaryButton } from '../../components/styles';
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

export function AppointmentsPage() {
  const user = useAuthStore((s) => s.user)!;
  const location = useLocation();
  // Set by the doctor page right after a booking.
  const bookedId = (location.state as { bookedId?: string } | null)?.bookedId;
  const isDoctor = user.role === 'doctor';
  const views: View[] = isDoctor ? ['today', 'upcoming', 'all'] : ['upcoming', 'all'];
  const [view, setView] = useState<View>(views[0]);
  const [page, setPage] = useState(1);

  const { data, isPending, isError, error, isPlaceholderData } = useQuery({
    // The user id is part of the key, so one person can never be shown another's cached list.
    queryKey: ['appointments', user.id, view, page],
    queryFn: () => listAppointments({ ...filtersFor(view), page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  // Say "booked" only while that appointment really is booked: cancelling or moving it hides this.
  const justBooked = data?.appointments.some((a) => a.id === bookedId && a.status === 'booked');

  return (
    <div>
      <h1 className="text-2xl font-bold">{isDoctor ? 'My patients' : 'My appointments'}</h1>
      {justBooked && (
        <p role="status" className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
          Appointment booked.
        </p>
      )}

      <div className="mt-4 flex gap-2">
        {views.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === view}
            onClick={() => {
              setView(v);
              setPage(1);
            }}
            className="rounded-full border border-slate-300 bg-white px-3 py-1 text-sm aria-pressed:border-teal-700 aria-pressed:bg-teal-700 aria-pressed:text-white"
          >
            {labels[v]}
          </button>
        ))}
      </div>

      <div className="mt-5" aria-live="polite">
        {isPending && <p className="text-slate-500">Loading…</p>}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.appointments.length === 0 && (
          <p className="text-slate-500">Nothing here yet.</p>
        )}
        {data && data.appointments.length > 0 && (
          <>
            <ul className="space-y-3">
              {data.appointments.map((a) => (
                <AppointmentCard key={a.id} appointment={a} />
              ))}
            </ul>
            {totalPages > 1 && (
              <nav className="mt-5 flex items-center gap-3 text-sm" aria-label="Pagination">
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {data.page} of {totalPages}
                </span>
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={page >= totalPages || isPlaceholderData}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}
