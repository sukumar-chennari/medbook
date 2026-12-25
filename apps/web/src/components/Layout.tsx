import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { logout } from '../features/auth/api';
import { Bell } from '../features/notifications/Bell';
import { useAuthStore, type Role } from '../stores/auth';
import { AccountMenu } from './AccountMenu';
import { Icon, type IconName } from './Icon';
import { Logo } from './Logo';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
}

const find: NavItem = { to: '/', label: 'Doctors', icon: 'search' };

const navigation: Record<Role, NavItem[]> = {
  patient: [find, { to: '/appointments', label: 'My visits', icon: 'calendar' }],
  doctor: [
    { to: '/appointments', label: 'My patients', icon: 'calendar' },
    { to: '/availability', label: 'My hours', icon: 'clock' },
    find,
  ],
  admin: [
    { to: '/admin', label: 'Overview', icon: 'chart' },
    { to: '/admin/doctors', label: 'Doctors', icon: 'people' },
    { to: '/admin/visits', label: 'Visits', icon: 'calendar' },
  ],
};

// The frame around every logged-in page. On a wide screen the links sit in the top bar;
// on a phone they are a tab bar at the bottom, within reach of a thumb.
export function Layout() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const items = user ? navigation[user.role] : [];
  // The page of one doctor belongs to the "Doctors" link too.
  const isCurrent = (to: string) =>
    pathname === to ||
    (to !== '/admin' && pathname.startsWith(to === '/' ? '/doctors/' : `${to}/`));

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
    <div className="min-h-dvh pb-16 md:pb-0">
      <header className="sticky top-0 z-20 flex h-15 items-center gap-6 border-b border-line bg-page px-4 sm:px-6">
        <Link to="/" className="rounded-lg" aria-label="MedBook, home">
          <Logo />
        </Link>
        <nav className="hidden gap-1 md:flex" aria-label="Main">
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isCurrent(item.to) ? 'page' : undefined}
              className="rounded-lg px-3 py-1.5 font-medium text-ink-soft hover:text-ink aria-[current=page]:bg-mist aria-[current=page]:text-ink"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {/* No message is ever for an admin, so they have no bell. */}
          {user && user.role !== 'admin' && <Bell user={user} />}
          {user && <AccountMenu user={user} onLogout={() => void onLogout()} />}
        </div>
      </header>

      <main>
        <Outlet />
      </main>

      {items.length > 1 && (
        <nav
          className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-page pb-[env(safe-area-inset-bottom)] md:hidden"
          aria-label="Main"
        >
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isCurrent(item.to) ? 'page' : undefined}
              className="flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-ink-soft aria-[current=page]:text-ink"
            >
              <Icon name={item.icon} />
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
