import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Avatar } from '../../components/Avatar';
import {
  dangerButton,
  errorBox,
  inkPrimaryButton,
  inkSecondaryButton,
  primaryButton,
  quietButton,
  secondaryButton,
} from '../../components/styles';
import {
  clinicDateOf,
  dateParts,
  daysAway,
  formatLongDay,
  formatTime,
  shortDay,
} from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import type { Slot } from '../doctors/api';
import { SlotPicker } from '../doctors/SlotPicker';
import { cancelAppointment, rescheduleAppointment, type Appointment } from './api';

interface AppointmentCardProps {
  appointment: Appointment;
  next?: boolean; // the next visit gets the large ink card, the others are plain rows
}

export function AppointmentCard({ appointment, next = false }: AppointmentCardProps) {
  const { id, doctorId, start, end, status, reason, doctor, patient } = appointment;
  const queryClient = useQueryClient();
  // Which extra panel is open under the card, if any.
  const [panel, setPanel] = useState<'cancel' | 'reschedule' | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['appointments'] });
    void queryClient.invalidateQueries({ queryKey: ['slots', doctorId] });
    void queryClient.invalidateQueries({ queryKey: ['doctor', doctorId] });
    void queryClient.invalidateQueries({ queryKey: ['doctors'] });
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

  // A patient sees the doctor, a doctor sees the patient.
  const who = doctor ? doctorName(doctor.name) : (patient?.name ?? '');
  const avatar = <Avatar name={who} group={doctor?.speciality} />;
  const date = clinicDateOf(start);

  const actions = canChange && panel === null && (
    <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1">
      {/* Only patients get `doctor` in the data, and only patients may reschedule. */}
      {doctor && (
        <button
          type="button"
          className={next ? inkPrimaryButton : secondaryButton}
          onClick={() => setPanel('reschedule')}
        >
          Reschedule
        </button>
      )}
      <button
        type="button"
        className={next ? inkSecondaryButton : doctor ? quietButton : secondaryButton}
        onClick={() => setPanel('cancel')}
      >
        Cancel visit
      </button>
    </div>
  );

  return (
    <>
      {next ? (
        <div className="on-ink rounded-2xl p-5 sm:p-7">
          <p className="opacity-75">
            {doctor ? 'Your next visit is' : 'Your next patient is'} {daysAway(date)}
          </p>
          <p className="title mt-1 text-3xl sm:text-4xl">
            {formatLongDay(start)}, {formatTime(start)}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-3.5 gap-y-4">
            {avatar}
            <div className="min-w-0 flex-1 basis-40 leading-snug">
              <p className="font-medium">{who}</p>
              {doctor && <p className="text-sm opacity-75">{doctor.speciality}</p>}
              {reason && <p className="text-sm break-words opacity-75">{reason}</p>}
            </div>
            {actions}
          </div>
        </div>
      ) : (
        <VisitRow
          appointment={appointment}
          day={shortDay(date)}
          who={who}
          avatar={avatar}
          actions={actions}
        />
      )}
      <span className="sr-only">Until {formatTime(end)}</span>

      {error && (
        <p role="alert" className={`${errorBox} mx-4 my-4`}>
          {error.message}
        </p>
      )}

      {canChange && panel === 'cancel' && (
        <div
          className={`flex flex-wrap items-center gap-3 bg-mist p-4 sm:px-5 ${next ? 'mt-2 rounded-2xl' : ''}`}
        >
          <p className="mr-auto">
            Cancel this visit? The time opens up for {doctor ? 'other patients' : 'someone else'}.
          </p>
          <button type="button" className={secondaryButton} onClick={() => setPanel(null)}>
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
        <div
          className={next ? 'mt-2 rounded-2xl border border-line p-4 sm:p-5' : 'px-4 pb-5 sm:px-5'}
        >
          <SlotPicker
            title="Pick a new time"
            doctorId={doctorId}
            selectedId={slot?.id ?? null}
            onSelect={setSlot}
          />
          <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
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
    </>
  );
}

function VisitRow({
  appointment,
  day,
  who,
  avatar,
  actions,
}: {
  appointment: Appointment;
  day: string;
  who: string;
  avatar: ReactNode;
  actions: ReactNode;
}) {
  const { start, status, reason, doctor } = appointment;
  const { weekday, day: dayNumber, month } = dateParts(clinicDateOf(start));
  const cancelled = status === 'cancelled';
  const near = day === 'Today' || day === 'Tomorrow';

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:px-5">
      <p className={`w-26 leading-snug ${cancelled ? 'text-ink-soft' : ''}`}>
        <span className={`block font-semibold ${cancelled ? 'line-through' : ''}`}>
          {formatTime(start)}
        </span>
        <span className="text-sm text-ink-soft">
          {near ? day : `${weekday} ${dayNumber} ${month}`}
        </span>
        {/* On a phone the status goes here, so it does not need a line of its own. */}
        {status !== 'booked' && (
          <span className="block text-sm capitalize sm:hidden">{status}</span>
        )}
      </p>
      <span className="max-sm:hidden">{avatar}</span>
      <div className="min-w-0 flex-1 basis-36 leading-snug">
        <p className={cancelled ? 'text-ink-soft' : 'font-medium'}>{who}</p>
        {doctor && <p className="text-sm text-ink-soft">{doctor.speciality}</p>}
        {reason && <p className="text-sm break-words text-ink-soft">{reason}</p>}
      </div>
      {status !== 'booked' && (
        <span className="rounded-md bg-mist px-2 py-1 text-sm text-ink-soft capitalize max-sm:hidden">
          {status}
        </span>
      )}
      {actions}
    </div>
  );
}
