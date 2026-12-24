import { doctorName, formatDay, formatTime } from '../lib/clinic-time-text';
import type { Email } from '../lib/mailer';
import { layout } from './layout';

export function inviteEmail({
  doctor,
  invite,
  webUrl,
}: {
  doctor: { name: string; email: string };
  invite: { token: string; expiresAt: Date };
  webUrl: string;
}): Email {
  const until = `${formatDay(invite.expiresAt)}, ${formatTime(invite.expiresAt)}`;
  return {
    to: { name: doctor.name, address: doctor.email },
    subject: 'Choose your password for MedBook',
    ...layout({
      preview: `Your link works until ${until}.`,
      title: `Welcome, ${doctorName(doctor.name)}`,
      intro:
        'Your MedBook account is ready. Choose a password, then set your weekly hours. ' +
        'After that, patients can book you.',
      // After the "#", so the browser never sends it to a server (decision 062).
      button: { label: 'Choose my password', url: `${webUrl}/invite#${invite.token}` },
      outro:
        `The link works once, until ${until}. It is only for you, so please do not forward it. ` +
        'If you did not expect this email, you can ignore it.',
    }),
  };
}
