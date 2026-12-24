import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Link,
  Navigate,
  Outlet,
  useMatch,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Pager } from '../../components/Pager';
import { SearchBox } from '../../components/SearchBox';
import { Select } from '../../components/Select';
import {
  detailPane,
  errorBox,
  listPane,
  quietButton,
  secondaryButton,
  workspace,
} from '../../components/styles';
import { doctorName } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useRoomForTwoPanes } from '../../lib/useMediaQuery';
import { listDoctors, type AdminDoctor, type DoctorPage, type Invite } from './api';
import { BackToDoctors, DoctorEditor } from './DoctorEditor';
import { DoctorForm } from './DoctorForm';
import { useCreateDoctor } from './useDoctorChanges';

const PAGE_SIZE = 20;

const statusOptions = [
  { value: '', label: 'All doctors' },
  { value: 'active', label: 'Active' },
  { value: 'invited', label: 'Invited' },
  { value: 'off', label: 'Switched off' },
];

interface Filters {
  text: string;
  status: string;
  page: number;
}

// What the right pane gets from the workspace.
interface Context {
  doctors: AdminDoctor[];
  // The invite link that was just made, and for whom. The API shows it only once, so it lives here,
  // in memory: clicking through other doctors keeps it, leaving the page forgets it.
  invite: (Invite & { doctorId: string }) | null;
  onInvite: (doctorId: string, invite: Invite) => void;
}

// The frame for "/admin/doctors" and everything under it. The same two panes patients get.
export function DoctorsAdmin() {
  const twoPanes = useRoomForTwoPanes();
  const openId = useMatch('/admin/doctors/:id')?.params.id; // also "new"
  const [params] = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() => {
    // The overview links here with ?status=invited. After that the filter lives in this component.
    const wanted = params.get('status') ?? '';
    const known = statusOptions.some((option) => option.value === wanted);
    return { text: '', status: known ? wanted : '', page: 1 };
  });
  const [invite, setInvite] = useState<Context['invite']>(null);

  const q = useDebouncedValue(filters.text.trim());
  const { status, page } = filters;
  const search = useQuery({
    queryKey: ['admin', 'doctors', { q, status, page }],
    queryFn: () => listDoctors({ q, status, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const doctors = search.data?.doctors ?? [];
  const context: Context = {
    doctors,
    invite,
    onInvite: (doctorId, made) => setInvite({ ...made, doctorId }),
  };

  return (
    <div className={workspace}>
      {!openId && <title>Doctors · MedBook</title>}
      {(twoPanes || !openId) && (
        <List filters={filters} onFilter={setFilters} search={search} openId={openId} />
      )}
      {(twoPanes || openId) && (
        <div className={detailPane}>
          <Outlet context={context} />
        </div>
      )}
    </div>
  );
}

// "/admin/doctors/:id"
export function EditDoctor() {
  const { id = '' } = useParams();
  return <Editor id={id} />;
}

// "/admin/doctors" on a wide screen: open the first doctor of the list, at their own address.
// Just showing "whoever is first" would swap the doctor under your hands: switch one on while
// looking at "Switched off", and they leave the list.
export function FirstDoctorAdmin() {
  const { doctors } = useOutletContext<Context>();
  return doctors[0] ? <Navigate to={`/admin/doctors/${doctors[0].id}`} replace /> : null;
}

function Editor({ id }: { id: string }) {
  const { doctors, invite, onInvite } = useOutletContext<Context>();
  return (
    <DoctorEditor
      key={id} // start fresh for another doctor, so half-typed changes never move along
      id={id}
      known={doctors.find((doctor) => doctor.id === id)}
      invite={invite?.doctorId === id ? invite : null}
      onInvite={(made) => onInvite(id, made)}
    />
  );
}

// "/admin/doctors/new"
export function NewDoctor() {
  const { onInvite } = useOutletContext<Context>();
  const navigate = useNavigate();
  const create = useCreateDoctor();

  return (
    <article className="max-w-3xl">
      <title>Add a doctor · MedBook</title>
      <BackToDoctors />
      <h1 className="title text-2xl sm:text-3xl">Add a doctor</h1>
      <p className="mt-2 text-ink-soft">
        You get a link to send them. They choose their own password with it, and then their working
        hours.
      </p>
      <DoctorForm
        onSave={async (values) => {
          const { doctor, invite } = await create(values);
          onInvite(doctor.id, invite);
          void navigate(`/admin/doctors/${doctor.id}`, { replace: true });
        }}
      />
    </article>
  );
}

function List({
  filters,
  onFilter,
  search,
  openId,
}: {
  filters: Filters;
  onFilter: (filters: Filters) => void;
  search: UseQueryResult<DoctorPage>;
  openId: string | undefined;
}) {
  const { data, isPending, isError, error, isPlaceholderData } = search;
  const filtered = filters.text !== '' || filters.status !== '' || filters.page > 1;

  return (
    <section aria-label="Doctors" className={listPane}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="title text-3xl lg:pl-1 lg:text-xl">Doctors</h1>
        <Link to="/admin/doctors/new" className={secondaryButton}>
          Add a doctor
        </Link>
      </div>
      <SearchBox
        label="Search by name or speciality"
        placeholder="Name or speciality"
        value={filters.text}
        onChange={(text) => onFilter({ ...filters, text, page: 1 })}
      />
      <Select
        label="Status"
        hideLabel
        className="mt-2"
        value={filters.status}
        options={statusOptions}
        onChange={(status) => onFilter({ ...filters, status, page: 1 })}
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
            <p className="font-medium">
              {filtered ? 'No doctor matches this.' : 'There are no doctors yet.'}
            </p>
            {filtered && (
              <button
                type="button"
                className={`${quietButton} mt-3 -ml-4`}
                onClick={() => onFilter({ text: '', status: '', page: 1 })}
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
                <Row key={doctor.id} doctor={doctor} open={doctor.id === openId} />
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

function Row({ doctor, open }: { doctor: AdminDoctor; open: boolean }) {
  const { id, name, speciality, status, upcomingVisits } = doctor;
  return (
    <li>
      <Link
        to={`/admin/doctors/${id}`}
        aria-current={open || undefined}
        className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl p-2.5 hover:bg-mist aria-[current]:bg-mist"
      >
        <span className={status === 'off' ? 'opacity-45 grayscale' : ''}>
          <Avatar name={name} group={speciality} />
        </span>
        <span className="min-w-0 leading-snug">
          <span className={`block truncate font-medium ${status === 'off' ? 'text-ink-soft' : ''}`}>
            {doctorName(name)}
          </span>
          <span className="block truncate text-sm text-ink-soft">{speciality}</span>
        </span>
        <span className="text-right text-sm leading-snug text-ink-soft">
          {status === 'invited' && 'Invited'}
          {status === 'off' && <span className="block">Off</span>}
          {upcomingVisits > 0 && (
            <span className="block">
              {upcomingVisits} {upcomingVisits === 1 ? 'visit' : 'visits'}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
