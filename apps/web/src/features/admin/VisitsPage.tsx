import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Pager } from '../../components/Pager';
import { Select } from '../../components/Select';
import {
  dangerButton,
  errorBox,
  input,
  page as pageBox,
  pageTitle,
  quietButton,
  secondaryButton,
  textLink,
} from '../../components/styles';
import { clinicDateOf, formatTime, longDayOf, shortDay } from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import { cancelVisit, listAllDoctors, listVisits, type Visit } from './api';

const PAGE_SIZE = 20;

const statusOptions = [
  { value: '', label: 'Booked' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All visits' },
];

// The filters live in the address (/admin/visits?day=2026-12-24&doctor=...), not in component state.
// So the overview can link to one day, and Back, reload and a copied address all keep them.
function useFilters() {
  const [params, setParams] = useSearchParams();
  const day = params.get('day') ?? '';
  const filters = {
    day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '',
    doctor: params.get('doctor') ?? '',
    status: params.get('status') ?? '',
    page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
  };
  function setFilter(name: 'day' | 'doctor' | 'status' | 'page', value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    if (name !== 'page') next.delete('page'); // other results, so start on page 1
    setParams(next, { replace: true });
  }
  return { filters, setFilter, clear: () => setParams({}, { replace: true }) };
}

export function VisitsPage() {
  const { filters, setFilter, clear } = useFilters();
  const { day, doctor, status, page } = filters;
  const dayId = useId();
  const [justCancelled, setJustCancelled] = useState<Visit | null>(null);

  const doctors = useQuery({ queryKey: ['admin', 'all-doctors'], queryFn: listAllDoctors });
  const { data, isPending, isError, error, isPlaceholderData } = useQuery({
    queryKey: ['admin', 'visits', filters],
    queryFn: () =>
      listVisits({
        doctorId: doctor,
        from: day, // without a day the API starts today and has no end
        to: day,
        status: status === 'all' ? undefined : status === 'cancelled' ? 'cancelled' : 'booked',
        page,
        limit: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });

  // The rows are sorted by time, so visits of one day are next to each other.
  const days = new Map<string, Visit[]>();
  for (const visit of data?.appointments ?? []) {
    const date = clinicDateOf(visit.start);
    days.set(date, [...(days.get(date) ?? []), visit]);
  }

  return (
    <div className={pageBox}>
      <title>Visits · MedBook</title>
      <div className="flex flex-wrap items-baseline gap-x-4">
        <h1 className={pageTitle}>Visits</h1>
        <p className="text-ink-soft" aria-live="polite">
          {data &&
            `${data.total} ${data.total === 1 ? 'visit' : 'visits'}${day ? '' : ' from today'}`}
        </p>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={dayId} className="mb-1.5 block text-sm text-ink-soft">
            Day
          </label>
          <input
            id={dayId}
            type="date"
            value={day}
            onChange={(e) => setFilter('day', e.target.value)}
            className={`${input} min-h-11 min-w-0 ${day ? '' : 'text-ink-soft'}`}
          />
        </div>
        <Select
          label="Status"
          value={status}
          onChange={(value) => setFilter('status', value)}
          options={statusOptions}
        />
        <Select
          label="Doctor"
          className="max-sm:col-span-2"
          value={doctor}
          onChange={(value) => setFilter('doctor', value)}
          options={[
            { value: '', label: 'All doctors' },
            ...(doctors.data ?? []).map((d) => ({ value: d.id, label: doctorName(d.name) })),
          ]}
        />
      </div>

      {justCancelled && (
        <p role="status" className="mt-6 rounded-lg bg-mist px-4 py-3">
          <span className="font-medium">
            Cancelled: {justCancelled.patient.name} with {doctorName(justCancelled.doctor.name)},{' '}
            {longDayOf(clinicDateOf(justCancelled.start))} at {formatTime(justCancelled.start)}.
          </span>{' '}
          <span className="text-ink-soft">
            The patient and the doctor see it when they log in. Nobody gets a message yet.
          </span>
        </p>
      )}

      <div className="mt-7" aria-busy={isPending}>
        {isPending && (
          <div role="status" aria-label="Loading visits" className="space-y-3">
            <div className="skeleton h-20" />
            <div className="skeleton h-20" />
            <div className="skeleton h-20" />
          </div>
        )}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.appointments.length === 0 && (
          <div className="py-8">
            <p className="text-lg font-medium">
              {/* Cancel the last visit on page 2, and page 2 is empty. */}
              {page > 1
                ? 'Nothing left on this page.'
                : day
                  ? `No visits on ${longDayOf(day)}.`
                  : 'No visits coming up.'}
            </p>
            {page > 1 ? (
              <button
                type="button"
                className={`${secondaryButton} mt-4`}
                onClick={() => setFilter('page', '')}
              >
                Go to page 1
              </button>
            ) : (
              (day || doctor || status) && (
                <button type="button" className={`${secondaryButton} mt-4`} onClick={clear}>
                  Clear the filters
                </button>
              )
            )}
          </div>
        )}
        {data && data.appointments.length > 0 && (
          <>
            <div
              className={`space-y-8 transition-opacity ${isPlaceholderData ? 'opacity-50' : ''}`}
            >
              {[...days].map(([date, visits]) => (
                <section key={date} aria-label={longDayOf(date)}>
                  <h2 className="mb-3 flex items-baseline gap-2.5">
                    {/* "Today" and "Tomorrow" help; "Sat Saturday" would not. */}
                    {/^To/.test(shortDay(date)) && (
                      <span className="text-lg font-semibold tracking-tight">{shortDay(date)}</span>
                    )}
                    <span className="text-ink-soft first:text-lg first:font-semibold first:tracking-tight first:text-ink">
                      {longDayOf(date)}
                    </span>
                  </h2>
                  <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
                    {visits.map((visit) => (
                      <VisitRow key={visit.id} visit={visit} onCancelled={setJustCancelled} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <Pager
              page={data.page}
              total={data.total}
              limit={data.limit}
              busy={isPlaceholderData}
              onChange={(next) => setFilter('page', String(next))}
            />
          </>
        )}
      </div>
    </div>
  );
}

function VisitRow({ visit, onCancelled }: { visit: Visit; onCancelled: (visit: Visit) => void }) {
  const { id, start, status, doctor, patient } = visit;
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelVisit(id),
    onSuccess: () => onCancelled(visit),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin'] }),
  });

  const cancelled = status === 'cancelled';
  // The API refuses changes once a visit has started; we just hide the button.
  const canCancel = status === 'booked' && new Date(start) > new Date();

  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:px-5">
        <p className={`w-20 font-semibold ${cancelled ? 'text-ink-soft line-through' : ''}`}>
          {formatTime(start)}
        </p>
        <span className="max-sm:hidden">
          <Avatar name={patient.name} />
        </span>
        <div className="min-w-0 flex-1 basis-40 leading-snug">
          <p className={cancelled ? 'text-ink-soft' : 'font-medium'}>{patient.name}</p>
          <p className="text-sm text-ink-soft">
            with{' '}
            <Link to={`/admin/doctors/${doctor.id}`} className={textLink}>
              {doctorName(doctor.name)}
            </Link>
            , {doctor.speciality}
          </p>
        </div>
        {status !== 'booked' && (
          <span className="rounded-md bg-mist px-2 py-1 text-sm text-ink-soft capitalize">
            {status}
          </span>
        )}
        {canCancel && !asking && (
          <button
            type="button"
            className={`${secondaryButton} max-sm:w-full`}
            aria-label={`Cancel the visit of ${patient.name} at ${formatTime(start)}`}
            onClick={() => setAsking(true)}
          >
            Cancel visit
          </button>
        )}
      </div>

      {cancel.isError && (
        <p role="alert" className={`${errorBox} mx-4 mb-4`}>
          {cancel.error.message}
        </p>
      )}
      {canCancel && asking && (
        <div className="flex flex-wrap items-center gap-3 bg-mist p-4 sm:px-5">
          <p className="mr-auto">Cancel this visit? It cannot be undone, only booked again.</p>
          <button type="button" className={quietButton} onClick={() => setAsking(false)}>
            Keep it
          </button>
          <button
            type="button"
            className={dangerButton}
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            {cancel.isPending ? 'Cancelling…' : 'Cancel visit'}
          </button>
        </div>
      )}
    </li>
  );
}
