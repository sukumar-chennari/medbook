import { useEffect } from 'react';
import { Link, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { AppointmentsPage } from './features/appointments/AppointmentsPage';
import { AvailabilityPage } from './features/availability/AvailabilityPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { RequireAuth } from './features/auth/RequireAuth';
import { DoctorPage } from './features/doctors/DoctorPage';
import { DoctorSearchPage } from './features/doctors/DoctorSearchPage';
import { refreshSession } from './lib/api';
import { useAuthStore } from './stores/auth';

function NotFound() {
  return (
    <main className="p-10 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-3 inline-block text-teal-700 hover:underline">
        Go home
      </Link>
    </main>
  );
}

export function App() {
  // When the page opens (or reloads) the access token is gone from memory. Ask the API for a new one
  // with the refresh cookie. If that fails, nobody is logged in. (refreshSession shares one request,
  // so React StrictMode running this effect twice in development does not refresh twice.)
  useEffect(() => {
    void refreshSession().then((ok) => {
      if (!ok) useAuthStore.getState().clearSession();
    });
  }, []);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<DoctorSearchPage />} />
          <Route path="doctors/:id" element={<DoctorPage />} />
          <Route path="appointments" element={<AppointmentsPage />} />
          <Route path="availability" element={<AvailabilityPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
