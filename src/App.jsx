import { Toaster } from "@/components/ui/toaster";
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import Layout from '@/components/Layout';
import ProtectedRoute from '@/components/ProtectedRoute';
import ThemeProvider from '@/components/ThemeProvider';
import ErrorBoundary from '@/components/ErrorBoundary';
import { PageSkeleton } from '@/components/Skeletons';

// Lazy load all pages for code splitting
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const ControlRoom = lazy(() => import('@/pages/ControlRoom'));
const Sites = lazy(() => import('@/pages/Sites'));
const SiteDetail = lazy(() => import('@/pages/SiteDetail'));
const Platforms = lazy(() => import('@/pages/Platforms'));
const Reports = lazy(() => import('@/pages/Reports'));
const AuditLogPage = lazy(() => import('@/pages/AuditLogPage'));
const SettingsPage = lazy(() => import('@/pages/Settings'));
const Clients = lazy(() => import('@/pages/Clients'));
const Contacts = lazy(() => import('@/pages/Contacts'));
const Login = lazy(() => import('@/pages/Login'));
const Register = lazy(() => import('@/pages/Register'));
const FleetSync = lazy(() => import('@/pages/FleetSync'));
const FleetHealth = lazy(() => import('@/pages/FleetHealth'));
const LytehouseHealth = lazy(() => import('@/pages/LytehouseHealth'));
const ActivityLog = lazy(() => import('@/pages/ActivityLog'));
const CameraViewsReport = lazy(() => import('@/pages/CameraViewsReport'));
const AlertReports = lazy(() => import('@/pages/AlertReports'));
const SopStudio = lazy(() => import('@/pages/SopStudio'));

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  // Show loading skeleton while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      navigateToLogin();
      return (
        <div className="fixed inset-0 flex items-center justify-center">
          <p className="text-sm text-muted-foreground">Redirecting to login…</p>
        </div>
      );
    }
  }

  // Render the main app
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Routes>
        {/* Public routes */}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        {/* Protected routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/control-room" element={<ControlRoom />} />
            <Route path="/sites" element={<Sites />} />
            <Route path="/sites/:id" element={<SiteDetail />} />
            <Route path="/clients" element={<Clients />} />
            <Route path="/contacts" element={<Contacts />} />
            <Route path="/platforms" element={<Platforms />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/audit" element={<AuditLogPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/fleet-sync" element={<FleetSync />} />
            <Route path="/fleet-health" element={<FleetHealth />} />
            <Route path="/lytehouse-health" element={<LytehouseHealth />} />
            <Route path="/camera-views" element={<CameraViewsReport />} />
            <Route path="/alert-reports" element={<AlertReports />} />
            <Route path="/sop-studio" element={<SopStudio />} />
            <Route path="/activity" element={<ActivityLog />} />
          </Route>
        </Route>
        <Route path="*" element={<PageNotFound />} />
      </Routes>
    </Suspense>
  );
};

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <ThemeProvider>
            <Router>
              <ScrollToTop />
              <AuthenticatedApp />
            </Router>
          </ThemeProvider>
          <Toaster />
        </QueryClientProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
