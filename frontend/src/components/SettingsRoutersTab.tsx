import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

const SettingsRoutersTab: React.FC = () => {
  return (
    <div className="border-y border-admin-border py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold text-admin-text">Router Management</h3>
        <p className="text-xs text-admin-text-muted max-w-md">
          Router configuration, credentials, status diagnostics, and provisioning scripts are managed centrally under Routers.
        </p>
      </div>
      <Link
        to="/admin/routers"
        className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
      >
        Go to Routers Management
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  )
}

export default SettingsRoutersTab
