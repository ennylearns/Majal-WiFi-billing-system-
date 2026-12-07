import React, { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../hooks/useAuth'
import { MajalLogo } from '../components/MajalLogo'

const OperatorSignup: React.FC = () => {
  const [businessName, setBusinessName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { signup, isAdmin } = useAuth()
  const navigate = useNavigate()

  if (isAdmin) {
    return <Navigate to="/admin" replace />
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const result = await signup({ businessName, email, phone, password })
      if (result.success) {
        toast.success('Workspace created! Your 7-day free trial is active.')
        navigate('/admin', { replace: true })
      } else {
        const errorMsg = result.error || 'Signup failed'
        setError(errorMsg)
        toast.error(errorMsg)
      }
    } catch {
      setError('Signup failed')
      toast.error('Signup failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased grid grid-cols-1 lg:grid-cols-[440px_1fr]">
      <div className="bg-admin-surface border-r border-admin-border flex flex-col justify-between px-8 py-6 min-h-screen">
        <MajalLogo />

        <div className="w-full max-w-[320px] mx-auto py-10 space-y-6">
          <div className="space-y-1">
            <h1 className="font-display text-xl font-semibold tracking-[-0.02em] text-admin-text">
              Create your operator account
            </h1>
            <p className="text-xs text-admin-text-muted">
              Start your 7-day free trial. No credit card required.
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
                htmlFor="businessName"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                Business Name
              </label>
              <input
                id="businessName"
                name="businessName"
                type="text"
                required
                value={businessName}
                onChange={(e) => {
                  setBusinessName(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="Campus WiFi Hub"
                className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent transition-colors"
              />
            </div>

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
                placeholder="owner@yourisp.ng"
                className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="phone"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                Phone
              </label>
              <input
                id="phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="+2348012345678"
                className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="At least 6 characters"
                  className="w-full h-9 pl-3 pr-9 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent transition-colors"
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
              <span>{loading ? 'Creating workspace…' : 'Start 7-Day Free Trial'}</span>
            </button>
          </form>

          <p className="text-xs text-admin-text-muted text-center">
            Already have an account?{' '}
            <Link to="/admin/login" className="text-admin-text hover:underline">
              Sign in
            </Link>
          </p>
        </div>

        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-admin-text-muted hover:text-admin-text transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </div>

      <div className="hidden lg:flex flex-col justify-center px-16 xl:px-24 bg-admin-canvas">
        <div className="max-w-md space-y-8">
          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
              7-Day Free Trial
            </div>
            <h2 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-[1.2]">
              Go live with your first MikroTik hotspot in minutes.
            </h2>
            <p className="text-sm text-admin-text-secondary leading-relaxed">
              Your workspace includes up to 5 routers, direct Paystack or Bachs.io settlement, and
              a branded captive portal URL.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default OperatorSignup
