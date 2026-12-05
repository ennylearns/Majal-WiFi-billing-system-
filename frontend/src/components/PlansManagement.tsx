import React, { useState, useEffect, useCallback } from 'react'
import {
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Loader2,
  X,
  Router as RouterIcon,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { adminAPI } from '../services/api'
import { formatDuration } from '../utils/formatters'
import toast from 'react-hot-toast'
import type { Plan, Router } from '../types'

export interface PlanModalProps {
  isOpen?: boolean
  plan?: Plan | null
  onClose: () => void
  onSuccess: () => void
}

interface PlanFormValues {
  name: string
  description: string
  price: string
  duration: string
  dataLimit: string
  speedLimit: string
  routerId: string
}

function emptyForm(routers: Router[], routerId?: string): PlanFormValues {
  return {
    name: '',
    description: '',
    price: '',
    duration: '',
    dataLimit: '',
    speedLimit: '',
    routerId: routerId || routers[0]?.id || '',
  }
}

function planToForm(plan: Plan): PlanFormValues {
  return {
    name: plan.name,
    description: plan.description || '',
    price: plan.price.toString(),
    duration: plan.duration.toString(),
    dataLimit: plan.dataLimit,
    speedLimit: plan.speedLimit,
    routerId: plan.routerId || plan.router?.id || '',
  }
}

function PlanStatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] ${
        isActive
          ? 'bg-admin-accent-bg text-admin-text border-admin-accent/30'
          : 'bg-admin-control text-admin-text-muted border-admin-border-strong'
      }`}
    >
      {isActive ? 'ACTIVE' : 'INACTIVE'}
    </span>
  )
}

export const PlanModal: React.FC<PlanModalProps> = ({
  isOpen = true,
  plan = null,
  onClose,
  onSuccess,
}) => {
  const [routers, setRouters] = useState<Router[]>([])
  const [loadingRouters, setLoadingRouters] = useState(true)
  const [formData, setFormData] = useState<PlanFormValues>(() =>
    plan ? planToForm(plan) : emptyForm([])
  )

  useEffect(() => {
    setLoadingRouters(true)
    adminAPI
      .getRouters()
      .then((response) => {
        if (response.success && response.data) {
          setRouters(response.data)
        }
      })
      .catch(() => toast.error('Failed to load routers'))
      .finally(() => setLoadingRouters(false))
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.routerId) {
      toast.error('Please select a router')
      return
    }
    try {
      const planData = {
        name: formData.name,
        description: formData.description,
        price: parseFloat(formData.price),
        duration: parseInt(formData.duration, 10),
        dataLimit: formData.dataLimit,
        speedLimit: formData.speedLimit,
        routerId: formData.routerId,
      }
      if (plan) {
        await adminAPI.updatePlan(plan.id, planData)
        toast.success('Plan updated successfully')
      } else {
        await adminAPI.createPlan(planData)
        toast.success('Plan created successfully')
      }
      onClose()
      onSuccess()
    } catch {
      toast.error('Failed to save plan')
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
      <div className="bg-admin-surface rounded-[10px] w-full max-w-lg border border-admin-border overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between border-b border-admin-border">
          <h2 className="font-display font-semibold text-base text-admin-text">
            {plan ? 'Edit Internet Plan' : 'Create Internet Plan'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
              Plan Name
            </label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full h-9 px-3 rounded-control border border-admin-border bg-admin-control text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
              placeholder="e.g., Premium 24 Hours"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
              Description
            </label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-3 py-2 rounded-control border border-admin-border bg-admin-control text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
              rows={2}
              placeholder="Brief description of the plan"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                Price (NGN)
              </label>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={formData.price}
                onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                className="w-full h-9 px-3 rounded-control border border-admin-border bg-admin-control text-[13px] font-mono text-admin-text focus:outline-none focus:border-admin-accent"
                placeholder="100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                Duration (hours)
              </label>
              <input
                type="number"
                required
                min="1"
                value={formData.duration}
                onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                className="w-full h-9 px-3 rounded-control border border-admin-border bg-admin-control text-[13px] font-mono text-admin-text focus:outline-none focus:border-admin-accent"
                placeholder="24"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                Data Limit
              </label>
              <input
                type="text"
                required
                value={formData.dataLimit}
                onChange={(e) => setFormData({ ...formData, dataLimit: e.target.value })}
                className="w-full h-9 px-3 rounded-control border border-admin-border bg-admin-control text-[13px] font-mono text-admin-text focus:outline-none focus:border-admin-accent"
                placeholder="10GB"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                Speed Limit
              </label>
              <input
                type="text"
                required
                value={formData.speedLimit}
                onChange={(e) => setFormData({ ...formData, speedLimit: e.target.value })}
                className="w-full h-9 px-3 rounded-control border border-admin-border bg-admin-control text-[13px] font-mono text-admin-text focus:outline-none focus:border-admin-accent"
                placeholder="20Mbps"
              />
            </div>
          </div>

          <div>
            <label htmlFor="router" className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
              Router
            </label>
            <select
              id="router"
              required
              value={formData.routerId}
              onChange={(e) => setFormData({ ...formData, routerId: e.target.value })}
              className="w-full h-9 px-3 rounded-control border border-admin-border bg-admin-control text-[13px] text-admin-text focus:outline-none focus:border-admin-accent"
            >
              <option value="">Select a router</option>
              {routers.map((router) => (
                <option key={router.id} value={router.id}>
                  {router.name} — {router.location}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-admin-border">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-control border border-admin-border text-admin-text-secondary hover:text-admin-text text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loadingRouters}
              className="h-9 px-4 bg-admin-accent text-admin-accent-on font-medium text-xs rounded-control disabled:opacity-50"
            >
              {plan ? 'Update Plan' : 'Save Plan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const PlansManagement: React.FC = () => {
  const [plans, setPlans] = useState<Plan[]>([])
  const [routers, setRouters] = useState<Router[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingRouters, setLoadingRouters] = useState(true)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null)
  const [formValues, setFormValues] = useState<PlanFormValues>(() => emptyForm([]))
  const [saving, setSaving] = useState(false)
  const [collapsedRouters, setCollapsedRouters] = useState<Record<string, boolean>>({})

  const fetchPlans = useCallback(async () => {
    try {
      setLoading(true)
      const response = await adminAPI.getPlans()
      if (response.success && response.data) {
        setPlans(response.data)
      }
    } catch {
      toast.error('Failed to load plans')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchRouters = useCallback(async () => {
    setLoadingRouters(true)
    try {
      const response = await adminAPI.getRouters()
      if (response.success && response.data) {
        setRouters(response.data)
      }
    } catch {
      toast.error('Failed to load routers')
    } finally {
      setLoadingRouters(false)
    }
  }, [])

  useEffect(() => {
    fetchPlans()
    fetchRouters()
  }, [fetchPlans, fetchRouters])

  const openCreate = (routerId?: string) => {
    setEditingPlan(null)
    setFormValues(emptyForm(routers, routerId))
    setDrawerOpen(true)
  }

  const openEdit = (plan: Plan) => {
    setEditingPlan(plan)
    setFormValues(planToForm(plan))
    setDrawerOpen(true)
  }

  const toggleRouterGroup = (key: string) => {
    setCollapsedRouters((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formValues.routerId) {
      toast.error('Please select a router')
      return
    }
    setSaving(true)
    try {
      const planData = {
        name: formValues.name,
        description: formValues.description,
        price: parseFloat(formValues.price),
        duration: parseInt(formValues.duration, 10),
        dataLimit: formValues.dataLimit,
        speedLimit: formValues.speedLimit,
        routerId: formValues.routerId,
      }
      if (editingPlan) {
        await adminAPI.updatePlan(editingPlan.id, planData)
        toast.success('Plan updated successfully')
      } else {
        await adminAPI.createPlan(planData)
        toast.success('Plan created successfully')
      }
      setDrawerOpen(false)
      await fetchPlans()
    } catch {
      toast.error('Failed to save plan')
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePlan = async (planId: string) => {
    if (!confirm('Are you sure you want to delete this plan?')) return
    try {
      await adminAPI.deletePlan(planId)
      toast.success('Plan deleted successfully')
      fetchPlans()
    } catch {
      toast.error('Failed to delete plan')
    }
  }

  const groups = new Map<string, { label: string; routerId?: string; items: Plan[] }>()
  plans.forEach((plan) => {
    const key = plan.router?.id || plan.routerId || 'unassigned'
    const label = plan.router
      ? `${plan.router.name} · ${plan.router.location}`
      : 'Unassigned Router'
    const existing = groups.get(key)
    if (existing) existing.items.push(plan)
    else groups.set(key, { label, routerId: plan.router?.id || plan.routerId, items: [plan] })
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Plans
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Captive portal bandwidth profiles, data caps, and NGN tariffs grouped by router.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchPlans}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => openCreate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            New Plan
          </button>
        </div>
      </div>

      {loading ? (
        <div className="border-y border-admin-border p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted">
          <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
          <span className="text-xs font-mono uppercase tracking-[0.05em]">Loading plans…</span>
        </div>
      ) : plans.length === 0 ? (
        <div className="border-y border-admin-border p-12 text-center text-[13px] text-admin-text-muted">
          No plans configured yet.
        </div>
      ) : (
        <div className="space-y-6">
          {Array.from(groups.entries()).map(([key, group]) => {
            const isCollapsed = !!collapsedRouters[key]
            return (
              <section key={key} className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleRouterGroup(key)}
                    aria-expanded={!isCollapsed}
                    className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary hover:text-admin-text transition-colors"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-admin-text-muted" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-admin-text-muted" />
                    )}
                    <RouterIcon className="w-3.5 h-3.5 text-admin-accent" />
                    <span>{group.label}</span>
                    <span className="text-admin-text-muted">({group.items.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreate(group.routerId)}
                    className="text-xs font-mono text-admin-text-muted hover:text-admin-text transition-colors"
                  >
                    + Add to router
                  </button>
                </div>

                {!isCollapsed && (
                  <div className="border-y border-admin-border overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                          <th className="px-4 font-medium">Plan</th>
                          <th className="px-4 font-medium">Price</th>
                          <th className="px-4 font-medium">Duration</th>
                          <th className="px-4 font-medium">Speed</th>
                          <th className="px-4 font-medium">Data</th>
                          <th className="px-4 font-medium">Status</th>
                          <th className="px-4 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-admin-border">
                        {group.items.map((plan) => (
                          <tr key={plan.id} className="h-12 hover:bg-admin-control/50 transition-colors">
                            <td className="px-4 py-2.5">
                              <div className="text-[13px] font-medium text-admin-text">
                                {plan.name}
                              </div>
                              {plan.description && (
                                <div className="text-[11px] text-admin-text-muted truncate max-w-[260px]">
                                  {plan.description}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-admin-text tabular-nums whitespace-nowrap">
                              ₦{plan.price.toLocaleString()}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                              {formatDuration(plan.duration)}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                              {plan.speedLimit}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                              {plan.dataLimit}
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <PlanStatusBadge isActive={plan.isActive} />
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEdit(plan)}
                                  aria-label={`Edit ${plan.name}`}
                                  className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePlan(plan.id)}
                                  aria-label={`Delete ${plan.name}`}
                                  className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-danger hover:bg-admin-danger-bg transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 w-full max-w-[440px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  {editingPlan ? 'Edit Tariff' : 'Create Tariff'}
                </div>
                <h2 className="font-display text-base font-semibold text-admin-text mt-0.5">
                  {editingPlan ? editingPlan.name : 'New Internet Plan'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close drawer"
                className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                    Plan Name
                  </label>
                  <input
                    type="text"
                    required
                    value={formValues.name}
                    onChange={(e) => setFormValues({ ...formValues, name: e.target.value })}
                    placeholder="e.g., 24-Hour Unlimited"
                    className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={formValues.description}
                    onChange={(e) => setFormValues({ ...formValues, description: e.target.value })}
                    placeholder="Brief description of the plan"
                    className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                      Price (NGN)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-admin-text-muted">
                        ₦
                      </span>
                      <input
                        type="number"
                        required
                        min="0"
                        step="0.01"
                        value={formValues.price}
                        onChange={(e) => setFormValues({ ...formValues, price: e.target.value })}
                        placeholder="500"
                        className="w-full h-9 pl-7 pr-3 rounded-control bg-admin-control border border-admin-border text-[13px] font-mono tabular-nums text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                      Duration (Hours)
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={formValues.duration}
                      onChange={(e) => setFormValues({ ...formValues, duration: e.target.value })}
                      placeholder="24"
                      className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] font-mono tabular-nums text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                      Data Limit
                    </label>
                    <input
                      type="text"
                      required
                      value={formValues.dataLimit}
                      onChange={(e) => setFormValues({ ...formValues, dataLimit: e.target.value })}
                      placeholder="10GB"
                      className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5">
                      Speed Limit
                    </label>
                    <input
                      type="text"
                      required
                      value={formValues.speedLimit}
                      onChange={(e) => setFormValues({ ...formValues, speedLimit: e.target.value })}
                      placeholder="20Mbps"
                      className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="drawer-router"
                    className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
                  >
                    Router
                  </label>
                  <select
                    id="drawer-router"
                    required
                    value={formValues.routerId}
                    onChange={(e) => setFormValues({ ...formValues, routerId: e.target.value })}
                    className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-accent"
                  >
                    <option value="">Select a router</option>
                    {routers.map((router) => (
                      <option key={router.id} value={router.id}>
                        {router.name} — {router.location}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-3 border-t border-admin-border flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loadingRouters || saving}
                    className="px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                  >
                    {saving ? 'Saving…' : editingPlan ? 'Update Plan' : 'Create Plan'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default PlansManagement
