import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorBox, primaryButton, secondaryButton } from '../../components/styles';
import { formatDay, formatTime } from '../../lib/clinic-time';
import type { Slot } from '../doctors/api';
import { SlotPicker } from '../doctors/SlotPicker';
import { cancelAppointment, rescheduleAppointment, type Appointment } from './api';

const statusStyle = {
  booked: 'bg-teal-50 text-teal-800',
  cancelled: 'bg-slate-100 text-slate-600',
  completed: 'bg-sky-50 text-sky-800',
};

export function AppointmentCard({ appointment }: { appointment: Appointment }) {
  const { id, doctorId, start, status, reason, doctor, patient } = appointment;
  const queryClient = useQueryClient();
  // Which extra panel is open under the card, if any.
  const [panel, setPanel] = useState<'cancel' | 'reschedule' | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['appointments'] });
    void queryClient.invalidateQueries({ queryKey: ['slots', doctorId] });
  };
  const cancel = useMutation({ mutationFn: () => cancelAppointment(id), onSettled: refresh });
  const move = useMutation({
    mutationFn: (slotId: string) => rescheduleAppointment(id, slotId),
    onSuccess: () => setPanel(null),
    onError: () => setSlot(null),
    onSettled: refresh,
  });

  // The API refuses changes once the appointment has started; we just hide the buttons.
  const canChange = status === 'booked' && new Date(start) > new Date();
  const error = cancel.error ?? move.error;

  return (
    <li className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">
            {formatDay(start)}, {formatTime(start)}
          </p>
          <p className="text-sm">
            {doctor ? `${doctor.name} · ${doctor.speciality}` : patient?.name}
          </p>
          {reason && <p className="mt-1 text-sm text-slate-600">{reason}</p>}
        </div>
        <span className={`rounded-full px-2 py-0.5 text-xs ${statusStyle[status]}`}>{status}</span>
      </div>

      {error && (
        <p role="alert" className={`${errorBox} mt-3`}>
          {error.message}
        </p>
      )}

      {canChange && panel === null && (
        <div className="mt-3 flex gap-2">
          {/* Only patients get `doctor` in the data, and only patients may reschedule. */}
          {doctor && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setPanel('reschedule')}
            >
              Reschedule
            </button>
          )}
          <button type="button" className={secondaryButton} onClick={() => setPanel('cancel')}>
            Cancel
          </button>
        </div>
      )}

      {canChange && panel === 'cancel' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Cancel this appointment?</span>
          <button
            type="button"
            className={primaryButton}
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            {cancel.isPending ? 'Cancelling…' : 'Yes, cancel it'}
          </button>
          <button type="button" className={secondaryButton} onClick={() => setPanel(null)}>
            Keep it
          </button>
        </div>
      )}

      {canChange && panel === 'reschedule' && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <SlotPicker doctorId={doctorId} selectedId={slot?.id ?? null} onSelect={setSlot} />
          <div className="mt-4 flex flex-wrap gap-2">
            {slot && (
              <button
                type="button"
                className={primaryButton}
                disabled={move.isPending}
                onClick={() => move.mutate(slot.id)}
              >
                {move.isPending
                  ? 'Moving…'
                  : `Move to ${formatDay(slot.start)}, ${formatTime(slot.start)}`}
              </button>
            )}
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setPanel(null);
                setSlot(null);
                move.reset();
              }}
            >
              Keep the current time
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
