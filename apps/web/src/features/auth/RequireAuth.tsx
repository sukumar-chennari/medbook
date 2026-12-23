import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuthStore } from '../../stores/auth';

// The door guard for every page that needs a login. This is only about user experience:
// the API is what really protects the data, so a visitor who skips this guard still gets 401.
export function RequireAuth() {
  const status = useAuthStore((s) => s.status);
  const location = useLocation();

  if (status === 'loading') {
    return (
      <p role="status" className="p-10 text-center text-slate-500">
        Loading…
      </p>
    );
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <Outlet />;
}
