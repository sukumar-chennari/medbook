import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { answer, doctor, failure } from './helpers/fake-api';
import { openApp } from './helpers/open-app';

async function fillIn(person: ReturnType<typeof openApp>, password: string, repeat: string) {
  await person.type(await screen.findByLabelText('New password'), password);
  await person.type(screen.getByLabelText('Repeat the password'), repeat);
  await person.click(screen.getByRole('button', { name: 'Save and log in' }));
}

describe('the invite page', () => {
  it('saves the password, logs the doctor in and opens "My hours"', async () => {
    const invites = answer('POST /auth/accept-invite', () => ({ user: doctor }));
    const logins = answer('POST /auth/login', () => ({ user: doctor, accessToken: 'token-1' }));
    answer('GET /doctors/me/availability', () => ({ windows: [] }));
    const person = openApp('/invite#the-token');

    await fillIn(person, 'a-good-password', 'a-good-password');

    expect(await screen.findByRole('heading', { name: 'My hours' })).toBeInTheDocument();
    expect(invites[0].body).toEqual({ token: 'the-token', password: 'a-good-password' });
    expect(logins[0].body).toEqual({ email: doctor.email, password: 'a-good-password' });
  });

  it('catches a typing mistake before the link is used up', async () => {
    const invites = answer('POST /auth/accept-invite', () => ({ user: doctor }));
    const person = openApp('/invite#the-token');

    await fillIn(person, 'a-good-password', 'a-good-pasword');

    expect(await screen.findByText('The two passwords are not the same')).toBeInTheDocument();
    expect(invites).toHaveLength(0);
  });

  it('explains a link that was already used', async () => {
    answer('POST /auth/accept-invite', () =>
      failure(400, 'INVALID_INVITE', 'This link has expired or was already used'),
    );
    const person = openApp('/invite#old');

    await fillIn(person, 'a-good-password', 'a-good-password');

    expect(await screen.findByRole('alert')).toHaveTextContent('expired or was already used');
  });

  it('explains a link that was cut off', async () => {
    openApp('/invite');
    expect(await screen.findByText('This link is not complete')).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  });
});
