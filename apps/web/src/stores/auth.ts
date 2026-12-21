import { create } from 'zustand';

export type Role = 'patient' | 'doctor' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

// 'loading'       = the page just opened and we are still asking the API "am I logged in?"
// 'anonymous'     = nobody is logged in
// 'authenticated' = we have a user and an access token
type Status = 'loading' | 'anonymous' | 'authenticated';

interface AuthState {
  status: Status;
  user: User | null;
  // The short-lived access token lives ONLY here, in memory. It is never written to
  // localStorage, so a script injected into the page cannot find it in storage. When the
  // page reloads it is gone, and the httpOnly refresh cookie is used to get a new one.
  accessToken: string | null;
  setSession: (user: User, accessToken: string) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'loading',
  user: null,
  accessToken: null,
  setSession: (user, accessToken) => set({ status: 'authenticated', user, accessToken }),
  clearSession: () => set({ status: 'anonymous', user: null, accessToken: null }),
}));
