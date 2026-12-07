import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'

const CopyInlineButton: React.FC<{ value: string }> = ({ value }) => {
  const [copied, setCopied] = useState(false)
  const handleCopy = () => {
    navigator.clipboard?.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Copy value"
      className="inline-flex items-center gap-1 px-2 py-1 rounded-badge bg-admin-control border border-admin-border text-[11px] font-mono text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors shrink-0"
    >
      {copied ? <Check className="w-3 h-3 text-admin-accent" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

export default CopyInlineButton
