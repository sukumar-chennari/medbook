import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuthStore, type Role } from '../../stores/auth';

export function Loading() {
  return (
    <p role="status" className="p-10 text-center text-ink-soft">
      Loading…
    </p>
  );
}

// The door guard for every page that needs a login, or one role. This is only about user experience:
// the API is what really protects the data, so a visitor who skips this guard still gets 401.
export function RequireAuth({ role }: { role?: Role }) {
  const status = useAuthStore((s) => s.status);
  const ownRole = useAuthStore((s) => s.user?.role);
  const location = useLocation();

  if (status === 'loading') return <Loading />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  // Logged in, but this part is for somebody else: go to your own start page.
  if (role && ownRole !== role) return <Navigate to="/" replace />;
  return <Outlet />;
}
