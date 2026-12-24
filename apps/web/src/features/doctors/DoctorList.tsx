import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Pager } from '../../components/Pager';
import { SearchBox } from '../../components/SearchBox';
import { Select } from '../../components/Select';
import { errorBox, listPane, quietButton } from '../../components/styles';
import { clinicDateOf, formatTime, shortDay } from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import type { Doctor, DoctorList as DoctorPage } from './api';
import { useSpecialities } from './useSpecialities';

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
    <section aria-label="Doctors" className={listPane}>
      <h1 className="title mb-5 text-3xl lg:sr-only">Doctors</h1>
      <SearchBox
        label="Search by name or speciality"
        placeholder="Name or speciality"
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

function SpecialityFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const names = useSpecialities();
  return (
    <Select
      label="Speciality"
      hideLabel
      value={value}
      onChange={onChange}
      className="mt-2"
      options={[
        { value: '', label: 'All specialities' },
        ...names.map((name) => ({ value: name, label: name })),
      ]}
    />
  );
}
