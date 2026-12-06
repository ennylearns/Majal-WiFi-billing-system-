import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Loader2,
  X,
} from 'lucide-react'
import { getErrorMessage } from '../modules/http'
import { adminEndpoints } from '../runtime'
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

const ELEVATED_CARD =
  'bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'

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

function StatusDot({ isActive }: { isActive: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-admin-text-secondary">
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isActive ? 'bg-emerald-400' : 'bg-admin-text-muted'
        }`}
      />
      <span className={isActive ? 'text-admin-text' : 'text-admin-text-muted'}>
        {isActive ? 'Active' : 'Inactive'}
      </span>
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
    adminEndpoints
      .getRouters()
      .then((data) => {
        setRouters(data)
      })
      .catch((error: unknown) => toast.error(getErrorMessage(error, 'Failed to load routers')))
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
        await adminEndpoints.updatePlan(plan.id, planData)
        toast.success('Plan updated successfully')
      } else {
        await adminEndpoints.createPlan(planData)
        toast.success('Plan created successfully')
      }
      onClose()
      onSuccess()
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to save plan'))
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
  const [selectedRouterId, setSelectedRouterId] = useState<string>('ALL')

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null)
  const [formValues, setFormValues] = useState<PlanFormValues>(() => emptyForm([]))
  const [saving, setSaving] = useState(false)

  const fetchPlans = useCallback(async () => {
    try {
      setLoading(true)
      const data = await adminEndpoints.getPlans()
      setPlans(data)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load plans'))
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchRouters = useCallback(async () => {
    setLoadingRouters(true)
    try {
      const data = await adminEndpoints.getRouters()
      setRouters(data)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load routers'))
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
    const defaultRouterId =
      routerId || (selectedRouterId !== 'ALL' ? selectedRouterId : undefined)
    setFormValues(emptyForm(routers, defaultRouterId))
    setDrawerOpen(true)
  }

  const openEdit = (plan: Plan) => {
    setEditingPlan(plan)
    setFormValues(planToForm(plan))
    setDrawerOpen(true)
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
        await adminEndpoints.updatePlan(editingPlan.id, planData)
        toast.success('Plan updated successfully')
      } else {
        await adminEndpoints.createPlan(planData)
        toast.success('Plan created successfully')
      }
      setDrawerOpen(false)
      await fetchPlans()
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to save plan'))
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePlan = async (planId: string) => {
    if (!confirm('Are you sure you want to delete this plan?')) return
    try {
      await adminEndpoints.deletePlan(planId)
      toast.success('Plan deleted successfully')
      fetchPlans()
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to delete plan'))
    }
  }

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; location: string; routerId?: string; items: Plan[] }
    >()
    plans.forEach((plan) => {
      const key = plan.router?.id || plan.routerId || 'unassigned'
      const name = plan.router ? plan.router.name : 'Unassigned Router'
      const location = plan.router ? plan.router.location : 'No location'
      const existing = map.get(key)
      if (existing) {
        existing.items.push(plan)
      } else {
        map.set(key, {
          id: key,
          name,
          location,
          routerId: plan.router?.id || plan.routerId,
          items: [plan],
        })
      }
    })
    return Array.from(map.values())
  }, [plans])

  const filteredPlans = useMemo(() => {
    if (selectedRouterId === 'ALL') return plans
    return plans.filter(
      (p) => (p.router?.id || p.routerId || 'unassigned') === selectedRouterId
    )
  }, [plans, selectedRouterId])

  const stats = useMemo(() => {
    const activeCount = plans.filter((p) => p.isActive).length
    const prices = plans.map((p) => p.price)
    const minPrice = prices.length ? Math.min(...prices) : 0
    const maxPrice = prices.length ? Math.max(...prices) : 0
    const coveredRouters = new Set(
      plans.map((p) => p.router?.id || p.routerId).filter(Boolean)
    ).size
    return { activeCount, minPrice, maxPrice, coveredRouters }
  }, [plans])

  const selectedGroup = groups.find((g) => g.id === selectedRouterId)
  const showRouterColumn = selectedRouterId === 'ALL'

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Plans
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Manage WiFi packages, pricing, and speed limits for each router.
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
        <div className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted`}>
          <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
          <span className="text-xs font-mono uppercase tracking-[0.05em]">Loading plans…</span>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className={`${ELEVATED_CARD} p-5`}>
              <div className="text-xs font-medium text-admin-text-muted">Total Plans</div>
              <div className="font-display text-[28px] font-semibold text-admin-text tabular-nums tracking-[-0.02em] mt-2 leading-none">
                {plans.length}
              </div>
              <div className="text-xs text-admin-text-muted mt-2">
                {stats.activeCount} active across portal
              </div>
            </div>

            <div className={`${ELEVATED_CARD} p-5`}>
              <div className="text-xs font-medium text-admin-text-muted">Price Range</div>
              <div className="font-display text-[28px] font-semibold text-admin-text tabular-nums tracking-[-0.02em] mt-2 leading-none">
                {stats.minPrice === stats.maxPrice
                  ? `₦${stats.minPrice.toLocaleString()}`
                  : `₦${stats.minPrice.toLocaleString()} – ₦${stats.maxPrice.toLocaleString()}`}
              </div>
              <div className="text-xs text-admin-text-muted mt-2">
                Lowest to highest package
              </div>
            </div>

            <div className={`${ELEVATED_CARD} p-5`}>
              <div className="text-xs font-medium text-admin-text-muted">Routers Covered</div>
              <div className="font-display text-[28px] font-semibold text-admin-text tabular-nums tracking-[-0.02em] mt-2 leading-none">
                {stats.coveredRouters}
                <span className="text-base font-normal text-admin-text-muted">
                  {' '}
                  / {routers.length || stats.coveredRouters}
                </span>
              </div>
              <div className="text-xs text-admin-text-muted mt-2">
                Locations with active plans
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-admin-border">
            <div className="flex items-center gap-5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setSelectedRouterId('ALL')}
                className={`pb-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                  selectedRouterId === 'ALL'
                    ? 'border-admin-accent text-admin-text'
                    : 'border-transparent text-admin-text-muted hover:text-admin-text'
                }`}
              >
                All Routers
                <span className="ml-1.5 text-xs text-admin-text-muted font-mono">
                  {plans.length}
                </span>
              </button>
              {groups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => setSelectedRouterId(group.id)}
                  className={`pb-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                    selectedRouterId === group.id
                      ? 'border-admin-accent text-admin-text'
                      : 'border-transparent text-admin-text-muted hover:text-admin-text'
                  }`}
                >
                  {group.name}
                  <span className="ml-1.5 text-xs text-admin-text-muted font-mono">
                    {group.items.length}
                  </span>
                </button>
              ))}
            </div>

            {selectedGroup?.routerId && (
              <button
                type="button"
                onClick={() => openCreate(selectedGroup.routerId)}
                className="pb-2 text-xs font-medium text-admin-accent hover:underline whitespace-nowrap"
              >
                + Add to {selectedGroup.name}
              </button>
            )}
          </div>

          {filteredPlans.length === 0 ? (
            <div className={`${ELEVATED_CARD} p-12 text-center space-y-3`}>
              <p className="text-[13px] text-admin-text-muted">No WiFi plans configured yet.</p>
              <button
                type="button"
                onClick={() => openCreate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
              >
                <Plus className="w-4 h-4" />
                Create your first plan
              </button>
            </div>
          ) : (
            <div className={`${ELEVATED_CARD} divide-y divide-admin-border/70 overflow-hidden`}>
              {filteredPlans.map((plan) => (
                <div
                  key={plan.id}
                  className="p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-admin-control/40 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[14px] font-medium text-admin-text">
                        {plan.name}
                      </span>
                      <StatusDot isActive={plan.isActive} />
                      {showRouterColumn && plan.router && (
                        <span className="text-xs text-admin-text-muted">
                          · {plan.router.name}
                        </span>
                      )}
                    </div>
                    {plan.description && (
                      <p className="text-xs text-admin-text-muted mt-1 line-clamp-1">
                        {plan.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-admin-text-secondary">
                      <span>{formatDuration(plan.duration)}</span>
                      <span className="font-mono">{plan.speedLimit}</span>
                      <span className="font-mono">{plan.dataLimit}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-admin-border/60">
                    <div className="font-mono text-base font-semibold text-admin-text tabular-nums">
                      ₦{plan.price.toLocaleString()}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(plan)}
                        aria-label={`Edit ${plan.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                      >
                        <Pencil className="w-3 h-3 text-admin-text-secondary" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePlan(plan.id)}
                        aria-label={`Delete ${plan.name}`}
                        className="p-1.5 rounded-control border border-admin-border text-admin-text-muted hover:text-admin-danger hover:bg-admin-danger-bg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 w-full max-w-[440px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  {editingPlan ? 'Edit Plan' : 'New Plan'}
                </div>
                <h2 className="font-display text-base font-semibold text-admin-text mt-0.5">
                  {editingPlan ? editingPlan.name : 'Create WiFi Plan'}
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
