import { describe, expect, it, vi } from 'vitest'
import { createHttpClient } from './httpClient'
import { extractErrorMessage, getErrorMessage, HttpError, isHttpError } from './httpError'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from './types'

function createStubTransport(
  responder: (request: HttpTransportRequest) => Promise<HttpTransportResponse> | HttpTransportResponse
): {
  transport: HttpTransport
  requests: HttpTransportRequest[]
} {
  const requests: HttpTransportRequest[] = []
  const transport: HttpTransport = async (request) => {
    requests.push(request)
    return responder(request)
  }
  return { transport, requests }
}

describe('httpClient', () => {
  it('unwraps { success: true, data } objects and rejects { success: false } or missing data with HttpError', async () => {
    const { transport, requests } = createStubTransport(async ({ url }) => {
      if (url === '/ok') {
        return { status: 200, data: { success: true, data: { id: '1', name: 'Daily' } } }
      }
      if (url === '/fail') {
        return { status: 200, data: { success: false, error: 'Plan unavailable' } }
      }
      return { status: 200, data: { success: true } }
    })

    const client = createHttpClient({ transport })

    await expect(
      client.requestObject<{ id: string; name: string }>({
        method: 'GET',
        url: '/ok',
        fallbackMessage: 'Failed to load plan',
      })
    ).resolves.toEqual({ id: '1', name: 'Daily' })

    expect(requests[0]).toEqual({
      method: 'GET',
      url: '/ok',
      data: undefined,
      params: undefined,
      headers: undefined,
    })

    let failError: unknown
    try {
      await client.requestObject({
        method: 'GET',
        url: '/fail',
        fallbackMessage: 'Failed to load plan',
      })
    } catch (error) {
      failError = error
    }
    expect(isHttpError(failError)).toBe(true)
    expect(failError).toBeInstanceOf(HttpError)
    expect((failError as HttpError).message).toBe('Plan unavailable')
    expect((failError as HttpError).status).toBe(200)

    await expect(
      client.requestObject({
        method: 'GET',
        url: '/missing-data',
        fallbackMessage: 'Failed to load plan',
      })
    ).rejects.toMatchObject({
      message: 'Failed to load plan',
      status: 200,
    })
  })

  it('unwraps requestList envelopes, normalizes requestPaginated keys, and returns requestRaw payloads even when success is false on 200', async () => {
    const { transport } = createStubTransport(async ({ url }) => {
      if (url === '/list') {
        return { status: 200, data: { success: true, data: [{ id: 'p1' }, { id: 'p2' }] } }
      }
      if (url === '/list-empty') {
        return { status: 200, data: { success: true } }
      }
      if (url === '/users') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              users: [{ id: 'u1' }],
              pagination: { page: 1, limit: 10, total: 1, pages: 1 },
            },
          },
        }
      }
      if (url === '/sessions') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              sessions: [{ id: 's1' }],
              pagination: { page: 2, limit: 10, total: 15, pages: 2 },
            },
          },
        }
      }
      if (url === '/payments') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              payments: [{ id: 'pay1' }],
              pagination: { page: 1, limit: 5, total: 1, pages: 1 },
              totals: { revenue: 500, count: 1, pending: 0, failed: 0 },
            },
            totals: { revenue: 500, count: 1, pending: 0, failed: 0 },
          },
        }
      }
      if (url === '/generic-paginated') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              data: [{ id: 'g1' }],
              pagination: { page: 1, limit: 20, total: 1, pages: 1 },
            },
          },
        }
      }
      if (url === '/readiness') {
        return {
          status: 200,
          data: {
            success: false,
            ready: false,
            status: 'tunnel_offline',
            error: 'Tunnel offline',
          },
        }
      }
      return {
        status: 200,
        data: {
          postgres: { status: 'ok' },
          bachs: { status: 'ok' },
          wireguard: { status: 'error', message: 'Down' },
        },
      }
    })

    const client = createHttpClient({ transport })

    await expect(client.requestList<{ id: string }>({ method: 'GET', url: '/list' })).resolves.toEqual([
      { id: 'p1' },
      { id: 'p2' },
    ])
    await expect(client.requestList<{ id: string }>({ method: 'GET', url: '/list-empty' })).resolves.toEqual([])

    await expect(client.requestPaginated<{ id: string }>({ method: 'GET', url: '/users' })).resolves.toEqual({
      items: [{ id: 'u1' }],
      pagination: { page: 1, limit: 10, total: 1, pages: 1 },
    })

    await expect(client.requestPaginated<{ id: string }>({ method: 'GET', url: '/sessions' })).resolves.toEqual({
      items: [{ id: 's1' }],
      pagination: { page: 2, limit: 10, total: 15, pages: 2 },
    })

    await expect(client.requestPaginated<{ id: string }>({ method: 'GET', url: '/payments' })).resolves.toEqual({
      items: [{ id: 'pay1' }],
      pagination: { page: 1, limit: 5, total: 1, pages: 1 },
      totals: { revenue: 500, count: 1, pending: 0, failed: 0 },
    })

    await expect(
      client.requestPaginated<{ id: string }>({ method: 'GET', url: '/generic-paginated' })
    ).resolves.toEqual({
      items: [{ id: 'g1' }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    })

    await expect(client.requestRaw({ method: 'POST', url: '/readiness' })).resolves.toEqual({
      success: false,
      ready: false,
      status: 'tunnel_offline',
      error: 'Tunnel offline',
    })

    await expect(client.requestRaw({ method: 'GET', url: '/health' })).resolves.toEqual({
      postgres: { status: 'ok' },
      bachs: { status: 'ok' },
      wireguard: { status: 'error', message: 'Down' },
    })
  })

  it('preserves top-level fields in requestEnvelope on success and throws HttpError with real status on success: false', async () => {
    const { transport } = createStubTransport(async ({ url }) => {
      if (url === '/action-ok') {
        return {
          status: 200,
          data: {
            success: true,
            terminatedCount: 3,
            message: '3 active session(s) terminated',
            data: { extra: true },
          },
        }
      }
      if (url === '/action-fail-202') {
        return {
          status: 202,
          data: {
            success: false,
            error: 'Router busy',
          },
        }
      }
      return {
        status: 200,
        data: {
          success: false,
        },
      }
    })

    const client = createHttpClient({ transport })

    await expect(
      client.requestEnvelope<{
        success: boolean
        terminatedCount: number
        message: string
        data: { extra: boolean }
      }>({
        method: 'POST',
        url: '/action-ok',
        fallbackMessage: 'Action failed',
      })
    ).resolves.toEqual({
      success: true,
      terminatedCount: 3,
      message: '3 active session(s) terminated',
      data: { extra: true },
    })

    await expect(
      client.requestEnvelope({
        method: 'POST',
        url: '/action-fail-202',
        fallbackMessage: 'Action failed',
      })
    ).rejects.toMatchObject({
      status: 202,
      message: 'Router busy',
      payload: { success: false, error: 'Router busy' },
    })

    await expect(
      client.requestEnvelope({
        method: 'POST',
        url: '/action-fail-fallback',
        fallbackMessage: 'Action fallback',
      })
    ).rejects.toMatchObject({
      status: 200,
      message: 'Action fallback',
      payload: { success: false },
    })
  })

  it('normalizes all nine backend error shapes, preserves 429 cooldown payload, and follows the 6-step fallback chain', async () => {
    const cooldownPayload = {
      success: false,
      error: 'Free trial in cooldown',
      inCooldown: true,
      remainingHours: 11,
      remainingMinutes: 30,
      remainingSeconds: 41400,
      cooldownEndsAt: '2026-12-07T12:00:00.000Z',
    }

    const { transport } = createStubTransport(async ({ url }) => {
      switch (url) {
        case '/shape-envelope-error':
          return { status: 400, data: { success: false, error: 'Router not found' } }
        case '/shape-bare-error':
          return { status: 403, data: { error: 'Insufficient permissions' } }
        case '/shape-validator-errors':
          return {
            status: 400,
            data: {
              success: false,
              errors: [{ msg: 'Valid phone number required', param: 'phone' }],
            },
          }
        case '/shape-both-error-and-errors':
          return {
            status: 400,
            data: {
              success: false,
              error: 'At least one Hotspot port must be selected',
              errors: [{ msg: 'Ignored secondary msg' }],
            },
          }
        case '/shape-message-field':
          return { status: 500, data: { message: 'Gateway timeout' } }
        case '/shape-plain-text':
          return {
            status: 429,
            data: 'Too many requests, please try again later.',
          }
        case '/shape-html-404':
          return {
            status: 404,
            data: '<!DOCTYPE html><html lang="en"><body><pre>Cannot GET /api/missing</pre></body></html>',
          }
        case '/shape-cooldown':
          return { status: 429, data: cooldownPayload }
        case '/shape-empty':
          return { status: 502, data: '' }
        case '/shape-network':
          throw new Error('Network Error')
        default:
          return { status: 500, data: null }
      }
    })

    const client = createHttpClient({ transport })

    await expect(
      client.requestObject({ method: 'GET', url: '/shape-envelope-error', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({ status: 400, message: 'Router not found' })

    await expect(
      client.requestObject({ method: 'GET', url: '/shape-bare-error', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({ status: 403, message: 'Insufficient permissions' })

    await expect(
      client.requestObject({ method: 'POST', url: '/shape-validator-errors', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({ status: 400, message: 'Valid phone number required' })

    await expect(
      client.requestObject({ method: 'POST', url: '/shape-both-error-and-errors', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({ status: 400, message: 'At least one Hotspot port must be selected' })

    await expect(
      client.requestObject({ method: 'GET', url: '/shape-message-field', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({ status: 500, message: 'Gateway timeout' })

    await expect(
      client.requestObject({ method: 'POST', url: '/shape-plain-text', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({
      status: 429,
      message: 'Too many requests, please try again later.',
    })

    await expect(
      client.requestObject({ method: 'GET', url: '/shape-html-404', fallbackMessage: 'Endpoint missing' })
    ).rejects.toMatchObject({ status: 404, message: 'Endpoint missing' })

    let cooldownError: unknown
    try {
      await client.requestObject({
        method: 'POST',
        url: '/shape-cooldown',
        fallbackMessage: 'Trial failed',
      })
    } catch (error) {
      cooldownError = error
    }
    expect(isHttpError(cooldownError)).toBe(true)
    expect((cooldownError as HttpError).status).toBe(429)
    expect((cooldownError as HttpError).message).toBe('Free trial in cooldown')
    expect((cooldownError as HttpError).payload).toEqual(cooldownPayload)

    await expect(
      client.requestObject({ method: 'GET', url: '/shape-empty', fallbackMessage: 'Gateway failure' })
    ).rejects.toMatchObject({ status: 502, message: 'Gateway failure' })

    await expect(
      client.requestObject({ method: 'GET', url: '/shape-network', fallbackMessage: 'Fallback' })
    ).rejects.toMatchObject({ status: undefined, message: 'Network Error' })

    expect(
      extractErrorMessage({
        data: '<html><body>502 Bad Gateway</body></html>',
        errorMessage: 'Socket hang up',
        fallbackMessage: 'Fallback',
      })
    ).toBe('Socket hang up')

    expect(getErrorMessage(new HttpError({ status: 400, message: 'Bad input' }), 'Fallback')).toBe(
      'Bad input'
    )
    expect(getErrorMessage(new Error('Boom'), 'Fallback')).toBe('Boom')
    expect(getErrorMessage({ unknown: true }, 'Fallback')).toBe('Fallback')
  })

  it('attaches Bearer token and triggers onUnauthorized only for authenticated requests', async () => {
    const getToken = vi.fn(() => 'jwt-secret-token')
    const onUnauthorized = vi.fn()

    const { transport, requests } = createStubTransport(async ({ url }) => {
      if (url === '/auth/admin/login') {
        return { status: 401, data: { success: false, error: 'Invalid credentials' } }
      }
      if (url === '/admin/protected-expired') {
        return { status: 401, data: { error: 'Access token required' } }
      }
      if (url === '/admin/forbidden') {
        return { status: 403, data: { error: 'Insufficient permissions' } }
      }
      return { status: 200, data: { success: true, data: { ok: true } } }
    })

    const client = createHttpClient({ transport, getToken, onUnauthorized })

    await expect(
      client.requestObject({
        method: 'POST',
        url: '/auth/admin/login',
        data: { email: 'a@b.com', password: 'wrong' },
        authenticated: false,
        fallbackMessage: 'Login failed',
      })
    ).rejects.toMatchObject({
      status: 401,
      message: 'Invalid credentials',
    })

    expect(getToken).not.toHaveBeenCalled()
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(requests[0].headers).toBeUndefined()

    await expect(
      client.requestObject({
        method: 'GET',
        url: '/admin/dashboard',
        authenticated: true,
        headers: { 'X-Custom': '1' },
      })
    ).resolves.toEqual({ ok: true })

    expect(getToken).toHaveBeenCalledTimes(1)
    expect(requests[1].headers).toEqual({
      'X-Custom': '1',
      Authorization: 'Bearer jwt-secret-token',
    })
    expect(onUnauthorized).not.toHaveBeenCalled()

    await expect(
      client.requestObject({
        method: 'GET',
        url: '/admin/forbidden',
        authenticated: true,
      })
    ).rejects.toMatchObject({
      status: 403,
      message: 'Insufficient permissions',
    })
    expect(onUnauthorized).not.toHaveBeenCalled()

    await expect(
      client.requestObject({
        method: 'GET',
        url: '/admin/protected-expired',
        authenticated: true,
      })
    ).rejects.toMatchObject({
      status: 401,
      message: 'Access token required',
    })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })
})
