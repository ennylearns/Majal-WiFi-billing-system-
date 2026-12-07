import { Routes, Route, Navigate } from 'react-router-dom'
import CustomerPortal from './pages/CustomerPortal'
import AdminDashboard from './pages/AdminDashboard'
import AdminLogin from './pages/AdminLogin'
import { AuthProvider, useAuth } from './hooks/useAuth'
import type { AdminAuthModule } from './modules/admin-auth'

function AppRoutes() {
  const { isAdmin, loading } = useAuth()

  return (
    <Routes>
      <Route path="/" element={<CustomerPortal />} />
      <Route path="/portal" element={<CustomerPortal />} />
      <Route path="/p/:slug" element={<CustomerPortal />} />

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
  authModule?: AdminAuthModule
}

function App({ authModule }: AppProps) {
  return (
    <AuthProvider module={authModule}>
      <AppRoutes />
    </AuthProvider>
  )
}

export default App
