import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '../src/features/notifications/api';
import { useAuthStore } from '../src/stores/auth';
import {
  admin,
  answer,
  doctor,
  doctorRao,
  failure,
  NOW,
  pageOf,
  patient,
  slotAt,
} from './helpers/fake-api';
import { openApp } from './helpers/open-app';

const anika = { id: doctor.id, name: doctor.name, speciality: 'Cardiology' };
const asha = { id: patient.id, name: patient.name };
const minutesAgo = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

let count = 0;
// One message about a visit on Monday 28 December at 11:00.
function message(kind: Message['kind'], changes: Partial<Message> = {}): Message {
  const visit = { id: 'v1', start: slotAt(28, '11:00').start };
  const other = /ByDoctor|ByClinic|Before/.test(kind) ? { doctor: anika } : { patient: asha };
  return {
    id: `message-${++count}`,
    kind,
    read: false,
    createdAt: minutesAgo(5),
    visit: { ...visit, ...other },
    ...changes,
  };
}

// A server that remembers what was read, like the real one.
function serve(messages: Message[]) {
  const lists = answer('GET /notifications', () => ({
    unread: messages.filter((m) => !m.read).length,
    notifications: messages,
  }));
  const reads = answer('POST /notifications/read', ({ body }) => {
    const { ids } = body as { ids: string[] };
    messages = messages.map((m) => (ids.includes(m.id) ? { ...m, read: true } : m));
    return new Response(null, { status: 204 }) as never;
  });
  return {
    lists,
    reads,
    add: (m: Message) => {
      messages = [m, ...messages];
    },
  };
}

const bell = (name: string | RegExp) => screen.findByRole('button', { name });
const panel = () => screen.getByRole('region', { name: 'Notifications' });
const rows = () =>
  within(panel())
    .getAllByRole('listitem')
    .map((row) => row.textContent.replaceAll('\u00a0', ' '));

const openVisits = (as = patient) => {
  answer('GET /appointments', () => pageOf('appointments', []));
  return openApp('/appointments', { as });
};

describe('the bell', () => {
  it('shows how many messages are new, and what they say', async () => {
    serve([
      message('cancelledByDoctor'),
      message('cancelledByClinic', { createdAt: minutesAgo(130) }),
      message('dayBefore', { read: true, createdAt: minutesAgo(60 * 20) }),
    ]);
    const person = openVisits();

    await person.click(await bell('Notifications, 2 new'));

    expect(rows()).toEqual([
      expect.stringMatching(
        /New: Dr\. Anika Rao cancelled your visitMonday, 28 December, 11:00 am5 minutes agoFind a new time/,
      ),
      expect.stringMatching(
        /New: The clinic cancelled your visit with Dr\. Anika Rao.*2 hours ago/,
      ),
      expect.stringMatching(/^ARYour visit with Dr\. Anika Rao is in 4 days.*yesterday$/),
    ]);
  });

  it('tells a doctor what patients did, and where a moved visit was before', async () => {
    serve([
      message('booked'),
      message('moved', { previousStart: slotAt(26, '16:30').start }),
      message('cancelledByPatient'),
      message('cancelledByClinic', {
        visit: { id: 'v2', start: slotAt(28, '11:00').start, patient: asha },
      }),
    ]);
    const person = openVisits(doctor);

    await person.click(await bell('Notifications, 4 new'));

    const [booked, moved, cancelled, byClinic] = rows();
    expect(booked).toContain('Asha Patient booked a visit');
    expect(moved).toMatch(
      /Asha Patient moved a visitNow Monday, 28 December, 11:00 amWas Saturday, 26 December, 4:30 pm/,
    );
    expect(cancelled).toContain('Asha Patient cancelled a visit');
    expect(byClinic).toContain('The clinic cancelled a visit with Asha Patient');
    // The doctor cannot rebook for a patient.
    expect(within(panel()).queryByRole('link')).not.toBeInTheDocument();
  });

  it('writes a reminder as it is true at this moment', async () => {
    const at = (clock: string) => ({ id: 'v1', start: slotAt(24, clock).start, doctor: anika });
    serve([
      message('hourBefore', { visit: at('09:40'), createdAt: minutesAgo(20) }),
      message('dayBefore', { visit: at('17:00'), createdAt: minutesAgo(16 * 60) }),
    ]);
    const person = openVisits();

    await person.click(await bell('Notifications, 2 new'));

    expect(rows()[0]).toContain('Your visit with Dr. Anika Rao starts in 40 minutes');
    // It was "tomorrow" when the reminder was made, yesterday evening.
    expect(rows()[1]).toContain('Your visit with Dr. Anika Rao is today');
  });

  it('marks what you saw as read, but still shows what was new until you close it', async () => {
    const [first, second] = [message('booked'), message('booked', { read: true })];
    const { reads } = serve([first, second]);
    const person = openVisits(doctor);

    await person.click(await bell('Notifications, 1 new'));

    await bell('Notifications');
    expect(reads.map((call) => call.body)).toEqual([{ ids: [first.id] }]);
    expect(rows()[0]).toContain('New: ');
    expect(rows()[1]).not.toContain('New: ');

    await person.click(await bell('Notifications')); // close
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    await person.click(await bell('Notifications')); // and open again
    expect(rows()[0]).not.toContain('New: ');
    expect(reads).toHaveLength(1);
  });

  it('opens at the newest message, not where you scrolled to last time', async () => {
    serve([message('booked', { read: true })]);
    const person = openVisits(doctor);
    const button = await bell('Notifications');
    await person.click(button);
    const opened = panel();
    opened.scrollTop = 300;
    await person.click(button);

    await person.click(button);

    expect(panel()).toBe(opened);
    expect(opened.scrollTop).toBe(0);
  });

  it('looks for new messages when you open it, and marks those when you close it', async () => {
    const { add, reads } = serve([]);
    const person = openVisits(doctor);
    const button = await bell('Notifications');
    await person.click(button);
    expect(await screen.findByText('Nothing here yet')).toBeVisible();
    await person.click(button);

    const late = message('booked');
    add(late);
    await person.click(button);
    await bell('Notifications, 1 new');
    expect(reads).toHaveLength(0);

    await person.click(button);
    await waitFor(() => expect(reads.map((call) => call.body)).toEqual([{ ids: [late.id] }]));
    await bell('Notifications');
  });

  it('asks again every minute', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(NOW) });
    const { add, lists } = serve([]);
    openVisits(doctor);
    await screen.findByText('Nothing here yet');
    expect(lists).toHaveLength(1);

    add(message('booked'));
    await vi.advanceTimersByTimeAsync(61_000);

    await bell('Notifications, 1 new');
  });

  it('gets the number back when the server could not save it', async () => {
    serve([message('booked')]);
    const calls = answer('POST /notifications/read', () => failure(500, 'INTERNAL', 'Broken'));
    const person = openVisits(doctor);

    await person.click(await bell('Notifications, 1 new'));

    await waitFor(() => expect(calls).toHaveLength(1));
    await bell('Notifications, 1 new');
    expect(calls).toHaveLength(1); // and it does not keep trying
  });

  it('leads from a cancelled visit to the calendar of that doctor', async () => {
    serve([message('cancelledByDoctor')]);
    answer('GET /doctors', () => pageOf('doctors', [doctorRao]));
    answer('GET /doctors/specialities', () => ({ specialities: ['Cardiology'] }));
    answer('GET /doctors/:id', () => ({ doctor: doctorRao }));
    answer('GET /doctors/:id/slots', () => ({ slots: [slotAt(28, '12:00')] }));
    const person = openVisits();
    await person.click(await bell('Notifications, 1 new'));

    await person.click(within(panel()).getByRole('link', { name: 'Find a new time' }));

    expect(await screen.findByRole('heading', { name: 'Dr. Anika Rao' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument();
  });

  it('says so when the messages cannot be loaded, and the page still works', async () => {
    answer('GET /notifications', () => failure(400, 'BROKEN', 'Something went wrong'));
    const person = openVisits();

    await person.click(await bell('Notifications'));
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(await screen.findByText('No visits coming up.')).toBeInTheDocument();
  });

  it('never shows the messages of one person to the next one on the same browser', async () => {
    answer('GET /notifications', ({ token }) =>
      token === 'Bearer token-1'
        ? { unread: 1, notifications: [message('booked')] }
        : { unread: 0, notifications: [] },
    );
    openVisits(doctor);
    await bell('Notifications, 1 new');

    act(() => useAuthStore.getState().setSession(patient, 'token-2'));

    await bell('Notifications');
  });

  it('is not there for an admin', async () => {
    answer('GET /admin/stats', () => failure(400, 'BROKEN', 'No numbers'));
    openApp('/admin', { as: admin });

    await bell(/Account and theme/);
    expect(screen.queryByRole('button', { name: /Notifications/ })).not.toBeInTheDocument();
  });
});
