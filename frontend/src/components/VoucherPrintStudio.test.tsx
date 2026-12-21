import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import VoucherQrModal from './VoucherQrModal'
import VoucherPrintStudioModal from './VoucherPrintStudioModal'
import { buildVoucherQrUrl } from './voucherQrUrl'
import type { Voucher } from '../types'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const sampleVouchers: Voucher[] = [
  {
    id: 'v-1',
    operatorId: 'op-1',
    batchId: 'batch-1',
    planId: 'plan-1',
    routerId: 'router-1',
    code: 'AB23',
    status: 'UNUSED',
    effectiveStatus: 'UNUSED',
    expiresAt: null,
    redeemedAt: null,
    sessionId: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    plan: {
      id: 'plan-1',
      name: '24h Pass',
      price: 500,
      duration: 24,
      dataLimit: 'Unlimited',
      speedLimit: '10Mbps',
    },
    router: {
      id: 'router-1',
      name: 'Lobby Router',
      location: 'Ground Floor',
    },
  },
  {
    id: 'v-2',
    operatorId: 'op-1',
    batchId: 'batch-1',
    planId: 'plan-1',
    routerId: 'router-1',
    code: 'CD45',
    status: 'UNUSED',
    effectiveStatus: 'UNUSED',
    expiresAt: null,
    redeemedAt: null,
    sessionId: null,
    createdAt: '2026-12-20T10:01:00.000Z',
    plan: {
      id: 'plan-1',
      name: '24h Pass',
      price: 500,
      duration: 24,
      dataLimit: 'Unlimited',
      speedLimit: '10Mbps',
    },
    router: {
      id: 'router-1',
      name: 'Lobby Router',
      location: 'Ground Floor',
    },
  },
]

describe('VoucherQrModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('builds QR URL with operator slug, routerId, and voucher code', () => {
    expect(
      buildVoucherQrUrl({
        origin: 'https://wifi.majal.ng',
        operatorSlug: 'campus-wifi',
        routerId: 'router-1',
        code: 'AB23',
      })
    ).toBe('https://wifi.majal.ng/p/campus-wifi?routerId=router-1&voucher=AB23')
  })

  it('renders operator name, voucher code, plan, QR SVG, and copies link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const onClose = vi.fn()

    render(
      <VoucherQrModal
        voucher={sampleVouchers[0]}
        operatorName="Campus WiFi"
        operatorSlug="campus-wifi"
        origin="https://wifi.majal.ng"
        onClose={onClose}
      />
    )

    const expectedUrl =
      'https://wifi.majal.ng/p/campus-wifi?routerId=router-1&voucher=AB23'

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Campus WiFi')).toBeInTheDocument()
    expect(screen.getByText('AB23')).toBeInTheDocument()
    expect(screen.getByText(/24h Pass/i)).toBeInTheDocument()
    expect(screen.getByText(/₦500/)).toBeInTheDocument()
    expect(screen.getByText(expectedUrl)).toBeInTheDocument()

    const qrContainer = screen.getByTestId('voucher-qr-svg')
    expect(qrContainer.querySelector('svg')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /copy link/i }))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expectedUrl)
      expect(toast.success).toHaveBeenCalled()
    })
  })
})

describe('VoucherPrintStudioModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('switches between Cards, Strips, and Code sheet layouts, columns, and toggles, and invokes window.print', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {})
    const onClose = vi.fn()

    render(
      <VoucherPrintStudioModal
        vouchers={sampleVouchers}
        operatorName="Campus WiFi"
        operatorSlug="campus-wifi"
        origin="https://wifi.majal.ng"
        onClose={onClose}
      />
    )

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    const sheet = screen.getByTestId('print-studio-sheet')
    expect(sheet).toHaveAttribute('data-layout', 'cards')
    expect(sheet).toHaveAttribute('data-columns', '3')
    expect(screen.getByText('AB23')).toBeInTheDocument()
    expect(screen.getByText('CD45')).toBeInTheDocument()
    expect(screen.getAllByTestId('print-voucher-qr')).toHaveLength(2)
    expect(screen.getAllByText('₦500')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: /^4 cols$/i }))
    expect(sheet).toHaveAttribute('data-columns', '4')

    fireEvent.click(screen.getByRole('button', { name: /^2 cols$/i }))
    expect(sheet).toHaveAttribute('data-columns', '2')

    const qrToggle = screen.getByLabelText(/show qr codes/i) as HTMLInputElement
    expect(qrToggle.checked).toBe(true)
    fireEvent.click(qrToggle)
    expect(screen.queryAllByTestId('print-voucher-qr')).toHaveLength(0)

    const priceToggle = screen.getByLabelText(/show price/i) as HTMLInputElement
    expect(priceToggle.checked).toBe(true)
    fireEvent.click(priceToggle)
    expect(screen.queryByText('₦500')).not.toBeInTheDocument()

    fireEvent.click(priceToggle)
    fireEvent.click(qrToggle)
    expect(screen.getAllByTestId('print-voucher-qr')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: /^strips$/i }))
    expect(sheet).toHaveAttribute('data-layout', 'strips')
    expect(sheet).toHaveAttribute('data-columns', '1')
    expect(screen.queryByRole('button', { name: /^2 cols$/i })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/show qr codes/i)).toBeInTheDocument()
    expect(screen.getAllByTestId('print-voucher-qr')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: /^code sheet$/i }))
    expect(sheet).toHaveAttribute('data-layout', 'sheet')
    expect(screen.getByRole('button', { name: /^3 cols$/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/show qr codes/i)).not.toBeInTheDocument()
    expect(screen.queryAllByTestId('print-voucher-qr')).toHaveLength(0)
    expect(screen.getByText('AB23')).toBeInTheDocument()
    expect(screen.getByText('CD45')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^print$/i }))
    expect(printSpy).toHaveBeenCalledTimes(1)

    printSpy.mockRestore()
  })
})

