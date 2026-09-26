import { useEffect, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import { api } from './api';
import { AuthProvider, useAuth } from './auth';
import StatusHeader from './components/StatusHeader';
import AlertDetailPage from './pages/AlertDetail';
import ContactsPage from './pages/Contacts';
import HistoryPage from './pages/History';
import LoginPage from './pages/Login';
import SettingsPage from './pages/Settings';

function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Layout() {
  const { session, signOut, updateUser } = useAuth();

  // Refresh the profile once per load; a stale/expired token 401s here and returns to login.
  useEffect(() => {
    api.me().then(updateUser).catch(() => undefined);
  }, [updateUser]);

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <NavLink to="/alerts" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            SilentSignal
          </NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/alerts">Alert history</NavLink>
            <NavLink to="/contacts">Trusted contacts</NavLink>
            <NavLink to="/settings">Safety settings</NavLink>
          </nav>
          <div className="header-user">
            <span>{session?.user.name}</span>
            <button type="button" className="secondary small" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <StatusHeader />
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="/alerts" replace />} />
          <Route path="/alerts" element={<HistoryPage />} />
          <Route path="/alerts/:id" element={<AlertDetailPage />} />
          <Route path="/contacts" element={<ContactsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
