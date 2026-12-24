import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Pager } from '../../components/Pager';
import { errorBox, input, quietButton } from '../../components/styles';
import { clinicDateOf, formatTime, shortDay } from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import { searchDoctors, type Doctor, type DoctorList as DoctorPage } from './api';

export interface Filters {
  text: string;
  speciality: string;
  page: number;
}

interface DoctorListProps {
  filters: Filters;
  onFilter: (filters: Filters) => void;
  search: UseQueryResult<DoctorPage>;
  shownId: string | undefined; // the doctor open in the other pane
}

export function DoctorList({ filters, onFilter, search, shownId }: DoctorListProps) {
  const { data, isPending, isError, error, isPlaceholderData } = search;
  const filtered = filters.text !== '' || filters.speciality !== '';

  return (
    // On a wide screen the list stays in view and scrolls on its own.
    <section
      aria-label="Doctors"
      className="px-4 py-6 lg:sticky lg:top-15 lg:h-[calc(100dvh-3.75rem)] lg:overflow-y-auto lg:border-r lg:border-line lg:px-3.5 lg:py-4"
    >
      <h1 className="title mb-5 text-3xl lg:sr-only">Doctors</h1>
      <SearchBox
        value={filters.text}
        // A new search always starts on page 1.
        onChange={(text) => onFilter({ ...filters, text, page: 1 })}
      />
      <SpecialityFilter
        value={filters.speciality}
        onChange={(speciality) => onFilter({ ...filters, speciality, page: 1 })}
      />

      <div className="mt-3" aria-live="polite" aria-busy={isPending}>
        {isPending && (
          <div className="space-y-2">
            <span className="sr-only">Loading doctors</span>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="skeleton h-15" />
            ))}
          </div>
        )}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.doctors.length === 0 && (
          <div className="px-2 py-6">
            <p className="font-medium">No doctor matches this search.</p>
            <p className="mt-1 text-ink-soft">
              Try part of a name, or a speciality such as Cardiology.
            </p>
            {filtered && (
              <button
                type="button"
                className={`${quietButton} mt-3 -ml-4`}
                onClick={() => onFilter({ text: '', speciality: '', page: 1 })}
              >
                Show all doctors
              </button>
            )}
          </div>
        )}
        {data && data.doctors.length > 0 && (
          <>
            <ul
              className={`space-y-0.5 transition-opacity max-lg:-mx-2.5 ${isPlaceholderData ? 'opacity-50' : ''}`}
            >
              {data.doctors.map((doctor) => (
                <DoctorRow key={doctor.id} doctor={doctor} shown={doctor.id === shownId} />
              ))}
            </ul>
            <Pager
              page={data.page}
              total={data.total}
              limit={data.limit}
              busy={isPlaceholderData}
              onChange={(page) => onFilter({ ...filters, page })}
            />
          </>
        )}
      </div>
    </section>
  );
}

function DoctorRow({ doctor, shown }: { doctor: Doctor; shown: boolean }) {
  const { id, name, speciality, nextFreeAt } = doctor;
  return (
    <li>
      <Link
        to={`/doctors/${id}`}
        aria-current={shown || undefined}
        className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl p-2.5 hover:bg-mist aria-[current]:bg-mist"
      >
        <Avatar name={name} group={speciality} />
        <span className="min-w-0 leading-snug">
          <span className="block truncate font-medium">{doctorName(name)}</span>
          <span className="block truncate text-sm text-ink-soft">{speciality}</span>
        </span>
        {nextFreeAt ? (
          <span className="text-right text-sm leading-snug">
            <span className="sr-only">First free time: </span>
            <span className="block text-ink-soft">{shortDay(clinicDateOf(nextFreeAt))}</span>
            <span className="block font-medium text-free">{formatTime(nextFreeAt)}</span>
          </span>
        ) : (
          <span className="text-sm text-ink-soft">Fully booked</span>
        )}
      </Link>
    </li>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);

  // Pressing "/" anywhere jumps to the search box, as on GitHub, unless you are already typing.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const typing = (event.target as HTMLElement).closest('input, textarea, select');
      if (event.key !== '/' || typing) return;
      event.preventDefault(); // do not also type the "/"
      ref.current?.focus();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="relative">
      <label htmlFor="doctor-search" className="sr-only">
        Search by name or speciality
      </label>
      <Icon
        name="search"
        className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-ink-soft"
      />
      <input
        ref={ref}
        id="doctor-search"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Name or speciality"
        className={`${input} min-h-11 pl-10`}
      />
      {value === '' && (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-line px-1.5 font-sans text-xs text-ink-soft max-lg:hidden"
        >
          /
        </kbd>
      )}
    </div>
  );
}

// The choices come from the doctors we really have, so no choice ever leads to an empty list.
function SpecialityFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { data } = useQuery({
    queryKey: ['specialities'],
    queryFn: () => searchDoctors({ page: 1, limit: 50 }),
    staleTime: 5 * 60_000,
  });
  const names = [...new Set(data?.doctors.map((d) => d.speciality))].sort();

  return (
    <div className="relative mt-2">
      <select
        aria-label="Speciality"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${input} min-h-11 appearance-none pr-9 ${value === '' ? 'text-ink-soft' : ''}`}
      >
        <option value="">All specialities</option>
        {names.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <Icon
        name="down"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-soft"
      />
    </div>
  );
}
