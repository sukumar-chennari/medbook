import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AdminDoctor } from '../src/features/admin/api';
import { admin, adminDoctor, answer, failure, pageOf, visit } from './helpers/fake-api';
import { openApp } from './helpers/open-app';

// The admin's doctors, filtered by status like the real endpoint.
function doctors(...list: AdminDoctor[]) {
  answer('GET /doctors', () => pageOf('doctors', []));
  answer('GET /admin/doctors', ({ query }) => {
    const status = query.get('status');
    return pageOf(
      'doctors',
      list.filter((d) => !status || d.status === status),
    );
  });
  answer('GET /admin/doctors/:id', () => ({ doctor: list[0] }));
  return list;
}

describe('adding a doctor', () => {
  const invited: AdminDoctor = {
    ...adminDoctor,
    id: 'd2',
    name: 'Tara Joshi',
    email: 'tara@example.com',
    status: 'invited',
    inviteExpiresAt: '2026-12-27T05:00:00Z',
  };

  async function fillIn(person: ReturnType<typeof openApp>) {
    await person.type(await screen.findByLabelText(/^Name, without/), 'Tara Joshi');
    await person.type(screen.getByLabelText('Email'), 'tara@example.com');
    await person.type(screen.getByLabelText('Speciality'), 'Cardiology');
    await person.type(screen.getByLabelText(/^Fee/), '650');
    await person.click(screen.getByRole('button', { name: 'Add and send the invite' }));
  }

  // The answer after adding: the doctor, and whether the email went out.
  function addingWorks(emailed: boolean) {
    const list = doctors();
    return answer('POST /admin/doctors', () => {
      list.push(invited);
      const invite = { token: 'secret', expiresAt: invited.inviteExpiresAt, emailed };
      return { doctor: invited, invite };
    });
  }

  it('says the invite is on its way, and still shows the link with the secret after the #', async () => {
    const calls = addingWorks(true);
    const person = openApp('/admin/doctors/new', { as: admin });

    await fillIn(person);

    expect(
      await screen.findByRole('heading', { name: 'The invite is on its way to Dr. Tara Joshi' }),
    ).toBeInTheDocument();
    const link = await screen.findByLabelText<HTMLInputElement>('Invite link');
    expect(link.value).toMatch(/\/invite#secret$/);
    expect(calls[0].body).toEqual({
      name: 'Tara Joshi',
      email: 'tara@example.com',
      speciality: 'Cardiology',
      consultationFee: 650, // a number, not the text from the box
      bio: '',
    });
  });

  it('asks the admin to send the link when the email did not go out', async () => {
    addingWorks(false);
    const person = openApp('/admin/doctors/new', { as: admin });

    await fillIn(person);

    expect(
      await screen.findByRole('heading', { name: /The email did not go out/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText<HTMLInputElement>('Invite link').value).toMatch(/#secret$/);
  });

  it('puts "already exists" next to the email', async () => {
    doctors();
    answer('POST /admin/doctors', () =>
      failure(409, 'EMAIL_TAKEN', 'An account with this email already exists'),
    );
    const person = openApp('/admin/doctors/new', { as: admin });

    await fillIn(person);

    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInvalid();
  });
});

describe('switching a doctor off and on', () => {
  it('asks first, and says that booked visits stay', async () => {
    const list = doctors({ ...adminDoctor, upcomingVisits: 2 });
    const calls = answer('POST /admin/doctors/d1/deactivate', () => {
      list[0] = { ...list[0], status: 'off' };
      return { doctor: list[0] };
    });
    const person = openApp('/admin/doctors/d1', { as: admin });

    await person.click(await screen.findByRole('button', { name: 'Switch off' }));
    expect(screen.getByText(/The 2 booked visits stay/)).toBeInTheDocument();
    expect(calls).toHaveLength(0);

    await person.click(screen.getByRole('button', { name: 'Switch off' }));
    expect(await screen.findByRole('button', { name: 'Switch on' })).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  // This went wrong once: the doctor left the filtered list and disappeared from the screen.
  it('keeps the doctor on the screen after switching them on from "Switched off"', async () => {
    const list = doctors({ ...adminDoctor, status: 'off' });
    answer('POST /admin/doctors/d1/activate', () => {
      list[0] = { ...list[0], status: 'active' };
      return { doctor: list[0] };
    });
    const person = openApp('/admin/doctors?status=off', { as: admin });

    await person.click(await screen.findByRole('button', { name: 'Switch on' }));

    expect(await screen.findByText('No doctor matches this.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dr. Anika Rao' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch off' })).toBeInTheDocument();
  });
});

describe('all visits', () => {
  it('asks for one day when the address names one, and cancels after a second yes', async () => {
    doctors(adminDoctor);
    const list = [visit(24, '11:00', { patient: { id: 'p1', name: 'Asha Patient' } })];
    const reads = answer('GET /admin/appointments', () => pageOf('appointments', list));
    const calls = answer('POST /admin/appointments/visit-24-11:00/cancel', () => {
      list.pop();
      return {};
    });
    const person = openApp('/admin/visits?day=2026-12-24', { as: admin });

    await person.click(
      await screen.findByRole('button', { name: 'Cancel the visit of Asha Patient at 11:00 am' }),
    );
    expect(Object.fromEntries(reads[0].query)).toMatchObject({
      from: '2026-12-24',
      to: '2026-12-24',
      status: 'booked',
    });
    expect(calls).toHaveLength(0);

    const row = within(screen.getByRole('listitem'));
    await person.click(row.getByRole('button', { name: 'Cancel visit' }));

    expect(await screen.findByText(/Cancelled: Asha Patient with Dr. Anika Rao/)).toBeVisible();
    await waitFor(() =>
      expect(screen.getByText('No visits on Thursday, 24 December.')).toBeInTheDocument(),
    );
    expect(calls).toHaveLength(1);
  });
});
