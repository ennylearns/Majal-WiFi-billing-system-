import type { CreateRouterData, Router, RouterDiagnosticStatus } from '../../types'

export type RouterModalMode = 'create' | 'edit'

export type DeleteRouterOutcome = 'deleted' | 'deactivated'

export type UnifiedRouterStatus =
  | 'online'
  | 'pending'
  | 'offline'
  | 'inactive'
  | 'auth_failed'
  | 'unreachable'

export type TunnelDiagnosticResult = {
  status: RouterDiagnosticStatus
  message: string
}

export type TunnelDiagnosticState =
  | { status: 'idle' }
  | { status: 'testing' }
  | TunnelDiagnosticResult

export type RouterFleetRow = {
  router: Router
  unifiedStatus: UnifiedRouterStatus
  diagnostic: TunnelDiagnosticState
}

export type RouterFormValues = {
  name: string
  location: string
  host: string
  port: string
  username: string
  password: string
}

export type UpdateRouterData = Partial<Omit<Router, 'id' | 'createdAt' | 'updatedAt'>>

export interface RouterFleetTransport {
  getRouters(): Promise<Router[]>
  createRouter(data: CreateRouterData): Promise<Router>
  updateRouter(id: string, data: UpdateRouterData): Promise<Router>
  deleteRouter(id: string): Promise<DeleteRouterOutcome>
  testRouterConnection(id: string): Promise<TunnelDiagnosticResult>
}

export type LoadRoutersResult =
  | { ok: true; routers: Router[] }
  | { ok: false; error: string }

export type SubmitRouterResult =
  | { ok: true; mode: 'create'; router: Router }
  | { ok: true; mode: 'edit'; router: Router }
  | { ok: false; mode: RouterModalMode; error: string }

export type DeleteRouterResult =
  | { ok: true; outcome: DeleteRouterOutcome; routerId: string }
  | { ok: false; error: string }

export type RouterFleetSnapshot = {
  routers: Router[]
  rows: RouterFleetRow[]
  diagnostics: Record<string, TunnelDiagnosticState>
  loading: boolean
  refreshing: boolean
  modalOpen: boolean
  modalMode: RouterModalMode
  editingRouterId: string | null
  formValues: RouterFormValues
  showAdvancedSettings: boolean
  submitting: boolean
}

export interface RouterFleetModule {
  getSnapshot(): RouterFleetSnapshot
  subscribe(listener: () => void): () => void
  dispose(): void
  loadRouters(): Promise<LoadRoutersResult>
  refreshRouters(): Promise<LoadRoutersResult>
  openCreateModal(): void
  openEditModal(router: Router): void
  closeModal(): void
  setFormField(field: keyof RouterFormValues, value: string): void
  toggleAdvancedSettings(): void
  submitForm(): Promise<SubmitRouterResult>
  deleteRouter(routerId: string): Promise<DeleteRouterResult>
  testRouterConnection(routerId: string): Promise<TunnelDiagnosticResult>
}
