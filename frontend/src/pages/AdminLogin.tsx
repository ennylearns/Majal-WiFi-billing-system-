import React, { useState } from 'react'
import { Navigate, Link, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../hooks/useAuth'
import { MajalLogo } from '../components/MajalLogo'

const AdminLogin: React.FC = () => {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { login, isAdmin } = useAuth()
  const navigate = useNavigate()

  if (isAdmin) {
    return <Navigate to="/admin" replace />
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const result = await login(email, password)
      if (result.success) {
        toast.success('Login successful!')
        navigate('/admin', { replace: true })
      } else {
        const errorMsg = result.error || 'Login failed'
        setError(errorMsg)
        toast.error(errorMsg)
      }
    } catch {
      setError('Login failed')
      toast.error('Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased grid grid-cols-1 lg:grid-cols-[440px_1fr]">
      <div className="bg-admin-surface border-r border-admin-border flex flex-col justify-between px-8 py-6 min-h-screen">
        <MajalLogo />

        <div className="w-full max-w-[320px] mx-auto py-12 space-y-6">
          <div className="space-y-1">
            <h1 className="font-display text-xl font-semibold tracking-[-0.02em] text-admin-text">
              Admin sign in
            </h1>
            <p className="text-xs text-admin-text-muted">
              Enter your operator credentials to continue.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label
                htmlFor="email"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="admin@majalisp.com"
                className={`w-full h-9 px-3 rounded-control bg-admin-control border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none transition-colors ${
                  error
                    ? 'border-admin-danger focus:border-admin-danger'
                    : 'border-admin-border focus:border-admin-accent'
                }`}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="password"
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                >
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-[11px] text-admin-text-muted hover:text-admin-text transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="Enter password"
                  className={`w-full h-9 pl-3 pr-9 rounded-control bg-admin-control border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none transition-colors ${
                    error
                      ? 'border-admin-danger focus:border-admin-danger'
                      : 'border-admin-border focus:border-admin-accent'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Toggle visibility"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-admin-text-muted hover:text-admin-text transition-colors"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{loading ? 'Signing in…' : 'Sign in'}</span>
            </button>
          </form>

          <p className="text-xs text-admin-text-muted text-center">
            New operator?{' '}
            <Link to="/signup" className="text-admin-text hover:underline">
              Start 7-day free trial
            </Link>
          </p>
        </div>

        <div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-admin-text-muted hover:text-admin-text transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Customer Portal</span>
          </a>
        </div>
      </div>

      <div className="hidden lg:flex flex-col justify-center px-16 xl:px-24 bg-admin-canvas">
        <div className="max-w-md space-y-8">
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
              Admin Console
            </div>
            <h2 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-[1.2]">
              Manage your WiFi network and billing in one place.
            </h2>
          </div>

          <div className="border-t border-admin-border divide-y divide-admin-border">
            <div className="py-3.5 flex items-baseline justify-between gap-4">
              <span className="text-xs font-medium text-admin-text">Routers</span>
              <span className="text-xs text-admin-text-muted">Set up and manage multiple routers</span>
            </div>
            <div className="py-3.5 flex items-baseline justify-between gap-4">
              <span className="text-xs font-medium text-admin-text">Access &amp; Plans</span>
              <span className="text-xs text-admin-text-muted">Control packages and active users</span>
            </div>
            <div className="py-3.5 flex items-baseline justify-between gap-4">
              <span className="text-xs font-medium text-admin-text">Payments</span>
              <span className="text-xs text-admin-text-muted">Track daily revenue and transactions</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default AdminLogin
