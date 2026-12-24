import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { api } from '../src/lib/api';
import { useAuthStore } from '../src/stores/auth';
import { admin, answer, doctor, doctorRao, failure, pageOf, patient } from './helpers/fake-api';
import { openApp } from './helpers/open-app';

describe('logging in', () => {
  it('sends a visitor to the login page, and afterwards to the page they wanted', async () => {
    answer('GET /appointments', () => pageOf('appointments', []));
    const calls = answer('POST /auth/login', () => ({ user: patient, accessToken: 'token-1' }));
    const person = openApp('/appointments');

    await person.type(await screen.findByLabelText('Email'), patient.email);
    await person.type(screen.getByLabelText('Password'), 'a-good-password');
    await person.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { name: 'My visits' })).toBeInTheDocument();
    expect(calls[0].body).toEqual({ email: patient.email, password: 'a-good-password' });
  });

  it('says so when the password is wrong, and stays on the page', async () => {
    answer('POST /auth/login', () =>
      failure(401, 'INVALID_CREDENTIALS', 'Incorrect email or password'),
    );
    const person = openApp('/login');

    await person.type(await screen.findByLabelText('Email'), patient.email);
    await person.type(screen.getByLabelText('Password'), 'wrong');
    await person.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password');
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('does not bother the server with an email that cannot be right', async () => {
    const calls = answer('POST /auth/login', () => ({}));
    const person = openApp('/login');

    await person.type(await screen.findByLabelText('Email'), 'asha');
    await person.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('logs out on the server and on the screen', async () => {
    answer('GET /appointments', () => pageOf('appointments', []));
    const calls = answer('POST /auth/logout', () => ({}));
    const person = openApp('/appointments', { as: patient });

    await person.click(await screen.findByRole('button', { name: /Account and theme/ }));
    await person.click(screen.getByText('Log out'));

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(calls).toHaveLength(1);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});

describe('an access token that ran out', () => {
  // The server answers 401 to the old token and accepts the new one.
  function expiredSession() {
    useAuthStore.setState({ status: 'authenticated', user: patient, accessToken: 'old' });
    answer('GET /doctors', ({ token }) =>
      token === 'Bearer new' ? pageOf('doctors', [doctorRao]) : failure(401, 'UNAUTHORIZED', ''),
    );
  }

  it('is replaced once, even when five requests fail at the same moment', async () => {
    expiredSession();
    const refreshes = answer('POST /auth/refresh', () => ({ user: patient, accessToken: 'new' }));

    const results = await Promise.all([1, 2, 3, 4, 5].map(() => api('/doctors')));

    expect(results).toHaveLength(5);
    // Two at the same time would look like a stolen token to the server, and log the person out.
    expect(refreshes).toHaveLength(1);
  });

  // Found by GitHub's slower computer: the first request had already fetched a new token when the
  // "expired" answer to the second one arrived, and that one fetched another.
  it('is not replaced again for a request whose "expired" answer comes late', async () => {
    expiredSession();
    const refreshes = answer('POST /auth/refresh', () => ({ user: patient, accessToken: 'new' }));
    let sendLateAnswer = () => {};
    const late = new Promise<void>((done) => (sendLateAnswer = done));
    answer('GET /appointments', async ({ token }) => {
      if (token === 'Bearer new') return pageOf('appointments', []);
      await late;
      return failure(401, 'UNAUTHORIZED', '');
    });

    const slow = api('/appointments');
    await api('/doctors'); // fails, fetches a new token and succeeds
    sendLateAnswer();

    await expect(slow).resolves.toMatchObject({ total: 0 });
    expect(refreshes).toHaveLength(1);
  });

  it('ends the session when it cannot be replaced', async () => {
    expiredSession();
    answer('POST /auth/refresh', () => failure(401, 'UNAUTHORIZED', 'Please log in'));

    await expect(api('/doctors')).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().status).toBe('anonymous');
  });
});

describe('who sees which page', () => {
  it.each([
    ['a patient', patient],
    ['a doctor', doctor],
  ])('keeps %s out of the admin screens', async (_, user) => {
    const adminCalls = answer('GET /admin/stats', () => ({}));
    answer('GET /doctors', () => pageOf('doctors', []));
    openApp('/admin', { as: user });

    expect(await screen.findByRole('region', { name: 'Doctors' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Overview' })).not.toBeInTheDocument();
    expect(adminCalls).toHaveLength(0);
  });

  it('starts an admin on the overview', async () => {
    const day = { date: '2026-12-24', visits: 3, free: 7 };
    answer('GET /admin/stats', () => ({
      doctors: { active: 8, invited: 1, off: 0 },
      patients: 4,
      days: [day],
    }));
    openApp('/', { as: admin });

    expect(await screen.findByText('3 visits today')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Thursday, 24 December: 3 booked, 7 free' }),
    ).toHaveAttribute('href', '/admin/visits?day=2026-12-24');
  });

  it('shows a doctor no booking calendar', async () => {
    answer('GET /doctors', () => pageOf('doctors', [doctorRao]));
    openApp('/', { as: doctor });

    expect(await screen.findByText(/booked from a patient account/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Pick a time')).not.toBeInTheDocument());
  });
});
