import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useMatch, useNavigate } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { errorBox, inkPrimaryButton, quietButton } from '../../components/styles';
import { formatLongDay, formatTime } from '../../lib/clinic-time';
import { doctorName, rupees } from '../../lib/format';
import { useAuthStore } from '../../stores/auth';
import { bookAppointment } from '../appointments/api';
import { getDoctor, type Doctor, type Slot } from './api';
import { SlotPicker } from './SlotPicker';

// `known` is this doctor from the search results, if they are in them. The search returns the same
// fields, so there is nothing to wait for and no second request.
export function DoctorDetail({ id, known }: { id: string; known?: Doctor }) {
  const role = useAuthStore((s) => s.user?.role);
  const ownPage = useMatch('/doctors/:id') !== null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState('');

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['doctor', id],
    queryFn: () => getDoctor(id),
    initialData: known && { doctor: known },
  });

  // A "mutation" is a request that changes data. After it, the cached lists are out of date.
  const booking = useMutation({
    mutationFn: bookAppointment,
    onSuccess: ({ appointment }) =>
      void navigate('/appointments', { state: { bookedId: appointment.id } }),
    // Someone else may have taken the time: drop the choice so the person picks again.
    onError: () => setSlot(null),
    // Success or failure, the free times and my list may have changed.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['slots', id] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', id] });
      void queryClient.invalidateQueries({ queryKey: ['doctors'] });
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
    },
  });

  const back = (
    <Link to="/" className={`${quietButton} mb-3 -ml-3 px-3 lg:hidden`}>
      <Icon name="left" /> All doctors
    </Link>
  );

  if (isPending) {
    return (
      <div role="status" aria-label="Loading">
        {back}
        <div className="skeleton h-18" />
        <div className="skeleton mt-8 h-80" />
      </div>
    );
  }
  if (isError) {
    return (
      <div>
        {back}
        <p role="alert" className={errorBox}>
          {error.message}
        </p>
      </div>
    );
  }

  const { name, speciality, bio, consultationFee, nextFreeAt } = data.doctor;

  return (
    <article>
      {ownPage && <title>{`${doctorName(name)} · MedBook`}</title>}
      {back}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <Avatar name={name} group={speciality} size="large" />
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="title text-2xl sm:text-3xl">{doctorName(name)}</h1>
          <p className="mt-1 text-ink-soft">{speciality}</p>
        </div>
        <p className="leading-snug sm:text-right">
          <span className="text-lg font-semibold">{rupees.format(consultationFee)}</span>
          <span className="text-ink-soft sm:block sm:text-sm"> for 30 minutes</span>
        </p>
        {bio && <p className="w-full max-w-2xl text-ink-soft">{bio}</p>}
      </header>

      {role !== 'patient' ? (
        <p className="mt-8 border-t border-line pt-6 text-ink-soft">
          Visits are booked from a patient account, so there is nothing to book here.
        </p>
      ) : (
        <>
          {booking.isError && (
            <p role="alert" className={`${errorBox} mt-7`}>
              {booking.error.message}
            </p>
          )}
          <div className="mt-8">
            <SlotPicker
              title="Pick a time"
              doctorId={id}
              nextFreeAt={nextFreeAt}
              selectedId={slot?.id ?? null}
              onSelect={setSlot}
            />
          </div>

          <p role="status" className="sr-only">
            {slot && `Chosen: ${formatLongDay(slot.start)}, ${formatTime(slot.start)}`}
          </p>
          {/* Stays in view while the calendar scrolls. On a phone it sits above the tab bar. */}
          {slot && (
            <form
              className="on-ink sticky bottom-20 z-10 mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl p-4 shadow-xl motion-safe:animate-rise sm:pl-6 md:bottom-4"
              onSubmit={(e) => {
                e.preventDefault();
                booking.mutate({ slotId: slot.id, reason });
              }}
            >
              <p className="leading-snug">
                <span className="block font-semibold">
                  {formatLongDay(slot.start)} at {formatTime(slot.start)}
                </span>
                <span className="text-sm opacity-75">
                  {doctorName(name)}, until {formatTime(slot.end)}
                </span>
              </p>
              <input
                aria-label="Reason for the visit (optional)"
                placeholder="Reason (optional)"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                className="min-h-11 min-w-0 flex-1 basis-44 rounded-lg bg-page/12 px-3.5 text-base placeholder:text-page/75"
              />
              {/* Disabled while sending, so a double click cannot send two bookings. */}
              <button
                type="submit"
                disabled={booking.isPending}
                className={`${inkPrimaryButton} min-h-11 px-6 max-sm:w-full`}
              >
                {booking.isPending ? 'Booking…' : 'Book visit'}
              </button>
            </form>
          )}
        </>
      )}
    </article>
  );
}
