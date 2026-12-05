import type {
  ConfigureHotspotPayload,
  CreateRouterData,
  Router,
  RouterDiagnosticStatus,
  RouterInterface,
  RouterReadinessChecks,
} from '../../types'

export type RouterModalMode = 'create' | 'edit'

export type DeleteRouterOutcome = 'deleted' | 'deactivated'

export type UnifiedRouterStatus =
  | 'online'
  | 'pending'
  | 'unconfigured'
  | 'offline'
  | 'inactive'
  | 'auth_failed'
  | 'unreachable'

export type TunnelDiagnosticResult = {
  status: RouterDiagnosticStatus
  message: string
  ready?: boolean
  boardModel?: string | null
  routerOsVersion?: string | null
  checks?: RouterReadinessChecks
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

export type ProvisioningScriptPayload = {
  script: string
  oneLiner: string
}

export interface RouterFleetTransport {
  getRouters(): Promise<Router[]>
  createRouter(data: CreateRouterData): Promise<Router>
  updateRouter(id: string, data: UpdateRouterData): Promise<Router>
  deleteRouter(id: string): Promise<DeleteRouterOutcome>
  checkRouterReadiness(id: string): Promise<TunnelDiagnosticResult>
  getProvisionScript(id: string): Promise<ProvisioningScriptPayload>
  getRouterInterfaces(id: string): Promise<RouterInterface[]>
  configureHotspot(id: string, payload: ConfigureHotspotPayload): Promise<Router>
}

export interface RouterFleetClipboard {
  writeText(text: string): Promise<void>
}

export interface RouterFleetClock {
  setTimeout(callback: () => void, ms: number): () => void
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

export type ProvisioningRouterTarget = {
  id: string
  name: string
  location?: string
}

export type ProvisioningCopyTarget = 'command' | 'script'

export type PortalCopySource = 'wizard' | 'fleet'

export type PortalCopyResult =
  | { ok: true; url: string; source: PortalCopySource }
  | { ok: false; url: string; source: PortalCopySource; error: string }

export type ProvisioningWizardStep = 'identify' | 'provision' | 'configure' | 'done'

export type ProvisioningWizardMode = 'onboarding' | 'resume' | 'reconfigure'

export type WizardCheckInState = {
  status: 'waiting' | 'checking' | 'connected'
  diagnosticStatus: RouterDiagnosticStatus | null
  message: string | null
}

export type WizardConfigureState = {
  interfaces: RouterInterface[]
  interfacesLoading: boolean
  interfacesError: string | null
  selectedPorts: string[]
  antiShare: boolean
  submitting: boolean
  submitError: string | null
}

export type WizardReadinessState = {
  status: 'idle' | 'checking' | 'done'
  result: TunnelDiagnosticResult | null
  error: string | null
}

export type ProvisioningWizardState = {
  open: boolean
  mode?: ProvisioningWizardMode
  step: ProvisioningWizardStep
  router: ProvisioningRouterTarget | null
  script: string
  oneLiner: string
  loading: boolean
  error: string | null
  submitError: string | null
  copiedTarget: ProvisioningCopyTarget | null
  checkIn: WizardCheckInState
  configure: WizardConfigureState
  readiness: WizardReadinessState
}

export type LoadInterfacesResult =
  | { ok: true; interfaces: RouterInterface[] }
  | { ok: false; error: string }

export type ConfigureHotspotResult =
  | { ok: true; router: Router }
  | { ok: false; error: string }

export type LoadProvisioningResult =
  | { ok: true; script: string; oneLiner: string }
  | { ok: false; error: string }

export type CopyProvisioningResult =
  | { ok: true; target: ProvisioningCopyTarget }
  | { ok: false; target: ProvisioningCopyTarget; error: string }

export type RouterFleetSnapshot = {
  routers: Router[]
  rows: RouterFleetRow[]
  diagnostics: Record<string, TunnelDiagnosticState>
  highlightedRouterId: string | null
  loading: boolean
  refreshing: boolean
  modalOpen: boolean
  modalMode: RouterModalMode
  editingRouterId: string | null
  formValues: RouterFormValues
  showAdvancedSettings: boolean
  submitting: boolean
  wizard: ProvisioningWizardState
  portalQrRouter: ProvisioningRouterTarget | null
  portalCopiedSource: PortalCopySource | null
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
  checkRouterReadiness(routerId: string): Promise<TunnelDiagnosticResult>
  testRouterConnection(routerId: string): Promise<TunnelDiagnosticResult>
  openProvisioning(router: ProvisioningRouterTarget): Promise<LoadProvisioningResult>
  resumeSetup(router: Router): Promise<LoadProvisioningResult | LoadInterfacesResult>
  reconfigureRouter(router: Router): Promise<LoadInterfacesResult>
  closeProvisioning(): void
  retryProvisioning(): Promise<LoadProvisioningResult>
  copyProvisioning(target: ProvisioningCopyTarget): Promise<CopyProvisioningResult>
  continueWizard(): boolean
  loadWizardInterfaces(): Promise<LoadInterfacesResult>
  toggleHotspotPort(portName: string): void
  setWizardAntiShare(enabled: boolean): void
  submitHotspotConfiguration(): Promise<ConfigureHotspotResult>
  runWizardReadiness(): Promise<TunnelDiagnosticResult>
  addAnotherRouter(): void
  goToRouter(): Promise<LoadRoutersResult>
  getPortalUrl(routerId: string): string
  openPortalQr(router: ProvisioningRouterTarget): void
  closePortalQr(): void
  copyPortalUrl(url: string, source: PortalCopySource): Promise<PortalCopyResult>
}
