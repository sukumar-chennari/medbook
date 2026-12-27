import { lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Logo } from './components/Logo';
import { primaryButton } from './components/styles';
import { AppointmentsPage } from './features/appointments/AppointmentsPage';
import { AvailabilityPage } from './features/availability/AvailabilityPage';
import { InvitePage } from './features/auth/InvitePage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { Loading, RequireAuth } from './features/auth/RequireAuth';
import { DoctorsWorkspace, FirstDoctor, OpenDoctor } from './features/doctors/DoctorsWorkspace';
import { refreshSession } from './lib/api';
import { useAuthStore } from './stores/auth';

// Patients and doctors never see the admin screens, so they do not download them either. The browser
// fetches them when an admin opens the first one.
type AdminScreens = typeof import('./features/admin');
const adminScreen = (name: keyof AdminScreens) =>
  lazy(async () => ({ default: (await import('./features/admin'))[name] }));

const OverviewPage = adminScreen('OverviewPage');
const DoctorsAdmin = adminScreen('DoctorsAdmin');
const FirstDoctorAdmin = adminScreen('FirstDoctorAdmin');
const NewDoctor = adminScreen('NewDoctor');
const EditDoctor = adminScreen('EditDoctor');
const VisitsPage = adminScreen('VisitsPage');

function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center p-6">
      <title>Page not found · MedBook</title>
      <Logo />
      <h1 className="title mt-8 text-3xl">Page not found</h1>
      <p className="mt-2 text-ink-soft">The link may be old or mistyped.</p>
      <Link to="/" className={`${primaryButton} mt-6`}>
        Go to the home page
      </Link>
    </main>
  );
}

// Patients and doctors start on the doctor list. An admin has their own start page.
function Home() {
  const role = useAuthStore((s) => s.user?.role);
  return role === 'admin' ? <Navigate to="/admin" replace /> : <DoctorsWorkspace />;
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
      <Route path="/invite" element={<InvitePage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route element={<Home />}>
            <Route index element={<FirstDoctor />} />
            <Route path="doctors/:id" element={<OpenDoctor />} />
          </Route>
          <Route path="appointments" element={<AppointmentsPage />} />
          <Route path="availability" element={<AvailabilityPage />} />
          <Route
            path="admin"
            element={
              <Suspense fallback={<Loading />}>
                <RequireAuth role="admin" />
              </Suspense>
            }
          >
            <Route index element={<OverviewPage />} />
            <Route path="doctors" element={<DoctorsAdmin />}>
              <Route index element={<FirstDoctorAdmin />} />
              <Route path="new" element={<NewDoctor />} />
              <Route path=":id" element={<EditDoctor />} />
            </Route>
            <Route path="visits" element={<VisitsPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
