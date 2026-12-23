import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Icon } from '../../components/Icon';
import { errorBox, input, primaryButton, textLink } from '../../components/styles';
import { formatLongDay, formatTime } from '../../lib/clinic-time';
import { doctorName, rupees } from '../../lib/format';
import { useAuthStore } from '../../stores/auth';
import { bookAppointment } from '../appointments/api';
import { getDoctor, type Slot } from './api';
import { SlotPicker } from './SlotPicker';

export function DoctorPage() {
  const { id = '' } = useParams();
  const role = useAuthStore((s) => s.user?.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState('');

  const doctor = useQuery({ queryKey: ['doctor', id], queryFn: () => getDoctor(id) });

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
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
    },
  });

  const back = (
    <Link to="/" className={`${textLink} mb-5 inline-flex items-center gap-1`}>
      <Icon name="left" /> All doctors
    </Link>
  );

  if (doctor.isPending) {
    return (
      <div>
        {back}
        <div className="skeleton h-60" role="status" aria-label="Loading" />
      </div>
    );
  }
  if (doctor.isError) {
    return (
      <div>
        {back}
        <p role="alert" className={errorBox}>
          {doctor.error.message}
        </p>
      </div>
    );
  }

  const { name, speciality, bio, consultationFee } = doctor.data.doctor;

  return (
    <div>
      <title>{`${doctorName(name)} · MedBook`}</title>
      {back}
      <header className="plate rounded-2xl px-7 py-8 sm:px-10 sm:py-9">
        <h1 className="lettering text-4xl sm:text-5xl">{doctorName(name)}</h1>
        <p className="mt-2 text-xl font-medium sm:text-2xl">{speciality}</p>
        <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-10 gap-y-3 border-t border-white/40 pt-5 text-lg">
          {bio && <p className="max-w-xl text-white/90">{bio}</p>}
          <p className="font-semibold">{rupees.format(consultationFee)} a visit</p>
        </div>
      </header>

      {role !== 'patient' ? (
        <p className="mt-8 text-lg text-ink-soft">
          Visits are booked from a patient account, so there is nothing to book here.
        </p>
      ) : (
        <div className="mt-8 grid items-start gap-10 lg:grid-cols-[1fr_21rem]">
          <section>
            <h2 className="lettering mb-5 text-2xl">Pick a time</h2>
            {booking.isError && (
              <p role="alert" className={`${errorBox} mb-5`}>
                {booking.error.message}
              </p>
            )}
            <SlotPicker doctorId={id} selectedId={slot?.id ?? null} onSelect={setSlot} />
          </section>

          <section
            className="rounded-xl border border-line bg-white p-6 lg:sticky lg:top-6"
            aria-live="polite"
          >
            <h2 className="font-semibold">Your visit</h2>
            {!slot ? (
              <p className="mt-2 text-ink-soft">
                Pick a day, then a time. You can check everything here before you book.
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  booking.mutate({ slotId: slot.id, reason });
                }}
              >
                <p className="lettering mt-3 text-4xl text-enamel">{formatTime(slot.start)}</p>
                <p className="mt-1 text-lg font-medium">{formatLongDay(slot.start)}</p>
                <p className="text-ink-soft">Until {formatTime(slot.end)}, Indian time</p>

                <label htmlFor="reason" className="mt-6 mb-1.5 block font-semibold">
                  Reason for the visit <span className="font-normal text-ink-soft">(optional)</span>
                </label>
                <textarea
                  id="reason"
                  value={reason}
                  maxLength={500}
                  rows={3}
                  onChange={(e) => setReason(e.target.value)}
                  className={`${input} py-2.5`}
                />
                {/* Disabled while sending, so a double click cannot send two bookings. */}
                <button
                  type="submit"
                  disabled={booking.isPending}
                  className={`${primaryButton} mt-5 min-h-12 w-full text-lg`}
                >
                  {booking.isPending ? 'Booking…' : 'Book this visit'}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
