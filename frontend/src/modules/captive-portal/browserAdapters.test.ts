import { describe, expect, it } from 'vitest'
import { createBrowserClock, createBrowserNavigation } from './browserAdapters'

describe('browserAdapters', () => {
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

  it('creates a working browser clock returning cancel handles', () => {
    const clock = createBrowserClock()
    expect(typeof clock.now()).toBe('number')

    let ran = false
    const cancelTimeout = clock.setTimeout(() => {
      ran = true
    }, 50)
    cancelTimeout()
    expect(ran).toBe(false)

    const cancelInterval = clock.setInterval(() => {
      ran = true
    }, 50)
    cancelInterval()
    expect(ran).toBe(false)
  })
})
