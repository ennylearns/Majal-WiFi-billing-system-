import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBrowserClock, createBrowserNavigation } from './browserAdapters'

describe('browserAdapters', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('preserves mac, macAddress, ip, ipAddress, phone, and email while updating routerId and dropping legacy router param', () => {
    let current = new URLSearchParams(
      'router=legacy-hub&mac=AA:BB:CC:DD:EE:FF&macAddress=11:22:33:44:55:66&ip=10.0.0.1&ipAddress=10.0.0.2&phone=0712345678&email=guest@test.com'
    )

    const navigation = createBrowserNavigation((updater) => {
      current = typeof updater === 'function' ? updater(current) : new URLSearchParams(updater)
    })

    navigation.setRouterId('router-2')

    expect(current.get('routerId')).toBe('router-2')
    expect(current.get('router')).toBeNull()
    expect(current.get('mac')).toBe('AA:BB:CC:DD:EE:FF')
    expect(current.get('macAddress')).toBe('11:22:33:44:55:66')
    expect(current.get('ip')).toBe('10.0.0.1')
    expect(current.get('ipAddress')).toBe('10.0.0.2')
    expect(current.get('phone')).toBe('0712345678')
    expect(current.get('email')).toBe('guest@test.com')
  })

  it('schedules and cancels timeouts and intervals using fake timers past 50ms', () => {
    vi.useFakeTimers()
    const clock = createBrowserClock()

    const cancelledTimeout = vi.fn()
    const cancelTimeout = clock.setTimeout(cancelledTimeout, 50)
    cancelTimeout()

    const firedTimeout = vi.fn()
    clock.setTimeout(firedTimeout, 50)

    const cancelledInterval = vi.fn()
    const cancelInterval = clock.setInterval(cancelledInterval, 50)
    cancelInterval()

    const firedInterval = vi.fn()
    const stopInterval = clock.setInterval(firedInterval, 50)

    vi.advanceTimersByTime(120)
    expect(cancelledTimeout).not.toHaveBeenCalled()
    expect(firedTimeout).toHaveBeenCalledTimes(1)
    expect(cancelledInterval).not.toHaveBeenCalled()
    expect(firedInterval).toHaveBeenCalledTimes(2)

    stopInterval()
    vi.advanceTimersByTime(100)
    expect(firedInterval).toHaveBeenCalledTimes(2)
  })
})
