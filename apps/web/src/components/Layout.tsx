import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { logout } from '../features/auth/api';
import { useAuthStore } from '../stores/auth';

// The frame around every logged-in page: top bar with the user's name and a log out button.
export function Layout() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Admins have no appointments of their own (the API answers 403), so no link for them.
  const links = [{ to: '/', label: 'Find a doctor' }];
  if (user?.role === 'patient') links.push({ to: '/appointments', label: 'My appointments' });
  if (user?.role === 'doctor') {
    links.push({ to: '/appointments', label: 'My patients' });
    links.push({ to: '/availability', label: 'My hours' });
  }

  async function onLogout() {
    await logout();
    queryClient.clear(); // forget cached data so the next person on this browser sees none of it
    void navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-5">
            <span className="text-lg font-bold text-teal-700">MedBook</span>
            <nav className="flex gap-4 text-sm" aria-label="Main">
              {links.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  end
                  className="text-slate-600 aria-[current=page]:font-semibold aria-[current=page]:text-teal-700"
                >
                  {link.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span>
              {user?.name}{' '}
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{user?.role}</span>
            </span>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-50"
            >
              Log out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
