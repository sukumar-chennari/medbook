import { Link } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { Icon, type IconName } from '../../components/Icon';
import { secondaryButton } from '../../components/styles';
import { clinicDateOf, daysAway, formatLongDay, formatTime } from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import { minutesUntil, timeAgo } from '../../lib/relative-time';
import type { Message, MessageKind } from './api';

const glyphs: Record<MessageKind, IconName> = {
  booked: 'plus',
  moved: 'arrow',
  cancelledByPatient: 'cross',
  cancelledByDoctor: 'cross',
  cancelledByClinic: 'cross',
  dayBefore: 'clock',
  hourBefore: 'clock',
};

// The API sends what happened, not a sentence. The words are chosen here, at the moment of reading:
// "tomorrow" in a reminder from yesterday has to become "today".
function sentence(kind: MessageKind, who: string, start: string, toPatient: boolean): string {
  switch (kind) {
    case 'booked':
      return `${who} booked a visit`;
    case 'moved':
      return `${who} moved a visit`;
    case 'cancelledByPatient':
      return `${who} cancelled a visit`;
    case 'cancelledByDoctor':
      return `${who} cancelled your visit`;
    case 'cancelledByClinic':
      return `The clinic cancelled ${toPatient ? 'your visit' : 'a visit'} with ${who}`;
    case 'dayBefore':
      return `Your visit with ${who} is ${daysAway(clinicDateOf(start))}`;
    case 'hourBefore':
      return `Your visit with ${who} starts ${minutesUntil(start)}`;
  }
}

// Names and times stay in one piece: no line break after "Dr." or before "pm".
const onePiece = (text: string) => text.replace(/\s/g, '\u00a0');
const dayAndTime = (moment: string) => `${formatLongDay(moment)}, ${onePiece(formatTime(moment))}`;

interface MessageRowProps {
  message: Message;
  isNew: boolean;
  onLeave: () => void; // called when a link in the row leads to another page
}

export function MessageRow({ message, isNew, onLeave }: MessageRowProps) {
  const { kind, visit, previousStart, createdAt } = message;
  const { doctor, patient } = visit;
  const who = doctor ? doctorName(doctor.name) : (patient?.name ?? '');
  const cancelled = glyphs[kind] === 'cross';

  return (
    <li className="flex gap-3.5 px-5 py-4 leading-snug">
      <span className="relative h-fit">
        <Avatar name={who} group={doctor?.speciality} />
        <span
          className={`absolute -right-2 -bottom-2 grid size-5 place-items-center rounded-full text-page ring-2 ring-page ${cancelled ? 'bg-alert' : 'bg-ink'}`}
        >
          <Icon name={glyphs[kind]} className="size-3 stroke-3" />
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-balance break-words ${isNew ? 'font-semibold' : 'text-ink-soft'}`}>
          {isNew && <span className="sr-only">New: </span>}
          {sentence(kind, onePiece(who), visit.start, Boolean(doctor))}
        </p>
        <p className={`mt-0.5 text-sm ${isNew ? '' : 'text-ink-soft'}`}>
          {previousStart && 'Now '}
          {dayAndTime(visit.start)}
        </p>
        {previousStart && <p className="text-sm text-ink-soft">Was {dayAndTime(previousStart)}</p>}
        <p className="mt-1 text-sm text-ink-soft">
          <time dateTime={createdAt}>{timeAgo(createdAt)}</time>
        </p>
        {cancelled && doctor && (
          <Link
            to={`/doctors/${doctor.id}`}
            onClick={onLeave}
            className={`${secondaryButton} mt-3 hover:bg-mist`}
          >
            Find a new time
          </Link>
        )}
      </div>
      {isNew && <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-ink" />}
    </li>
  );
}
