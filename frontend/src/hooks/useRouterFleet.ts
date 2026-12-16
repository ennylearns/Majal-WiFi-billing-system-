import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRuntime } from '../runtime'
import {
  createBrowserClipboard,
  createBrowserClock,
  createHttpRouterFleetTransport,
  createRouterFleetModule,
  resolvePortalBaseUrl,
} from '../modules/router-fleet'
import type {
  RouterFleetClipboard,
  RouterFleetClock,
  RouterFleetModule,
  RouterFleetTransport,
} from '../modules/router-fleet'

export interface UseRouterFleetOptions {
  module?: RouterFleetModule
  transport?: RouterFleetTransport
  clipboard?: RouterFleetClipboard
  clock?: RouterFleetClock
  portalBaseUrl?: string
  onLoadError?: (error: string) => void
}

export function useRouterFleet(options?: UseRouterFleetOptions) {
  const { httpClient } = useRuntime()
  const onLoadErrorRef = useRef(options?.onLoadError)
  onLoadErrorRef.current = options?.onLoadError

  const createDefaultModule = () =>
    createRouterFleetModule({
      transport: options?.transport ?? createHttpRouterFleetTransport(httpClient),
      clipboard: options?.clipboard ?? createBrowserClipboard(),
      clock: options?.clock ?? createBrowserClock(),
      portalBaseUrl: options?.portalBaseUrl ?? resolvePortalBaseUrl(),
    })

  const [internalModule, setInternalModule] = useState<RouterFleetModule | null>(() =>
    options?.module ? null : createDefaultModule()
  )
  const module = options?.module ?? internalModule!
  const disposedOnUnmountRef = useRef(false)

  useEffect(() => {
    if (!options?.module && disposedOnUnmountRef.current) {
      disposedOnUnmountRef.current = false
      setInternalModule(createDefaultModule())
      return
    }
    let active = true
    void module.loadRouters().then((result) => {
      if (active && !result.ok) {
        onLoadErrorRef.current?.(result.error)
      }
    })
    return () => {
      active = false
      disposedOnUnmountRef.current = true
      module.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, options?.module])

  const snapshot = useSyncExternalStore(module.subscribe, module.getSnapshot, module.getSnapshot)

  return {
    ...snapshot,
    loadRouters: module.loadRouters,
    refreshRouters: module.refreshRouters,
    openCreateModal: module.openCreateModal,
    openEditModal: module.openEditModal,
    closeModal: module.closeModal,
    setFormField: module.setFormField,
    toggleAdvancedSettings: module.toggleAdvancedSettings,
    submitForm: module.submitForm,
    deleteRouter: module.deleteRouter,
    checkRouterReadiness: module.checkRouterReadiness,
    openProvisioning: module.openProvisioning,
    resumeSetup: module.resumeSetup,
    reconfigureRouter: module.reconfigureRouter,
    closeProvisioning: module.closeProvisioning,
    retryProvisioning: module.retryProvisioning,
    copyProvisioning: module.copyProvisioning,
    continueWizard: module.continueWizard,
    loadWizardInterfaces: module.loadWizardInterfaces,
    toggleHotspotPort: module.toggleHotspotPort,
    setWizardAntiShare: module.setWizardAntiShare,
    submitHotspotConfiguration: module.submitHotspotConfiguration,
    runWizardReadiness: module.runWizardReadiness,
    addAnotherRouter: module.addAnotherRouter,
    goToRouter: module.goToRouter,
    getPortalUrl: module.getPortalUrl,
    openPortalQr: module.openPortalQr,
    closePortalQr: module.closePortalQr,
    copyPortalUrl: module.copyPortalUrl,
  }
}
