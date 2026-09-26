import { useEffect, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import { api, hasRole } from './api';
import { AuthProvider, useAuth } from './auth';
import { RoleBadge } from './components/Badges';
import AlertDetailPage from './pages/AlertDetail';
import AnalyticsPage from './pages/Analytics';
import AuditPage from './pages/Audit';
import DashboardPage from './pages/Dashboard';
import HealthPage from './pages/Health';
import LoginPage from './pages/Login';
import RoutingRulesPage from './pages/RoutingRules';

function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Layout() {
  const { session, signOut, updateAdmin } = useAuth();
  const role = session?.admin.role;

  // Re-read the account once per load so the role shown (and the UI gates) match the server.
  useEffect(() => {
    api.me().then(updateAdmin).catch(() => undefined);
  }, [updateAdmin]);

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <NavLink to="/" end className="brand">
            <span className="brand-mark" aria-hidden="true" />
            SilentSignal <span className="brand-sub">Operations</span>
          </NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Active alerts
            </NavLink>
            <NavLink to="/routing-rules">Routing rules</NavLink>
            <NavLink to="/analytics">Analytics</NavLink>
            {hasRole(role, 'admin') && <NavLink to="/audit">Audit log</NavLink>}
            <NavLink to="/health">System health</NavLink>
          </nav>
          <div className="header-user">
            <span>{session?.admin.email}</span>
            {role && <RoleBadge role={role} />}
            <button type="button" className="secondary small" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </header>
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
          <Route index element={<DashboardPage />} />
          <Route path="/alerts/:id" element={<AlertDetailPage />} />
          <Route path="/routing-rules" element={<RoutingRulesPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="/health" element={<HealthPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
