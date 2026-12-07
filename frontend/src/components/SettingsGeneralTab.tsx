import React, { useEffect, useState } from 'react'
import { Loader2, Upload } from 'lucide-react'
import type { OperatorSettings } from '../modules/operator-settings'
import { MajalMark } from './MajalLogo'
import CopyInlineButton from './CopyInlineButton'

export interface SettingsGeneralTabProps {
  settings: OperatorSettings | null
  loading: boolean
  saving: boolean
  uploadingLogo: boolean
  error: string | null
  logoError: string | null
  onRetryLoad: () => void
  onSave: (payload: {
    name: string
    supportPhone: string | null
    freeTrialEnabled: boolean
    freeTrialDurationMinutes: number
  }) => Promise<void>
  onUploadLogo: (file: File) => Promise<void>
}

const SettingsGeneralTab: React.FC<SettingsGeneralTabProps> = ({
  settings,
  loading,
  saving,
  uploadingLogo,
  error,
  logoError,
  onRetryLoad,
  onSave,
  onUploadLogo,
}) => {
  const [name, setName] = useState('')
  const [supportPhone, setSupportPhone] = useState('')
  const [freeTrialEnabled, setFreeTrialEnabled] = useState(true)
  const [freeTrialDurationMinutes, setFreeTrialDurationMinutes] = useState(10)

  useEffect(() => {
    if (!settings) {
      return
    }
    setName(settings.name)
    setSupportPhone(settings.supportPhone ?? '')
    setFreeTrialEnabled(settings.freeTrialEnabled)
    setFreeTrialDurationMinutes(settings.freeTrialDurationMinutes)
  }, [settings])

  const portalUrl = settings
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${settings.slug}`
    : ''

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      return
    }
    await onSave({
      name: name.trim(),
      supportPhone: supportPhone.trim() || null,
      freeTrialEnabled,
      freeTrialDurationMinutes: Number(freeTrialDurationMinutes) || 10,
    })
  }

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) {
      return
    }
    await onUploadLogo(file)
  }

  return (
    <div className="space-y-6">
      {loading && !settings ? (
        <div className="py-10 flex items-center gap-2 text-xs text-admin-text-muted">
          <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
          <span>Loading operator settings…</span>
        </div>
      ) : !settings && error ? (
        <div className="p-4 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetryLoad}
            className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text"
          >
            Retry
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
          {settings && (
            <div className="p-4 rounded-control bg-admin-surface border border-admin-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                  Captive Portal URL
                </div>
                <code
                  data-testid="operator-portal-url"
                  className="font-mono text-xs text-admin-text break-all"
                >
                  {portalUrl}
                </code>
              </div>
              <CopyInlineButton value={portalUrl} />
            </div>
          )}

          <div className="p-4 rounded-control bg-admin-surface border border-admin-border space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-secondary">
              Operator Logo
            </div>
            <div className="flex items-center gap-4">
              {settings?.logoUrl ? (
                <img
                  src={settings.logoUrl}
                  alt={settings.name}
                  className="w-12 h-12 rounded-control object-contain bg-admin-canvas border border-admin-border shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-control bg-admin-canvas border border-admin-border flex items-center justify-center shrink-0">
                  <MajalMark className="w-7 h-7" />
                </div>
              )}
              <div className="space-y-1.5">
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border-strong text-xs font-medium text-admin-text hover:border-admin-text/40 cursor-pointer transition-colors">
                  {uploadingLogo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingLogo ? 'Uploading…' : 'Upload logo'}</span>
                  <input
                    type="file"
                    aria-label="Upload logo"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    disabled={uploadingLogo}
                    onChange={(e) => void handleLogoChange(e)}
                    className="sr-only"
                  />
                </label>
                <p className="text-[11px] text-admin-text-muted">
                  PNG, JPG, WebP, or SVG up to 500KB.
                </p>
              </div>
            </div>
            {logoError && (
              <p role="alert" className="text-xs text-admin-danger">
                {logoError}
              </p>
            )}
          </div>

          <div className="space-y-4 border-t border-admin-border pt-5">
            <div>
              <label
                htmlFor="businessName"
                className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
              >
                Business Name
              </label>
              <input
                id="businessName"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-sm text-admin-text focus:outline-none focus:border-admin-accent"
              />
            </div>

            <div>
              <label
                htmlFor="supportPhone"
                className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
              >
                Support Phone / WhatsApp
              </label>
              <input
                id="supportPhone"
                type="text"
                value={supportPhone}
                onChange={(e) => setSupportPhone(e.target.value)}
                placeholder="+2348000000000"
                className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-sm text-admin-text focus:outline-none focus:border-admin-accent"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-control bg-admin-surface border border-admin-border cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-admin-text">Enable Free Trial</div>
                  <div className="text-[11px] text-admin-text-muted">
                    Allow guests to try WiFi before paying
                  </div>
                </div>
                <input
                  id="freeTrialEnabled"
                  type="checkbox"
                  checked={freeTrialEnabled}
                  onChange={(e) => setFreeTrialEnabled(e.target.checked)}
                  className="h-4 w-4 accent-admin-accent"
                />
              </label>

              <div>
                <label
                  htmlFor="freeTrialDurationMinutes"
                  className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
                >
                  Free Trial Duration (minutes)
                </label>
                <input
                  id="freeTrialDurationMinutes"
                  type="number"
                  min={1}
                  max={1440}
                  disabled={!freeTrialEnabled}
                  value={freeTrialDurationMinutes}
                  onChange={(e) => setFreeTrialDurationMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-sm text-admin-text disabled:opacity-50 focus:outline-none focus:border-admin-accent"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{saving ? 'Saving…' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

export default SettingsGeneralTab
