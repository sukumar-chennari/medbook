import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { rupees } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { searchDoctors, type Doctor } from './api';

const PAGE_SIZE = 9;

function DoctorCard({ doctor }: { doctor: Doctor }) {
  return (
    <li className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 className="font-semibold">
        <Link to={`/doctors/${doctor.id}`} className="hover:underline">
          {doctor.name}
        </Link>
      </h2>
      <p className="text-sm font-medium text-teal-700">{doctor.speciality}</p>
      {doctor.bio && <p className="mt-2 line-clamp-3 text-sm text-slate-600">{doctor.bio}</p>}
      <p className="mt-3 text-sm text-slate-500">
        Consultation {rupees.format(doctor.consultationFee)}
      </p>
      <Link
        to={`/doctors/${doctor.id}`}
        className="mt-3 inline-block text-sm font-medium text-teal-700 hover:underline"
      >
        See free times →
      </Link>
    </li>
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

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div>
      <h1 className="text-2xl font-bold">Find a doctor</h1>
      <p className="mt-1 text-sm text-slate-600">Search by name or speciality.</p>

      <label htmlFor="doctor-search" className="sr-only">
        Search doctors
      </label>
      <input
        id="doctor-search"
        type="search"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setPage(1); // a new search starts on page 1
        }}
        placeholder="e.g. cardiology or Rao"
        className="mt-4 block w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 focus:outline-none"
      />

      <div className="mt-6" aria-live="polite">
        {isPending && <p className="text-slate-500">Loading doctors…</p>}
        {isError && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error.message}
          </p>
        )}
        {data && data.doctors.length === 0 && (
          <p className="text-slate-500">No doctors match “{q}”.</p>
        )}
        {data && data.doctors.length > 0 && (
          <>
            <ul
              className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${isPlaceholderData ? 'opacity-60' : ''}`}
            >
              {data.doctors.map((d) => (
                <DoctorCard key={d.id} doctor={d} />
              ))}
            </ul>
            <nav className="mt-6 flex items-center gap-3 text-sm" aria-label="Pagination">
              <button
                type="button"
                onClick={() => setPage((p) => p - 1)}
                disabled={page <= 1}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
              >
                Previous
              </button>
              <span>
                Page {data.page} of {totalPages} · {data.total} doctors
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= totalPages || isPlaceholderData}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
              >
                Next
              </button>
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
