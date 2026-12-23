import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../components/Icon';
import { Pager } from '../../components/Pager';
import { errorBox, input, pageTitle, quietButton } from '../../components/styles';
import { doctorName, rupees } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { searchDoctors, type Doctor } from './api';

const PAGE_SIZE = 9;

// A small nameplate. Pointing at it turns the white plate into the blue one that heads the
// doctor's own page. The link covers the whole plate, so there is one big target, not three.
function DoctorCard({ doctor }: { doctor: Doctor }) {
  return (
    <li className="plate-light group relative flex flex-col rounded-xl p-7 hover:plate has-[a:focus-visible]:plate">
      <h2 className="lettering text-2xl">
        <Link
          to={`/doctors/${doctor.id}`}
          className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:outline-offset-3 focus-visible:after:outline-enamel"
        >
          {doctorName(doctor.name)}
        </Link>
      </h2>
      <p className="mt-1 text-lg font-medium">{doctor.speciality}</p>
      {doctor.bio && (
        <p className="mt-3 line-clamp-3 text-ink-soft group-hover:text-white/90 group-has-[a:focus-visible]:text-white/90">
          {doctor.bio}
        </p>
      )}
      <p className="mt-auto flex items-center justify-between pt-6 font-semibold">
        <span>{rupees.format(doctor.consultationFee)} a visit</span>
        <Icon name="right" className="size-6" />
      </p>
    </li>
  );
}

// Shortcuts for the search box, taken from the doctors we really have.
function SpecialityButtons({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const { data } = useQuery({
    queryKey: ['doctors', 'specialities'],
    queryFn: () => searchDoctors({ q: '', page: 1, limit: 50 }),
    staleTime: 5 * 60_000,
  });
  const names = [...new Set(data?.doctors.map((d) => d.speciality))].sort();
  if (names.length < 2) return null;

  return (
    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Specialities">
      {names.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={name === value}
          onClick={() => onPick(name === value ? '' : name)}
          className="min-h-10 rounded-md border border-line px-3.5 font-medium text-ink-soft hover:border-enamel hover:text-enamel aria-pressed:border-enamel aria-pressed:bg-enamel aria-pressed:text-white"
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function DoctorSearchPage() {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebouncedValue(text.trim());

  // TanStack Query keeps the results cached by "key". A new key (new text or page) = a new fetch;
  // an old key = instant answer from cache. keepPreviousData avoids a blank flash between pages.
  const { data, isPending, isError, error, isPlaceholderData } = useQuery({
    queryKey: ['doctors', { q, page }],
    queryFn: () => searchDoctors({ q, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  function search(value: string) {
    setText(value);
    setPage(1); // a new search starts on page 1
  }

  return (
    <div>
      <title>Find a doctor · MedBook</title>
      <h1 className={pageTitle}>Find a doctor</h1>

      <label htmlFor="doctor-search" className="sr-only">
        Search by name or speciality
      </label>
      <div className="relative mt-6 max-w-2xl">
        <Icon
          name="search"
          className="pointer-events-none absolute top-1/2 left-4 size-6 -translate-y-1/2 text-enamel"
        />
        <input
          id="doctor-search"
          type="search"
          value={text}
          onChange={(e) => search(e.target.value)}
          placeholder="Name or speciality"
          className={`${input} min-h-14 pl-13 text-lg`}
        />
      </div>
      <SpecialityButtons value={text} onPick={search} />

      <div className="mt-8" aria-live="polite" aria-busy={isPending}>
        {isPending && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <span className="sr-only">Loading doctors</span>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="skeleton h-56" />
            ))}
          </div>
        )}
        {isError && (
          <p role="alert" className={errorBox}>
            {error.message}
          </p>
        )}
        {data && data.doctors.length === 0 && (
          <div className="py-10">
            <p className="text-xl font-semibold">No doctor matches “{q}”.</p>
            <p className="mt-1 text-ink-soft">
              Try part of a name, or a speciality such as Cardiology.
            </p>
            <button
              type="button"
              className={`${quietButton} mt-3 -ml-4`}
              onClick={() => search('')}
            >
              Show all doctors
            </button>
          </div>
        )}
        {data && data.doctors.length > 0 && (
          <>
            <ul
              className={`grid gap-5 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${isPlaceholderData ? 'opacity-50' : ''}`}
            >
              {data.doctors.map((d) => (
                <DoctorCard key={d.id} doctor={d} />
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
