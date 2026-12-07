import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { MajalLogo } from '../components/MajalLogo'

const ForgotPassword: React.FC = () => {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentMessage, setSentMessage] = useState<string | null>(null)
  const { forgotPassword } = useAuth()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const result = await forgotPassword(email)
      if (result.success) {
        setSentMessage(
          result.message || 'If an account exists for that email, a password reset link has been sent.'
        )
      } else {
        setError(result.error || 'Failed to send reset link')
      }
    } catch {
      setError('Failed to send reset link')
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
            Reset your password
          </h1>
          <p className="text-xs text-admin-text-muted">
            Enter your operator email and we will send you a password reset link.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {sentMessage ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 p-3 rounded-control bg-admin-accent-bg border border-admin-accent/30 text-xs text-admin-text">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-admin-accent" />
              <span>{sentMessage}</span>
            </div>
            <Link
              to="/admin/login"
              className="w-full h-9 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors flex items-center justify-center"
            >
              Return to sign in
            </Link>
          </div>
        ) : (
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
                placeholder="owner@yourisp.ng"
                className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{loading ? 'Sending…' : 'Send reset link'}</span>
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

export default ForgotPassword
