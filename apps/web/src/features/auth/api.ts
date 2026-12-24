import { api } from '../../lib/api';
import { useAuthStore, type User } from '../../stores/auth';

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput extends LoginInput {
  name: string;
}

export async function login(input: LoginInput): Promise<void> {
  const data = await api<{ user: User; accessToken: string }>('/auth/login', {
    method: 'POST',
    body: input,
    auth: false,
  });
  useAuthStore.getState().setSession(data.user, data.accessToken);
}

// The API's register call does not log you in (it returns only the user), so we log in right after.
export async function register(input: RegisterInput): Promise<void> {
  await api('/auth/register', { method: 'POST', body: input, auth: false });
  await login({ email: input.email, password: input.password });
}

// A new doctor turns the invite link into a password. Like register, this does not log them in.
export async function acceptInvite(token: string, password: string): Promise<void> {
  const { user } = await api<{ user: User }>('/auth/accept-invite', {
    method: 'POST',
    body: { token, password },
    auth: false,
  });
  await login({ email: user.email, password });
}

export async function logout(): Promise<void> {
  try {
    await api('/auth/logout', { method: 'POST', auth: false });
  } finally {
    // Even if the network call fails, forget the session on this device.
    useAuthStore.getState().clearSession();
  }
}
