import { createServer, type AddressInfo, type Server } from 'node:net';
import { inviteEmail } from '../src/emails/invite';
import { reminderEmail } from '../src/emails/reminder';
import { doctorName } from '../src/lib/clinic-time-text';
import { createMailer } from '../src/lib/mailer';

const webUrl = 'https://medbook.example.com';

describe('reminderEmail', () => {
  const reminder = (now: string, start = '2026-12-25T05:30:00Z') =>
    reminderEmail({
      patient: { name: 'Asha Patient', email: 'asha@example.com' },
      doctor: { name: 'Anika Rao' },
      start: new Date(start),
      webUrl,
      now: new Date(now),
    });

  it('says who and when in Indian time, and links to the visits', () => {
    const email = reminder('2026-12-24T05:30:00Z');

    expect(email.to).toEqual({ name: 'Asha Patient', address: 'asha@example.com' });
    expect(email.subject).toBe('Your visit tomorrow at 11:00 am');
    for (const body of [email.html, email.text]) {
      expect(body).toContain('Friday, 25 December');
      expect(body).toContain('11:00 am');
      expect(body).toContain('Dr. Anika Rao');
      expect(body).toContain('https://medbook.example.com/appointments');
    }
  });

  it('counts days by the Indian calendar at the moment it is sent', () => {
    expect(reminder('2026-12-25T04:30:00Z').subject).toBe('Your visit today at 11:00 am');
    // Half past midnight in India is still "yesterday" in UTC.
    expect(reminder('2026-12-24T18:00:00Z', '2026-12-24T19:00:00Z').subject).toBe(
      'Your visit tomorrow at 12:30 am',
    );
    expect(reminder('2026-12-22T05:30:00Z').subject).toBe(
      'Your visit on Friday, 25 December at 11:00 am',
    );
  });

  // The inbox shows the subject on a locked phone.
  it('does not name the doctor in the subject', () => {
    expect(reminder('2026-12-24T05:30:00Z').subject).not.toMatch(/Rao/);
  });
});

describe('inviteEmail', () => {
  const invite = (name: string) =>
    inviteEmail({
      doctor: { name, email: 'priya@example.com' },
      invite: { token: 'the-token', expiresAt: new Date('2026-12-27T05:30:00Z') },
      webUrl,
    });

  it('has the link, with the secret after the #, and says until when it works', () => {
    const email = invite('Priya Das');

    expect(email.html).toContain('href="https://medbook.example.com/invite#the-token"');
    expect(email.text).toContain('https://medbook.example.com/invite#the-token');
    expect(email.text).toContain('Sunday, 27 December, 11:00 am');
    expect(email.subject).not.toContain('the-token');
  });

  it('shows a name with HTML in it as text', () => {
    const { html } = invite('<img src=x onerror="alert(1)">');

    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  });
});

it('does not write "Dr." twice', () => {
  expect([doctorName('Anika Rao'), doctorName('Dr. Anika Rao')]).toEqual([
    'Dr. Anika Rao',
    'Dr. Anika Rao',
  ]);
});

describe('createMailer', () => {
  const email = {
    to: { name: 'Asha', address: 'asha@example.com' },
    subject: 'Hello',
    html: '<p>Hello</p>',
    text: 'Hello',
  };
  let server: Server;
  const received: string[] = [];

  // A mail server in twenty lines. It knows everybody except "nobody@".
  beforeAll(async () => {
    server = createServer((socket) => {
      let readingBody = false;
      socket.write('220 ready\r\n');
      socket.on('data', (data) => {
        const text = data.toString();
        received.push(text);
        if (readingBody) {
          if (!text.endsWith('\r\n.\r\n')) return;
          readingBody = false;
          socket.write('250 ok\r\n');
        } else if (text.startsWith('DATA')) {
          readingBody = true;
          socket.write('354 go ahead\r\n');
        } else if (/^RCPT.*nobody@/.test(text)) {
          socket.write('550 5.1.1 <nobody@example.com> no such user\r\n');
        } else {
          socket.write('250 ok\r\n');
        }
      });
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const mailer = () =>
    createMailer(
      `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`,
      'MedBook <no-reply@example.com>',
    );

  it('sends a real email over SMTP', async () => {
    await mailer().send(email);

    const all = received.join('');
    expect(all).toContain('From: MedBook <no-reply@example.com>');
    expect(all).toContain('To: Asha <asha@example.com>');
    expect(all).toContain('Subject: Hello');
  });

  // The error ends up in the log and in Redis.
  it('keeps the address out of the error when the server refuses it', async () => {
    const refused = mailer().send({
      ...email,
      to: { name: 'Nobody', address: 'nobody@example.com' },
    });

    await expect(refused).rejects.toThrow('Email not sent: EENVELOPE 550');
    await expect(refused).rejects.not.toThrow(/nobody/);
  });
});
