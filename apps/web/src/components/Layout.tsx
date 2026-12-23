import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { logout } from '../features/auth/api';
import { useAuthStore, type Role } from '../stores/auth';
import { Icon, type IconName } from './Icon';
import { quietButton } from './styles';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
}

const find: NavItem = { to: '/', label: 'Find a doctor', icon: 'search' };

// Admins have no appointments of their own (the API answers 403), so no link for them.
const navigation: Record<Role, NavItem[]> = {
  patient: [find, { to: '/appointments', label: 'My appointments', icon: 'calendar' }],
  doctor: [
    { to: '/appointments', label: 'My patients', icon: 'calendar' },
    { to: '/availability', label: 'My hours', icon: 'clock' },
    find,
  ],
  admin: [find],
};

// The frame around every logged-in page. On a wide screen the links sit in the top bar;
// on a phone they are a tab bar at the bottom, within reach of a thumb.
export function Layout() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const items = user ? navigation[user.role] : [];

  // A new page starts at the top, as on a normal website.
  // (The braces matter: new browsers return a Promise from scrollTo, and an effect may return
  // only a clean-up function.)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  async function onLogout() {
    await logout();
    queryClient.clear(); // forget cached data so the next person on this browser sees none of it
    void navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-dvh pb-24 md:pb-12">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-18 max-w-6xl items-center gap-4 px-4 md:gap-8 sm:px-6">
          <Link to="/" className="plate rounded-lg px-4 pt-2.5 pb-2" aria-label="MedBook, home">
            <span className="lettering block text-xl">MedBook</span>
          </Link>
          <nav className="hidden h-full gap-7 md:flex" aria-label="Main">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className="flex items-center border-y-3 border-transparent font-medium text-ink-soft hover:text-ink aria-[current=page]:border-b-enamel aria-[current=page]:font-semibold aria-[current=page]:text-enamel"
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
            <p className="min-w-0 text-right leading-tight">
              <span className="block truncate font-semibold">{user?.name}</span>
              <span className="block text-sm text-ink-soft capitalize">{user?.role}</span>
            </p>
            <button
              type="button"
              className={`${quietButton} -mr-2 shrink-0 max-sm:px-2`}
              onClick={() => void onLogout()}
            >
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
        <Outlet />
      </main>

      {items.length > 1 && (
        <nav
          className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
          aria-label="Main"
        >
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className="flex h-16 flex-1 flex-col items-center justify-center gap-1 border-t-3 border-transparent text-sm font-medium text-ink-soft aria-[current=page]:border-enamel aria-[current=page]:font-semibold aria-[current=page]:text-enamel"
            >
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
