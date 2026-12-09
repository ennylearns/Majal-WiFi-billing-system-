export function resolveWebhookUrl(rawPath: string, apiBaseUrl?: string): string {
  if (/^https?:\/\//i.test(rawPath)) {
    return rawPath
  }
  const configuredApiBase =
    apiBaseUrl ??
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? String(import.meta.env.VITE_API_URL)
      : '')
  const trimmedApiBase = configuredApiBase.trim()
  if (trimmedApiBase && /^https?:\/\//i.test(trimmedApiBase)) {
    try {
      const origin = new URL(trimmedApiBase).origin
      const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
      return `${origin}${normalizedPath}`
    } catch {
      return rawPath
    }
  }
  return rawPath
}
