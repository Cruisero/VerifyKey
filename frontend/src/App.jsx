import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from './stores/ThemeContext';
import { LanguageProvider } from './stores/LanguageContext';
import { AuthProvider, useAuth } from './stores/AuthContext';
import Layout from './components/Layout';

const Home = lazy(() => import('./pages/Home'));
const Verify = lazy(() => import('./pages/Verify'));
const Profile = lazy(() => import('./pages/Profile'));
const Admin = lazy(() => import('./pages/Admin'));
const ApiDocs = lazy(() => import('./pages/ApiDocs'));
const Maintenance = lazy(() => import('./pages/Maintenance'));
const Bypass = lazy(() => import('./pages/Bypass'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));

import './assets/styles/index.css';

const API_BASE = import.meta.env.VITE_API_URL || '';

/* ── Route tree (needs useAuth, so must be inside AuthProvider) ── */
function AppRoutes({ maintenance }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || (user?.admin_permissions || []).length > 0;

  // Admins bypass maintenance — they see all normal routes
  const showMaintenance = maintenance.enabled && !isAdmin;

  const routeFallback = (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '40vh', color: 'var(--text-tertiary, #64748b)', fontSize: '14px' }}>
      加载中...
    </div>
  );

  if (showMaintenance) {
    return (
      <Suspense fallback={routeFallback}>
      <Routes>
        {/* During maintenance: only admin + login + reset-password routes work */}
        <Route path="/login" element={<Home />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route
          path="/admin"
          element={
            <Layout>
              <Admin />
            </Layout>
          }
        />
        {/* Everything else shows maintenance page */}
        <Route path="*" element={
          <Maintenance
            message={maintenance.message}
            estimatedEnd={maintenance.estimatedEnd}
          />
        } />
      </Routes>
      </Suspense>
    );
  }

  return (
    <Suspense fallback={routeFallback}>
    <Routes>
      {/* Normal routes */}
      <Route
        path="/"
        element={
          <Layout>
            <Verify />
          </Layout>
        }
      />
      <Route path="/login" element={<Home />} />
      <Route path="/verify" element={<Navigate to="/" replace />} />
      <Route path="/dashboard" element={<Navigate to="/" replace />} />
      <Route path="/recharge" element={<Navigate to="/" replace />} />
      <Route
        path="/profile"
        element={
          <Layout>
            <Profile />
          </Layout>
        }
      />
      <Route
        path="/admin"
        element={
          <Layout>
            <Admin />
          </Layout>
        }
      />
      <Route
        path="/api-docs"
        element={
          <Layout>
            <ApiDocs />
          </Layout>
        }
      />
      <Route path="/pass" element={<Bypass />} />
      <Route path="/reset-password" element={<ResetPassword />} />
    </Routes>
    </Suspense>
  );
}

function App() {
  const [maintenance, setMaintenance] = useState({ enabled: false, message: '', estimatedEnd: null });
  const [maintenanceLoaded, setMaintenanceLoaded] = useState(false);

  // Check maintenance status on mount
  useEffect(() => {
    // Capture invite ref globally so it survives route transitions
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      sessionStorage.setItem('invite_ref', ref);
    }

    const checkMaintenance = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/maintenance`);
        if (res.ok) {
          const data = await res.json();
          setMaintenance(data);
        }
      } catch (e) {
        console.warn('Failed to check maintenance status:', e);
      } finally {
        setMaintenanceLoaded(true);
      }
    };
    checkMaintenance();
    // Re-check every 60 seconds
    const interval = setInterval(checkMaintenance, 60000);
    return () => clearInterval(interval);
  }, []);

  // Render immediately — default maintenance state is { enabled: false }
  // Once the API responds, React re-renders automatically if maintenance is on

  return (
    <LanguageProvider>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes maintenance={maintenance} />
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
}

export default App;
