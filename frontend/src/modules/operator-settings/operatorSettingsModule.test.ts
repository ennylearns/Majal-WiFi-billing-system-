import { describe, expect, it, vi } from 'vitest'
import { createOperatorSettingsModule } from './operatorSettingsModule'
import type {
  OperatorSettings,
  OperatorSettingsNotice,
  OperatorSettingsTransport,
} from './types'

function makeSettings(overrides?: Partial<OperatorSettings>): OperatorSettings {
  return {
    id: 'op-1',
    name: 'Alpha WiFi',
    slug: 'alpha-wifi',
    supportPhone: '+2348011111111',
    logoUrl: null,
    freeTrialEnabled: true,
    freeTrialDurationMinutes: 10,
    ...overrides,
  }
}

describe('operatorSettingsModule', () => {
  it('loads and updates operator settings', async () => {
    const initial = makeSettings()
    const updated = makeSettings({
      name: 'Alpha Fiber',
      supportPhone: '+2348099999999',
      freeTrialEnabled: false,
      freeTrialDurationMinutes: 20,
    })

    const transport: OperatorSettingsTransport = {
      getSettings: vi.fn().mockResolvedValue(initial),
      updateSettings: vi.fn().mockResolvedValue(updated),
      uploadLogo: vi.fn(),
    }
    const notices: OperatorSettingsNotice[] = []

    const mod = createOperatorSettingsModule({
      transport,
      notifier: (n) => notices.push(n),
    })

    expect(mod.getSnapshot().loading).toBe(true)
    await mod.load()
    expect(mod.getSnapshot().loading).toBe(false)
    expect(mod.getSnapshot().settings).toEqual(initial)

    await mod.updateSettings({
      name: 'Alpha Fiber',
      supportPhone: '+2348099999999',
      freeTrialEnabled: false,
      freeTrialDurationMinutes: 20,
    })

    expect(mod.getSnapshot().settings).toEqual(updated)
    expect(notices[notices.length - 1]).toEqual({ level: 'success', message: 'Settings saved' })
  })

  it('validates logo MIME type and 1MB limit before calling transport', async () => {
    const transport: OperatorSettingsTransport = {
      getSettings: vi.fn().mockResolvedValue(makeSettings()),
      updateSettings: vi.fn(),
      uploadLogo: vi.fn(),
    }
    const notices: OperatorSettingsNotice[] = []
    const mod = createOperatorSettingsModule({
      transport,
      notifier: (n) => notices.push(n),
      readFileAsDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,AAAA'),
    })

    const badTypeFile = new File(['gif'], 'bad.gif', { type: 'image/gif' })
    const res1 = await mod.uploadLogoFile(badTypeFile)
    expect(res1).toBeNull()
    expect(mod.getSnapshot().logoError).toMatch(/unsupported logo format/i)
    expect(transport.uploadLogo).not.toHaveBeenCalled()

    const oversized = new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', {
      type: 'image/png',
    })
    const res2 = await mod.uploadLogoFile(oversized)
    expect(res2).toBeNull()
    expect(mod.getSnapshot().logoError).toMatch(/1mb/i)
    expect(transport.uploadLogo).not.toHaveBeenCalled()
  })

  it('uploads valid logo and updates settings logoUrl', async () => {
    const initial = makeSettings()
    const withLogo = makeSettings({ logoUrl: 'https://cdn.example.com/logo.png' })
    const transport: OperatorSettingsTransport = {
      getSettings: vi.fn().mockResolvedValue(initial),
      updateSettings: vi.fn(),
      uploadLogo: vi.fn().mockResolvedValue({
        logoUrl: 'https://cdn.example.com/logo.png',
        operator: withLogo,
      }),
    }
    const notices: OperatorSettingsNotice[] = []
    const mod = createOperatorSettingsModule({
      transport,
      notifier: (n) => notices.push(n),
      readFileAsDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,iVBORw0KGgo='),
    })

    await mod.load()
    const validFile = new File(['png-bytes'], 'logo.png', { type: 'image/png' })
    const url = await mod.uploadLogoFile(validFile)

    expect(url).toBe('https://cdn.example.com/logo.png')
    expect(mod.getSnapshot().settings?.logoUrl).toBe('https://cdn.example.com/logo.png')
    expect(mod.getSnapshot().logoError).toBeNull()
    expect(transport.uploadLogo).toHaveBeenCalledWith({
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      filename: 'logo.png',
    })
  })
})
