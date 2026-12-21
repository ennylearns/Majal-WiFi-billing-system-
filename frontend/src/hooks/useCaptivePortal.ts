import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { useRuntime } from '../runtime'
import {
  createBrowserClock,
  createBrowserNavigation,
  createBrowserPortalStorage,
  createCaptivePortalModule,
  createHttpCaptivePortalTransport,
} from '../modules/captive-portal'
import type {
  CaptivePortalClock,
  CaptivePortalModule,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalQuery,
  CaptivePortalStorage,
  CaptivePortalTransport,
} from '../modules/captive-portal'

export interface UseCaptivePortalOptions {
  module?: CaptivePortalModule
  transport?: CaptivePortalTransport
  navigation?: CaptivePortalNavigation
  clock?: CaptivePortalClock
  notifier?: CaptivePortalNotifier
  storage?: CaptivePortalStorage
}

const defaultNotifier: CaptivePortalNotifier = (notice) => {
  if (notice.level === 'success') {
    toast.success(notice.message)
    return
  }
  toast.error(notice.message)
}

function readQueryFromSearchParams(
  searchParams: URLSearchParams,
  routeSlug?: string
): CaptivePortalQuery {
  return {
    slug: routeSlug ?? searchParams.get('slug'),
    routerId: searchParams.get('routerId'),
    router: searchParams.get('router'),
    mac: searchParams.get('mac'),
    macAddress: searchParams.get('macAddress'),
    ip: searchParams.get('ip'),
    ipAddress: searchParams.get('ipAddress'),
    phone: searchParams.get('phone'),
    email: searchParams.get('email'),
    checkoutId: searchParams.get('checkout_id'),
    paymentCancelled: searchParams.get('payment_cancelled'),
    cancelled: searchParams.get('cancelled'),
    voucher: searchParams.get('voucher'),
    code: searchParams.get('code'),
  }
}

export function useCaptivePortal(overrides?: UseCaptivePortalOptions) {
  const { httpClient } = useRuntime()
  const { slug } = useParams<{ slug?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const setSearchParamsRef = useRef(setSearchParams)
  setSearchParamsRef.current = setSearchParams

  const createDefaultModule = () =>
    createCaptivePortalModule({
      transport: overrides?.transport ?? createHttpCaptivePortalTransport(httpClient),
      navigation:
        overrides?.navigation ??
        createBrowserNavigation((updater) => setSearchParamsRef.current(updater)),
      clock: overrides?.clock ?? createBrowserClock(),
      notifier: overrides?.notifier ?? defaultNotifier,
      storage: overrides?.storage ?? createBrowserPortalStorage(),
    })

  const [internalModule, setInternalModule] = useState<CaptivePortalModule | null>(() =>
    overrides?.module ? null : createDefaultModule()
  )
  const module = overrides?.module ?? internalModule!
  const disposedOnUnmountRef = useRef(false)

  useEffect(() => {
    if (!overrides?.module && disposedOnUnmountRef.current) {
      disposedOnUnmountRef.current = false
      setInternalModule(createDefaultModule())
      return
    }
    return () => {
      disposedOnUnmountRef.current = true
      module.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, overrides?.module])

  const queryKey = `${slug ?? ''}|${searchParams.toString()}`

  useEffect(() => {
    void module.syncQuery(readQueryFromSearchParams(new URLSearchParams(searchParams.toString()), slug))
  }, [module, queryKey, slug, searchParams])

  const snapshot = useSyncExternalStore(module.subscribe, module.getSnapshot, module.getSnapshot)

  return {
    ...snapshot,
    unrecognizedParam: snapshot.unrecognizedRouterParam,
    selectRouter: module.selectRouter,
    setChangingLocation: module.setChangingLocation,
    selectPlan: module.selectPlan,
    pay: module.pay,
    setGuestContact: module.setGuestContact,
    submitGuestContact: module.submitGuestContact,
    dismissGuestContact: module.dismissGuestContact,
    startTrial: module.startTrial,
    dismissPayment: module.dismissPayment,
    setActiveTab: module.setActiveTab,
    setVoucherCode: module.setVoucherCode,
    redeemVoucher: module.redeemVoucher,
    dismissVoucherSession: module.dismissVoucherSession,
  }
}
