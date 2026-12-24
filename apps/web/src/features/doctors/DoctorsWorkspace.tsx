import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Outlet, useMatch, useOutletContext, useParams } from 'react-router';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useRoomForTwoPanes } from '../../lib/useMediaQuery';
import { searchDoctors, type Doctor } from './api';
import { DoctorDetail } from './DoctorDetail';
import { DoctorList, type Filters } from './DoctorList';

const PAGE_SIZE = 20;

// The frame for "/" and "/doctors/:id": the list on the left, one doctor on the right.
// Because both addresses share this parent, the search text and the list stay put while you click
// from doctor to doctor. On a small screen there is room for only one of the two.
export function DoctorsWorkspace() {
  const twoPanes = useRoomForTwoPanes();
  const openId = useMatch('/doctors/:id')?.params.id;
  const [filters, setFilters] = useState<Filters>({ text: '', speciality: '', page: 1 });

  // Wait for a pause in typing before asking the server.
  const q = useDebouncedValue(filters.text.trim());
  const { speciality, page } = filters;

  // TanStack Query keeps the results cached by "key". A new key (new text or page) = a new fetch;
  // an old key = instant answer from cache. keepPreviousData avoids a blank flash in between.
  const search = useQuery({
    queryKey: ['doctors', { q, speciality, page }],
    queryFn: () => searchDoctors({ q, speciality, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const doctors = search.data?.doctors ?? [];

  return (
    <div className="lg:grid lg:grid-cols-[19rem_1fr] xl:grid-cols-[22rem_1fr]">
      {!openId && <title>Doctors · MedBook</title>}
      {(twoPanes || !openId) && (
        <DoctorList
          filters={filters}
          onFilter={setFilters}
          search={search}
          shownId={twoPanes ? (openId ?? doctors[0]?.id) : undefined}
        />
      )}
      {(twoPanes || openId) && (
        <div className="min-w-0 px-4 py-6 sm:px-6 lg:py-9 xl:px-10">
          <Outlet context={doctors} />
        </div>
      )}
    </div>
  );
}

// "/doctors/:id"
export function OpenDoctor() {
  const { id = '' } = useParams();
  const doctors = useOutletContext<Doctor[]>();
  // `key` makes React start fresh for another doctor, so a time picked for one can never be
  // booked with the other.
  return <DoctorDetail key={id} id={id} known={doctors.find((d) => d.id === id)} />;
}

// "/" on a wide screen: nobody is chosen yet, so show the first doctor of the list.
export function FirstDoctor() {
  const [first] = useOutletContext<Doctor[]>();
  return first ? <DoctorDetail key={first.id} id={first.id} known={first} /> : null;
}
