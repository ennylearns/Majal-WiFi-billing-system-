import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { MajalLogo } from '../components/MajalLogo'

const ResetPassword: React.FC = () => {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token')?.trim() ?? ''

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const { resetPassword } = useAuth()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token) {
      setError('Reset token is missing or invalid.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)
    setError(null)
    try {
      const result = await resetPassword(token, password)
      if (result.success) {
        setSuccessMessage(result.message || 'Password reset successful')
      } else {
        setError(result.error || 'Failed to reset password')
      }
    } catch {
      setError('Failed to reset password')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased flex flex-col justify-between px-6 py-8">
      <MajalLogo />

      <div className="w-full max-w-[340px] mx-auto bg-admin-surface border border-admin-border rounded-[10px] p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="font-display text-lg font-semibold tracking-[-0.02em] text-admin-text">
            Set a new password
          </h1>
          <p className="text-xs text-admin-text-muted">
            Choose a strong password for your Majal WiFi operator account.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMessage ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 p-3 rounded-control bg-admin-accent-bg border border-admin-accent/30 text-xs text-admin-text">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-admin-accent" />
              <span>{successMessage}</span>
            </div>
            <Link
              to="/admin/login"
              className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity flex items-center justify-center"
            >
              Sign in with new password
            </Link>
          </div>
        ) : !token ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Missing reset token. Please request a new password reset link.</span>
            </div>
            <Link
              to="/forgot-password"
              className="w-full h-9 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors flex items-center justify-center"
            >
              Request new link
            </Link>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label
                htmlFor="newPassword"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                New Password
              </label>
              <div className="relative">
                <input
                  id="newPassword"
                  name="newPassword"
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

            <div>
              <label
                htmlFor="confirmPassword"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="Re-enter password"
                className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{loading ? 'Resetting…' : 'Reset password'}</span>
            </button>
          </form>
        )}
      </div>

      <div>
        <Link
          to="/admin/login"
          className="inline-flex items-center gap-1.5 text-xs text-admin-text-muted hover:text-admin-text transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Sign in</span>
        </Link>
      </div>
    </div>
  )
}

export default ResetPassword
