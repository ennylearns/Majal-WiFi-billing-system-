import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RoutersManagement from './RoutersManagement'
import type { AdminAuthStorage } from '../modules/admin-auth'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'
import type { Router } from '../types'

const NOW_MS = 1_700_000_000_000

const sampleRouters: Router[] = [
  {
    id: 'router-1',
    name: 'Nairobi Main',
    location: 'HQ Server Room',
    host: '10.250.0.2',
    port: 8728,
    username: 'router_api_1',
    isActive: true,
    provisioningStatus: 'online',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'router-2',
    name: 'Mombasa Branch',
    location: 'Coast Hub',
    host: '10.250.0.3',
    port: 8728,
    username: 'router_api_2',
    isActive: false,
    provisioningStatus: 'inactive',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
]

function createFakeStorage(): AdminAuthStorage {
  return {
    read: () => ({
      token: 'admin-token',
      userJson: JSON.stringify({
        id: 'admin-1',
        phone: '+2348000000000',
        email: 'admin@majalisp.com',
        role: 'ADMIN',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      lastVerifiedRaw: String(NOW_MS),
    }),
    write: () => {},
    clear: () => {},
  }
}

function renderWithRuntime(
  handler?: (request: HttpTransportRequest) => HttpTransportResponse | null | undefined,
  initialRouters: Router[] = sampleRouters
) {
  const requests: HttpTransportRequest[] = []
  let routers = [...initialRouters]

  const transport: HttpTransport = async (request) => {
    requests.push(request)
    const custom = handler?.(request)
    if (custom) return custom

    if (request.method === 'GET' && request.url === '/admin/routers') {
      return { status: 200, data: { success: true, data: routers } }
    }
    if (request.method === 'POST' && request.url === '/admin/routers') {
      const body = request.data as Partial<Router>
      const created: Router = {
        id: `router-${routers.length + 1}`,
        name: body.name ?? 'New Router',
        location: body.location ?? 'New Location',
        host: body.host ?? '10.250.0.10',
        port: body.port ?? 8728,
        username: body.username ?? 'admin',
        isActive: true,
        provisioningStatus: 'pending',
        createdAt: '2026-01-02',
        updatedAt: '2026-01-02',
      }
      routers = [...routers, created]
      return { status: 201, data: { success: true, data: created } }
    }
    if (request.method === 'PUT' && request.url.startsWith('/admin/routers/')) {
      const id = request.url.split('/').pop()!
      const body = request.data as Partial<Router>
      routers = routers.map((r) => (r.id === id ? { ...r, ...body } : r))
      const updated = routers.find((r) => r.id === id)!
      return { status: 200, data: { success: true, data: updated } }
    }
    if (request.method === 'DELETE' && request.url.startsWith('/admin/routers/')) {
      const id = request.url.split('/').pop()!
      routers = routers.filter((r) => r.id !== id)
      return { status: 200, data: { success: true, message: 'Router deleted' } }
    }
    return { status: 404, data: { error: 'Not found' } }
  }

  const runtime = createRuntime({
    transport,
    storage: createFakeStorage(),
    clock: { now: () => NOW_MS },
  })

  const view = render(
    <RuntimeProvider runtime={runtime}>
      <RoutersManagement />
    </RuntimeProvider>
  )

  return { ...view, requests }
}

describe('RoutersManagement', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders fleet rows, status badges, and runs readiness Test and Refresh', async () => {
    const { requests } = renderWithRuntime((request) => {
      if (request.method === 'POST' && request.url === '/admin/routers/router-1/readiness') {
        return {
          status: 200,
          data: {
            status: 'online',
            ready: true,
            message: 'Router online (7.14)',
            boardModel: 'RB5009',
            routerOsVersion: '7.14',
            checks: {
              tunnel: { passed: true, detail: 'WireGuard handshake active' },
              api: { passed: true, detail: 'RouterOS API reachable', boardModel: 'RB5009', routerOsVersion: '7.14' },
              hotspot: { passed: true, detail: 'Hotspot server active' },
              redirect: { passed: true, detail: 'Walled garden configured' },
              loginPage: { passed: true, detail: 'Portal URL set' },
            },
          },
        }
      }
      return null
    })

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
      expect(screen.getByText('Mombasa Branch')).toBeInTheDocument()
    })

    expect(screen.getAllByText('Online').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Inactive').length).toBeGreaterThanOrEqual(1)

    fireEvent.click(screen.getByRole('button', { name: 'Test connection for Nairobi Main' }))

    await waitFor(() => {
      expect(screen.getByText(/Router online \(7\.14\)/i)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    await waitFor(() => {
      const getRouterCalls = requests.filter((r) => r.method === 'GET' && r.url === '/admin/routers')
      expect(getRouterCalls.length).toBeGreaterThanOrEqual(2)
    })
  })

  it('opens Add Router wizard, creates a router, and supports Edit Router modal', async () => {
    const { requests } = renderWithRuntime((request) => {
      if (request.method === 'GET' && request.url.endsWith('/provision-script')) {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              script: '/interface wireguard add',
              oneLiner: '/tool fetch url=https://example.com',
            },
          },
        }
      }
      return null
    })

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Add Router/i }))
    expect(screen.getByRole('heading', { name: /Provision Router/i })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Router Name/i), {
      target: { value: 'Kisumu Edge' },
    })
    fireEvent.change(screen.getByLabelText(/Location/i), {
      target: { value: 'Kisumu CBD' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Create & Continue/i }))

    await waitFor(() => {
      expect(requests.some((r) => r.method === 'POST' && r.url === '/admin/routers')).toBe(true)
      expect(screen.getByText(/\/tool fetch url=https:\/\/example\.com/)).toBeInTheDocument()
    })

    fireEvent.click(screen.getAllByRole('button', { name: /Close/i })[0])
    expect(screen.getByText('Kisumu Edge')).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit router' })[0])
    expect(screen.getByRole('heading', { name: /Edit Router/i })).toBeInTheDocument()

    fireEvent.change(screen.getByDisplayValue('Nairobi Main'), {
      target: { value: 'Nairobi Updated' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }))

    await waitFor(() => {
      expect(screen.getByText('Nairobi Updated')).toBeInTheDocument()
    })
  })

  it('guards delete with confirmation and removes deleted router from table', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { requests } = renderWithRuntime()

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete router' })[0])
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(requests.some((r) => r.method === 'DELETE')).toBe(false)

    confirmSpy.mockReturnValue(true)
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete router' })[0])

    await waitFor(() => {
      expect(screen.queryByText('Nairobi Main')).not.toBeInTheDocument()
    })
    expect(requests.some((r) => r.method === 'DELETE' && r.url === '/admin/routers/router-1')).toBe(
      true
    )
  })

  it('walks through Provisioning wizard steps: script, readiness check-in, hotspot config, and portal step', async () => {
    const pendingRouter: Router = {
      ...sampleRouters[0],
      id: 'router-pending',
      name: 'Eldoret Hub',
      provisioningStatus: 'pending',
    }

    const { requests } = renderWithRuntime(
      (request) => {
        if (request.url === '/admin/routers/router-pending/provision-script') {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                script: '/interface wireguard add',
                oneLiner: '/tool fetch url=https://example.com/setup.rsc',
              },
            },
          }
        }
        if (request.method === 'POST' && request.url === '/admin/routers/router-pending/readiness') {
          return {
            status: 200,
            data: {
              status: 'unconfigured',
              ready: false,
              message: 'Hotspot not configured yet',
              checks: {
                tunnel: { passed: true, detail: 'Tunnel active' },
                api: { passed: true, detail: 'API reachable' },
                hotspot: { passed: false, detail: 'Hotspot missing' },
                redirect: { passed: false, detail: 'Redirect missing' },
                loginPage: { passed: false, detail: 'Login page missing' },
              },
            },
          }
        }
        if (request.url === '/admin/routers/router-pending/interfaces') {
          return {
            status: 200,
            data: {
              success: true,
              data: [
                { name: 'ether1', type: 'ether', running: true, isWanCandidate: true },
                { name: 'ether2', type: 'ether', running: true, isWanCandidate: false },
              ],
            },
          }
        }
        if (
          request.method === 'POST' &&
          request.url === '/admin/routers/router-pending/configure-hotspot'
        ) {
          return {
            status: 200,
            data: {
              success: true,
              data: { ...pendingRouter, provisioningStatus: 'online' },
            },
          }
        }
        return null
      },
      [pendingRouter]
    )

    await waitFor(() => {
      expect(screen.getByText('Eldoret Hub')).toBeInTheDocument()
    })

    fireEvent.click(screen.getAllByRole('button', { name: /Resume setup/i })[0])

    await waitFor(() => {
      expect(screen.getByText(/\/tool fetch url=https:\/\/example\.com\/setup\.rsc/)).toBeInTheDocument()
    })

    const continueBtn = await waitFor(
      () => {
        const btn = screen.getByRole('button', { name: /^Continue$/i })
        expect(btn).not.toBeDisabled()
        return btn
      },
      { timeout: 6500 }
    )
    fireEvent.click(continueBtn)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Configure Hotspot/i })).toBeInTheDocument()
      expect(screen.getByText('ether2')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('ether2'))
    fireEvent.click(screen.getByRole('button', { name: /Finish setup/i }))

    await waitFor(() => {
      expect(
        requests.some(
          (r) => r.method === 'POST' && r.url === '/admin/routers/router-pending/configure-hotspot'
        )
      ).toBe(true)
    })
  })

  it('opens Portal QR modal from the fleet table', async () => {
    renderWithRuntime()

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Portal QR for Nairobi Main' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Captive Portal QR/i })).toBeInTheDocument()
    })
  })
})
