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
    <main className="flex min-h-dvh items-center justify-center p-5">
      <title>Page not found · MedBook</title>
      <div className="plate w-full max-w-lg rounded-xl px-10 py-12">
        <h1 className="lettering text-4xl">Page not found</h1>
        <p className="mt-3 text-lg text-white/90">The link may be old or mistyped.</p>
        <Link
          to="/"
          className="mt-6 inline-block font-semibold underline underline-offset-4 focus-visible:outline-marigold"
        >
          Go to the home page
        </Link>
      </div>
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
