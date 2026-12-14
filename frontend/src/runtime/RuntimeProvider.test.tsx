import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { AdminAuthStorage } from '../modules/admin-auth'
import type { HttpTransportRequest } from '../modules/http'
import { createRuntime, RuntimeProvider, useRuntime } from './index'

function createFakeStorage(): AdminAuthStorage {
  return {
    read: () => ({ token: null, userJson: null, lastVerifiedRaw: null }),
    write: () => {},
    clear: () => {},
  }
}

describe('RuntimeProvider', () => {
  it('provides the injected runtime to descendants via useRuntime', () => {
    const runtime = createRuntime({
      transport: async () => ({ status: 200, data: { success: true, data: {} } }),
      storage: createFakeStorage(),
      clock: { now: () => 1_700_000_000_000 },
    })

    let observedToken: string | null = 'unset'
    let matchesRuntime = false

    function Consumer() {
      const resolved = useRuntime()
      matchesRuntime = resolved === runtime
      observedToken = resolved.adminAuth.getToken()
      return <div>runtime-ready</div>
    }

    render(
      <RuntimeProvider runtime={runtime}>
        <Consumer />
      </RuntimeProvider>
    )

    expect(screen.getByText('runtime-ready')).toBeInTheDocument()
    expect(matchesRuntime).toBe(true)
    expect(observedToken).toBeNull()
  })

  it('throws a clear error when useRuntime is called outside RuntimeProvider', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    function ConsumerOutsideProvider() {
      useRuntime()
      return null
    }

    try {
      expect(() => render(<ConsumerOutsideProvider />)).toThrow(
        'useRuntime must be used within a RuntimeProvider'
      )
    } finally {
      consoleErrorSpy.mockRestore()
    }
  })

  it('wires an overridden runtime into App for root integration tests', async () => {
    const requests: HttpTransportRequest[] = []
    const runtime = createRuntime({
      transport: async (request) => {
        requests.push(request)
        if (request.method === 'POST' && request.url === '/auth/admin/login') {
          return {
            status: 401,
            data: { success: false, error: 'Invalid credentials from injected runtime' },
          }
        }
        return { status: 404, data: { error: 'Not found' } }
      },
      storage: createFakeStorage(),
      clock: { now: () => 1_700_000_000_000 },
    })

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <App runtime={runtime} />
      </MemoryRouter>
    )

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'admin@majalisp.com' },
    })
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'wrong-pass' },
    })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      expect(
        screen.getByText('Invalid credentials from injected runtime')
      ).toBeInTheDocument()
    })
    expect(requests.some((r) => r.url === '/auth/admin/login')).toBe(true)
  })
})
