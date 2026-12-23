import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { errorBox, primaryButton } from '../../components/styles';
import { formatDay, formatTime } from '../../lib/clinic-time';
import { rupees } from '../../lib/format';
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

  if (doctor.isPending) return <p className="text-slate-500">Loading…</p>;
  if (doctor.isError) {
    return (
      <div>
        <p role="alert" className={errorBox}>
          {doctor.error.message}
        </p>
        <Link to="/" className="mt-3 inline-block text-teal-700 hover:underline">
          Back to all doctors
        </Link>
      </div>
    );
  }

  const { name, speciality, bio, consultationFee } = doctor.data.doctor;

  return (
    <div>
      <Link to="/" className="text-sm text-teal-700 hover:underline">
        ← All doctors
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{name}</h1>
      <p className="font-medium text-teal-700">{speciality}</p>
      {bio && <p className="mt-1 text-sm text-slate-600">{bio}</p>}
      <p className="mt-1 text-sm text-slate-500">Consultation {rupees.format(consultationFee)}</p>

      {role !== 'patient' ? (
        <p className="mt-6 text-slate-500">Only patients can book appointments.</p>
      ) : (
        <section className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="mb-3 font-semibold">Pick a time</h2>
          {booking.isError && (
            <p role="alert" className={`${errorBox} mb-3`}>
              {booking.error.message}
            </p>
          )}
          <SlotPicker doctorId={id} selectedId={slot?.id ?? null} onSelect={setSlot} />

          {slot && (
            <form
              className="mt-5 border-t border-slate-200 pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                booking.mutate({ slotId: slot.id, reason });
              }}
            >
              <label htmlFor="reason" className="block text-sm font-medium text-slate-700">
                Reason for the visit (optional)
              </label>
              <textarea
                id="reason"
                value={reason}
                maxLength={500}
                rows={3}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {/* Disabled while sending, so a double click cannot send two bookings. */}
              <button
                type="submit"
                disabled={booking.isPending}
                className={`${primaryButton} mt-3`}
              >
                {booking.isPending
                  ? 'Booking…'
                  : `Book ${formatDay(slot.start)}, ${formatTime(slot.start)}`}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
