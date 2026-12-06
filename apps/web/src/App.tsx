import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Layout } from './components/Layout.js';
import { AuthProvider, useAuth } from './lib/auth.js';
import { DashboardPage } from './pages/Dashboard.js';
import { DownloadsPage } from './pages/Downloads.js';
import { LoginPage } from './pages/Login.js';
import { NotificationsPage } from './pages/Notifications.js';
import { SearchPage } from './pages/Search.js';
import { SettingsPage } from './pages/Settings.js';
import { SitesPage } from './pages/Sites.js';
import { StoragesPage } from './pages/Storages.js';
import { TasksPage } from './pages/Tasks.js';
import { UsersPage } from './pages/Users.js';

function Protected() {
  const { user, ready } = useAuth();
  if (!ready) {
    return (
      <div className="boot" role="status">
        <span className="boot-spinner" />
        <p>正在连接 MagFlow…</p>
      </div>
    );
  }
  return user ? <Layout /> : <Navigate to="/login" replace />;
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user?.role === 'admin' ? <>{children}</> : <Navigate to="/" replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<Protected />}>
            <Route index element={<DashboardPage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="downloads" element={<DownloadsPage />} />
            <Route path="sites" element={<SitesPage />} />
            <Route path="storages" element={<StoragesPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route
              path="users"
              element={
                <AdminOnly>
                  <UsersPage />
                </AdminOnly>
              }
            />
            <Route
              path="settings"
              element={
                <AdminOnly>
                  <SettingsPage />
                </AdminOnly>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
