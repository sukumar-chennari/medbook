import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  dangerButton,
  errorBox,
  primaryButton,
  quietButton,
  secondaryButton,
} from '../../components/styles';
import {
  clinicDateOf,
  dateParts,
  formatLongDay,
  formatTime,
  relativeDay,
} from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import type { Slot } from '../doctors/api';
import { SlotPicker } from '../doctors/SlotPicker';
import { cancelAppointment, rescheduleAppointment, type Appointment } from './api';

export function AppointmentCard({ appointment }: { appointment: Appointment }) {
  const { id, doctorId, start, end, status, reason, doctor, patient } = appointment;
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

  const date = clinicDateOf(start);
  const { weekday, day, month } = dateParts(date);
  const cancelled = status === 'cancelled';

  return (
    <li className="rounded-xl border border-line bg-white">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-4 p-4 sm:gap-x-6 sm:p-5">
        {/* The date as a small plate, so a list of visits reads down the left edge. */}
        <div
          className={`flex w-20 shrink-0 flex-col items-center self-start rounded-lg py-3.5 leading-tight ${
            cancelled ? 'bg-wall text-ink-soft' : 'plate'
          }`}
        >
          <span className="text-sm font-medium">{weekday}</span>
          <span className="lettering text-3xl">{day}</span>
          <span className="text-sm font-medium">{month}</span>
        </div>

        <div className="min-w-0 flex-1 basis-40">
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span
              className={`lettering text-2xl ${cancelled ? 'text-ink-soft line-through decoration-2' : ''}`}
            >
              {formatTime(start)}
            </span>
            <span className="text-ink-soft">
              {cancelled ? 'Cancelled' : status === 'completed' ? 'Completed' : relativeDay(date)}
            </span>
          </p>
          <p className="mt-1 text-lg font-semibold">
            {doctor ? doctorName(doctor.name) : patient?.name}
            {doctor?.speciality && (
              <span className="font-normal text-ink-soft"> · {doctor.speciality}</span>
            )}
          </p>
          {reason && <p className="mt-0.5 break-words text-ink-soft">{reason}</p>}
          <span className="sr-only">
            {formatLongDay(start)}, until {formatTime(end)}
          </span>
        </div>

        {canChange && panel === null && (
          <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1">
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
            <button type="button" className={quietButton} onClick={() => setPanel('cancel')}>
              Cancel visit
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className={`${errorBox} mx-4 mb-4 sm:mx-5 sm:mb-5`}>
          {error.message}
        </p>
      )}

      {canChange && panel === 'cancel' && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line p-4 sm:p-5">
          <p className="mr-auto font-semibold">
            Cancel this visit? The time opens up for other patients.
          </p>
          <button type="button" className={quietButton} onClick={() => setPanel(null)}>
            Keep it
          </button>
          <button
            type="button"
            className={dangerButton}
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            {cancel.isPending ? 'Cancelling…' : 'Cancel visit'}
          </button>
        </div>
      )}

      {canChange && panel === 'reschedule' && (
        <div className="border-t border-line p-4 sm:p-5">
          <h3 className="lettering mb-4 text-xl">Pick a new time</h3>
          <SlotPicker doctorId={doctorId} selectedId={slot?.id ?? null} onSelect={setSlot} />
          <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              className={quietButton}
              onClick={() => {
                setPanel(null);
                setSlot(null);
                move.reset();
              }}
            >
              Keep {formatTime(start)}
            </button>
            <button
              type="button"
              className={primaryButton}
              disabled={!slot || move.isPending}
              onClick={() => slot && move.mutate(slot.id)}
            >
              {move.isPending
                ? 'Moving…'
                : slot
                  ? `Move to ${dateParts(clinicDateOf(slot.start)).weekday}, ${formatTime(slot.start)}`
                  : 'Move visit'}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
