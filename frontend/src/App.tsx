import { Routes, Route, Navigate } from 'react-router-dom'
import CustomerPortal from './pages/CustomerPortal'
import AdminDashboard from './pages/AdminDashboard'
import AdminLogin from './pages/AdminLogin'
import { AuthProvider, useAuth } from './hooks/useAuth'

function AppRoutes() {
  const { user, loading } = useAuth()

  return (
    <Routes>
      <Route path="/" element={<CustomerPortal />} />
      <Route path="/portal" element={<CustomerPortal />} />
      
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route 
        path="/admin/*" 
        element={
          loading || (user && ['ADMIN', 'SUPER_ADMIN'].includes(user.role)) ? (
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

function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}

export default App
