import type { Email, Mailer } from '../../src/lib/mailer';

// A mail server for tests: remembers every email, sends none, and is "down" when we say so.
export interface FakeMailer extends Mailer {
  sent: Email[];
  down: boolean;
}

export function createFakeMailer(): FakeMailer {
  const mailer: FakeMailer = {
    sent: [],
    down: false,
    async send(email) {
      if (mailer.down) throw new Error('Email not sent: ECONNREFUSED');
      mailer.sent.push(email);
    },
  };
  return mailer;
}
