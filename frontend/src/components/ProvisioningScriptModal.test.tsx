import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ProvisioningScriptModal from './ProvisioningScriptModal'

describe('ProvisioningScriptModal', () => {
  const mockRouter = {
    id: 'router-123',
    name: 'Mombasa Gateway',
    location: 'Mombasa Port',
  }

  const sampleScript = `/interface wireguard add name=wg-majal listen-port=13231
/interface wireguard peers add interface=wg-majal public-key="testKey"`

  const sampleOneLiner =
    '/tool fetch url="https://api.majal.test/provision/abc123.rsc" dst-path=majal.rsc; /import majal.rsc'

  it('does not render when closed or router is null', () => {
    const { container, rerender } = render(
      <ProvisioningScriptModal
        isOpen={false}
        router={mockRouter}
        script={sampleScript}
        oneLiner=""
        loading={false}
        error={null}
        copiedTarget={null}
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onCopy={vi.fn()}
      />
    )
    expect(container.firstChild).toBeNull()

    rerender(
      <ProvisioningScriptModal
        isOpen={true}
        router={null}
        script=""
        oneLiner=""
        loading={false}
        error={null}
        copiedTarget={null}
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onCopy={vi.fn()}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders loading and error states and wires Retry', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <ProvisioningScriptModal
        isOpen={true}
        router={mockRouter}
        script=""
        oneLiner=""
        loading={true}
        error={null}
        copiedTarget={null}
        onClose={vi.fn()}
        onRetry={onRetry}
        onCopy={vi.fn()}
      />
    )

    expect(screen.getByText(/Mombasa Gateway/i)).toBeInTheDocument()
    expect(screen.getByText(/Loading provisioning script/i)).toBeInTheDocument()

    rerender(
      <ProvisioningScriptModal
        isOpen={true}
        router={mockRouter}
        script=""
        oneLiner=""
        loading={false}
        error="Network timeout"
        copiedTarget={null}
        onClose={vi.fn()}
        onRetry={onRetry}
        onCopy={vi.fn()}
      />
    )

    expect(screen.getByText(/Failed to load provisioning script/i)).toBeInTheDocument()
    expect(screen.getByText('Network timeout')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('renders one-liner and script, wires copy and close callbacks, and reflects copiedTarget', () => {
    const onCopy = vi.fn()
    const onClose = vi.fn()
    const { rerender } = render(
      <ProvisioningScriptModal
        isOpen={true}
        router={mockRouter}
        script={sampleScript}
        oneLiner={sampleOneLiner}
        loading={false}
        error={null}
        copiedTarget={null}
        onClose={onClose}
        onRetry={vi.fn()}
        onCopy={onCopy}
      />
    )

    expect(screen.getByText(/Quick Setup \(1-Line Command\)/i)).toBeInTheDocument()
    expect(screen.getByText(sampleOneLiner)).toBeInTheDocument()
    expect(screen.getByText(/interface wireguard add name=wg-majal/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /copy command/i }))
    fireEvent.click(screen.getByRole('button', { name: /copy script/i }))
    fireEvent.click(screen.getByRole('button', { name: /copy to clipboard/i }))
    expect(onCopy).toHaveBeenNthCalledWith(1, 'command')
    expect(onCopy).toHaveBeenNthCalledWith(2, 'script')
    expect(onCopy).toHaveBeenNthCalledWith(3, 'script')

    fireEvent.click(screen.getAllByRole('button', { name: /close/i })[0])
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(
      <ProvisioningScriptModal
        isOpen={true}
        router={mockRouter}
        script={sampleScript}
        oneLiner=""
        loading={false}
        error={null}
        copiedTarget="script"
        onClose={onClose}
        onRetry={vi.fn()}
        onCopy={onCopy}
      />
    )

    expect(screen.queryByText(/Quick Setup \(1-Line Command\)/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /copied!/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /copied to clipboard/i })).toBeInTheDocument()
  })
})
