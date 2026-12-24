import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import {
  dangerButton,
  errorBox,
  primaryButton,
  quietButton,
  secondaryButton,
  textLink,
} from '../../components/styles';
import { clinicDateOf, formatLongDay, formatTime, shortDay } from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import { getDoctor, type AdminDoctor, type Invite } from './api';
import { DoctorForm } from './DoctorForm';
import { InviteCard } from './InviteCard';
import { useDoctorChanges } from './useDoctorChanges';

const statusLabel = { active: 'Active', invited: 'Invited', off: 'Switched off' };

export function BackToDoctors() {
  return (
    <Link to="/admin/doctors" className={`${quietButton} mb-3 -ml-3 px-3 lg:hidden`}>
      <Icon name="left" /> All doctors
    </Link>
  );
}

interface DoctorEditorProps {
  id: string;
  known?: AdminDoctor; // this doctor from the list, so there is nothing to wait for
  invite: Invite | null; // the link that was just made for this doctor
  onInvite: (invite: Invite) => void;
}

export function DoctorEditor({ id, known, invite, onInvite }: DoctorEditorProps) {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['admin', 'doctor', id],
    queryFn: () => getDoctor(id),
    initialData: known && { doctor: known },
  });
  const changes = useDoctorChanges(id);

  if (isPending) {
    return (
      <div role="status" aria-label="Loading">
        <BackToDoctors />
        <div className="skeleton h-18" />
        <div className="skeleton mt-8 h-80" />
      </div>
    );
  }
  if (isError) {
    return (
      <div>
        <BackToDoctors />
        <p role="alert" className={errorBox}>
          {error.message}
        </p>
      </div>
    );
  }

  const { doctor } = data;
  const problem = changes.invite.error ?? changes.setActive.error;

  return (
    <article className="max-w-3xl">
      <title>{`${doctorName(doctor.name)} · MedBook`}</title>
      <BackToDoctors />
      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <Avatar name={doctor.name} group={doctor.speciality} size="large" />
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="title text-2xl sm:text-3xl">{doctorName(doctor.name)}</h1>
          <p className="mt-1 break-words text-ink-soft">{doctor.email}</p>
        </div>
        <span className="rounded-lg bg-mist px-3 py-1.5 font-medium">
          {statusLabel[doctor.status]}
        </span>
      </header>

      {problem && (
        <p role="alert" className={`${errorBox} mt-7`}>
          {problem.message}
        </p>
      )}

      {doctor.status === 'invited' && invite && <InviteCard name={doctor.name} invite={invite} />}
      {doctor.status === 'invited' && !invite && (
        <Waiting
          doctor={doctor}
          busy={changes.invite.isPending}
          onNewLink={() =>
            changes.invite.mutate(undefined, { onSuccess: (made) => onInvite(made.invite) })
          }
        />
      )}
      {doctor.status !== 'invited' && <Facts doctor={doctor} />}

      <section className="mt-9 border-t border-line pt-7">
        <h2 className="text-lg font-semibold tracking-tight">Details</h2>
        <DoctorForm
          doctor={doctor}
          onSave={async ({ name, speciality, consultationFee, bio }) => {
            await changes.update.mutateAsync({ name, speciality, consultationFee, bio });
          }}
        />
      </section>

      <OnOffSwitch
        doctor={doctor}
        busy={changes.setActive.isPending}
        onChange={(active) => changes.setActive.mutate(active)}
      />
    </article>
  );
}

function Waiting({
  doctor,
  busy,
  onNewLink,
}: {
  doctor: AdminDoctor;
  busy: boolean;
  onNewLink: () => void;
}) {
  const until = doctor.inviteExpiresAt;
  const expired = until !== null && new Date(until) <= new Date();
  return (
    <section className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-mist p-5">
      <div className="flex-1 basis-64">
        <p className="font-medium">
          {expired ? 'The invite link has expired' : 'Waiting for them to choose a password'}
        </p>
        <p className="mt-0.5 text-ink-soft">
          {!expired && until && (
            <>
              The link works until {formatLongDay(until)}, {formatTime(until)}.{' '}
            </>
          )}
          Lost it? Make a new one; the old one stops working.
        </p>
      </div>
      <button type="button" className={secondaryButton} disabled={busy} onClick={onNewLink}>
        {busy ? 'Making…' : 'Make a new link'}
      </button>
    </section>
  );
}

function Facts({ doctor }: { doctor: AdminDoctor }) {
  const { id, status, upcomingVisits, nextFreeAt } = doctor;
  return (
    <dl className="mt-7 flex flex-wrap gap-x-12 gap-y-5">
      <div>
        <dt className="text-sm text-ink-soft">Visits to come</dt>
        <dd className="mt-0.5 text-lg font-semibold">
          {upcomingVisits === 0 ? (
            'None'
          ) : (
            <Link to={`/admin/visits?doctor=${id}`} className={textLink}>
              {upcomingVisits}, see them
            </Link>
          )}
        </dd>
      </div>
      {status === 'active' && (
        <div>
          <dt className="text-sm text-ink-soft">First free time</dt>
          <dd className="mt-0.5 text-lg font-semibold">
            {nextFreeAt ? (
              <span className="text-free">
                {shortDay(clinicDateOf(nextFreeAt))}, {formatTime(nextFreeAt)}
              </span>
            ) : (
              // Full, or a new doctor who has not set any hours. The API does not tell which.
              'Nothing in the next 4 weeks'
            )}
          </dd>
        </div>
      )}
    </dl>
  );
}

function OnOffSwitch({
  doctor,
  busy,
  onChange,
}: {
  doctor: AdminDoctor;
  busy: boolean;
  onChange: (active: boolean) => void;
}) {
  const [asking, setAsking] = useState(false);
  const { status, upcomingVisits } = doctor;

  if (status === 'off') {
    return (
      <section className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-line pt-7">
        <div className="flex-1 basis-64">
          <h2 className="font-medium">Switched off</h2>
          <p className="mt-0.5 text-ink-soft">
            Patients cannot find or book this doctor, and the doctor cannot log in. Their weekly
            hours are kept.
          </p>
        </div>
        <button
          type="button"
          className={primaryButton}
          disabled={busy}
          onClick={() => {
            setAsking(false);
            onChange(true);
          }}
        >
          {busy ? 'Switching on…' : 'Switch on'}
        </button>
      </section>
    );
  }

  return (
    <section className="mt-9 border-t border-line pt-7">
      {!asking && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <div className="flex-1 basis-64">
            <h2 className="font-medium">
              {status === 'invited' ? 'Invited by mistake?' : 'Leaving, or away for long?'}
            </h2>
            <p className="mt-0.5 text-ink-soft">
              Switch the doctor off. You can switch them on again at any time.
            </p>
          </div>
          <button type="button" className={secondaryButton} onClick={() => setAsking(true)}>
            Switch off
          </button>
        </div>
      )}
      {asking && (
        <div className="rounded-2xl bg-mist p-5">
          <h2 className="font-medium">Switch off {doctorName(doctor.name)}?</h2>
          <p className="mt-1 text-ink-soft">
            Patients can no longer find or book this doctor, and the doctor cannot log in.{' '}
            {upcomingVisits > 0 && (
              <strong className="font-medium text-ink">
                {upcomingVisits === 1
                  ? 'The 1 booked visit stays.'
                  : `The ${upcomingVisits} booked visits stay.`}{' '}
                Cancel them under Visits if they cannot happen.
              </strong>
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              className={dangerButton}
              disabled={busy}
              onClick={() => onChange(false)}
            >
              {busy ? 'Switching off…' : 'Switch off'}
            </button>
            <button type="button" className={quietButton} onClick={() => setAsking(false)}>
              Keep them on
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
