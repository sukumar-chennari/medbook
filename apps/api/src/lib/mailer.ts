import { createTransport } from 'nodemailer';

export interface Email {
  to: { name: string; address: string };
  subject: string;
  html: string;
  text: string; // the same message for mail programs that show no HTML
}

// Tests hand in a fake one that only remembers what it was asked to send.
export interface Mailer {
  send(email: Email): Promise<void>;
}

// In development the mail server is Mailpit, a pretend mailbox: open http://localhost:8025 to read
// every email. Nothing leaves this computer. A real server is only another SMTP_URL.
export function createMailer(smtpUrl: string, from: string): Mailer {
  const transport = createTransport({
    url: smtpUrl,
    // Give up after a few seconds. The defaults wait for minutes, and an admin may be waiting.
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
  });
  return {
    async send(email) {
      try {
        await transport.sendMail({ from, ...email });
      } catch (err) {
        // Mail servers like to repeat the address in their answer ("no such user: asha@..."), and
        // this error ends up in the log and in Redis. So only the codes go on.
        const { code, responseCode } = err as { code?: string; responseCode?: number };
        // eslint-disable-next-line preserve-caught-error -- leaving the original out is the point
        throw new Error(`Email not sent: ${[code, responseCode].filter(Boolean).join(' ')}`);
      }
    },
  };
}
