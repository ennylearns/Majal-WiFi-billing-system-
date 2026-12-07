import { describe, expect, it, vi } from 'vitest'
import { createHttpClient } from '../http'
import { createHttpOperatorSettingsTransport } from './httpTransport'

describe('createHttpOperatorSettingsTransport', () => {
  it('calls /admin/settings endpoints with auth token', async () => {
    const requests: Array<{ method: string; url: string; data?: unknown; headers?: Record<string, string> }> = []
    const client = createHttpClient({
      getToken: () => 'tok-123',
      transport: vi.fn(async (req) => {
        requests.push({
          method: req.method,
          url: req.url,
          data: req.data,
          headers: req.headers,
        })
        if (req.url === '/admin/settings/logo') {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                logoUrl: 'https://cdn.example.com/logo.png',
                operator: {
                  id: 'op-1',
                  name: 'Alpha',
                  slug: 'alpha',
                  supportPhone: null,
                  logoUrl: 'https://cdn.example.com/logo.png',
                  freeTrialEnabled: true,
                  freeTrialDurationMinutes: 10,
                },
              },
            },
          }
        }
        return {
          status: 200,
          data: {
            success: true,
            data: {
              id: 'op-1',
              name: 'Alpha',
              slug: 'alpha',
              supportPhone: null,
              logoUrl: null,
              freeTrialEnabled: true,
              freeTrialDurationMinutes: 10,
            },
          },
        }
      }),
    })

    const transport = createHttpOperatorSettingsTransport(client)
    const settings = await transport.getSettings()
    expect(settings.slug).toBe('alpha')
    expect(requests[0].headers?.Authorization).toBe('Bearer tok-123')

    await transport.updateSettings({ name: 'Alpha 2', freeTrialDurationMinutes: 15 })
    expect(requests[1].method).toBe('PUT')
    expect(requests[1].data).toEqual({ name: 'Alpha 2', freeTrialDurationMinutes: 15 })

    const logoResult = await transport.uploadLogo({
      dataUrl: 'data:image/png;base64,AAA=',
      filename: 'logo.png',
    })
    expect(logoResult.logoUrl).toBe('https://cdn.example.com/logo.png')
    expect(requests[2].method).toBe('POST')
    expect(requests[2].url).toBe('/admin/settings/logo')
  })
})
