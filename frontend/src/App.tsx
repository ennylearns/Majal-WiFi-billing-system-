import { Routes, Route, Navigate, useSearchParams } from 'react-router-dom'
import CustomerPortal from './pages/CustomerPortal'
import AdminDashboard from './pages/AdminDashboard'
import AdminLogin from './pages/AdminLogin'
import LandingPage from './pages/LandingPage'
import OperatorSignup from './pages/OperatorSignup'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import { AuthProvider, useAuth } from './hooks/useAuth'
import type { AdminAuthModule } from './modules/admin-auth'
import { RuntimeProvider } from './runtime'
import type { FrontendRuntime } from './runtime'

function RootEntry() {
  const [searchParams] = useSearchParams()
  const isCaptivePortalRedirect =
    searchParams.has('router') ||
    searchParams.has('routerId') ||
    searchParams.has('checkout_id') ||
    searchParams.has('voucher') ||
    searchParams.has('code')

  return isCaptivePortalRedirect ? <CustomerPortal /> : <LandingPage />
}

function AppRoutes() {
  const { isAdmin, loading } = useAuth()

  return (
    <Routes>
      <Route path="/" element={<RootEntry />} />
      <Route path="/portal" element={<CustomerPortal />} />
      <Route path="/p/:slug" element={<CustomerPortal />} />
      <Route path="/signup" element={<OperatorSignup />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      <Route path="/admin/login" element={<AdminLogin />} />
      <Route
        path="/admin/*"
        element={
          loading || isAdmin ? (
            <AdminDashboard />
          ) : (
            <Navigate to="/admin/login" replace />
          )
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export interface AppProps {
  runtime: FrontendRuntime
  authModule?: AdminAuthModule
}

function App({ runtime, authModule }: AppProps) {
  return (
    <RuntimeProvider runtime={runtime}>
      <AuthProvider module={authModule ?? runtime.adminAuth}>
        <AppRoutes />
      </AuthProvider>
    </RuntimeProvider>
  )
}

export default App
