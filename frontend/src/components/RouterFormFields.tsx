import React, { useState } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff } from 'lucide-react'
import type { RouterFormValues } from '../modules/router-fleet'

interface RouterFormFieldsProps {
  idPrefix: string
  formValues: RouterFormValues
  showAdvancedSettings: boolean
  isEditMode?: boolean
  onFieldChange: (field: keyof RouterFormValues, value: string) => void
  onToggleAdvanced: () => void
}

const RouterFormFields: React.FC<RouterFormFieldsProps> = ({
  idPrefix,
  formValues,
  showAdvancedSettings,
  isEditMode = false,
  onFieldChange,
  onToggleAdvanced,
}) => {
  const [showPassword, setShowPassword] = useState(false)

  const field = (key: keyof RouterFormValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onFieldChange(key, e.target.value)

  return (
    <>
      <div>
        <label
          htmlFor={`${idPrefix}-name-input`}
          className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
        >
          Router Name <span className="text-admin-danger">*</span>
        </label>
        <input
          id={`${idPrefix}-name-input`}
          type="text"
          required
          value={formValues.name}
          onChange={field('name')}
          placeholder="e.g. Main Office Router"
          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
        />
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-location-input`}
          className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
        >
          Location <span className="text-admin-danger">*</span>
        </label>
        <input
          id={`${idPrefix}-location-input`}
          type="text"
          required
          value={formValues.location}
          onChange={field('location')}
          placeholder="e.g. Block A, Floor 2"
          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
        />
      </div>

      <div>
        <button
          type="button"
          onClick={onToggleAdvanced}
          aria-expanded={showAdvancedSettings}
          className="flex items-center gap-1.5 text-xs font-mono text-admin-text-secondary hover:text-admin-text transition-colors pt-1"
        >
          {showAdvancedSettings ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
          Advanced network settings
        </button>

        {showAdvancedSettings && (
          <div className="mt-3 p-3.5 rounded-control bg-admin-canvas border border-admin-border space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label
                  htmlFor={`${idPrefix}-host-input`}
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
                >
                  Host / IP
                </label>
                <input
                  id={`${idPrefix}-host-input`}
                  type="text"
                  value={formValues.host}
                  onChange={field('host')}
                  placeholder="Auto-assigned WireGuard IP"
                  className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                />
              </div>
              <div>
                <label
                  htmlFor={`${idPrefix}-port-input`}
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
                >
                  Port
                </label>
                <input
                  id={`${idPrefix}-port-input`}
                  type="number"
                  min={1}
                  max={65535}
                  value={formValues.port}
                  onChange={field('port')}
                  className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text focus:outline-none focus:border-admin-accent"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-username-input`}
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
              >
                Username
              </label>
              <input
                id={`${idPrefix}-username-input`}
                type="text"
                autoComplete="username"
                value={formValues.username}
                onChange={field('username')}
                placeholder="Auto-generated"
                className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
              />
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-password-input`}
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
              >
                Password
                {isEditMode && (
                  <span className="normal-case font-sans text-admin-text-muted ml-1">
                    (leave blank to keep current)
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  id={`${idPrefix}-password-input`}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={formValues.password}
                  onChange={field('password')}
                  placeholder={isEditMode ? '••••••••' : 'Auto-generated'}
                  className="w-full h-9 px-3 pr-9 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-admin-text-muted hover:text-admin-text"
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

export default RouterFormFields
