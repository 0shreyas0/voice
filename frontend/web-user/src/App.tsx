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

/* Micro SVG icons — inline, no dependency */
function IconHistory() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5v3.5l2 2" />
    </svg>
  );
}
function IconContacts() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="5.5" r="2.5" />
      <path d="M1.5 13c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
      <path d="M11 4.5a2 2 0 0 1 0 4M13.5 13c0-1.8-1-3.2-2.5-3.7" />
    </svg>
  );
}
function IconSettings() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="1.75" />
      <path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
    </svg>
  );
}
function IconBrand() {
  return (
    <svg viewBox="0 0 14 14" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
      <path d="M2 9 Q4 4 7 7 Q10 10 12 5" />
    </svg>
  );
}

function initials(name: string | undefined) {
  if (!name) return '?';
  return name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2);
}

function Layout() {
  const { session, signOut, updateUser } = useAuth();

  useEffect(() => {
    api.me().then(updateUser).catch(() => undefined);
  }, [updateUser]);

  const userName = session?.user.name;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>

      {/* Desktop sidebar */}
      <aside className="sidebar">
        <NavLink to="/alerts" className="brand">
          <span className="brand-icon" aria-hidden="true"><IconBrand /></span>
          SilentSignal
        </NavLink>

        <span className="sidebar-section">Navigation</span>
        <NavLink to="/alerts" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
          <IconHistory />
          Alert history
        </NavLink>
        <NavLink to="/contacts" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
          <IconContacts />
          Trusted contacts
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
          <IconSettings />
          Safety settings
        </NavLink>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <span className="sidebar-avatar" aria-hidden="true">{initials(userName)}</span>
            <span className="sidebar-user-name">{userName}</span>
          </div>
          <button
            type="button"
            className="ghost"
            style={{ width: '100%', justifyContent: 'flex-start', marginTop: '0.25rem', fontSize: '0.8rem', padding: '0.35rem 0.5rem' }}
            onClick={() => signOut()}
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="mobile-header">
        <NavLink to="/alerts" className="brand" style={{ marginBottom: 0 }}>
          <span className="brand-icon" aria-hidden="true"><IconBrand /></span>
          SilentSignal
        </NavLink>
        <button type="button" className="ghost sm" onClick={() => signOut()}>
          Sign out
        </button>
      </header>

      {/* Main content */}
      <main id="main" className="content" tabIndex={-1}>
        <StatusHeader />
        <div className="content-inner">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="mobile-nav" aria-label="Main">
        <NavLink to="/alerts" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <IconHistory />
          History
        </NavLink>
        <NavLink to="/contacts" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <IconContacts />
          Contacts
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <IconSettings />
          Settings
        </NavLink>
      </nav>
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
              <div className="app-shell">
                <Layout />
              </div>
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
