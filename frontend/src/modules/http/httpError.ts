export interface HttpErrorOptions {
  message: string
  status?: number
  payload?: unknown
}

export interface ExtractErrorMessageInput {
  data?: unknown
  errorMessage?: string
  fallbackMessage?: string
}

const DEFAULT_FALLBACK_MESSAGE = 'Request failed'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function isHtmlBody(text: string): boolean {
  return /^\s*<(?:!doctype\b|[a-z][a-z0-9]*[\s>])/i.test(text)
}

export function extractErrorMessage(input: ExtractErrorMessageInput): string {
  const { data, errorMessage, fallbackMessage } = input

  if (isRecord(data)) {
    const record = data as {
      error?: unknown
      errors?: unknown
      message?: unknown
    }

    const directError = readNonEmptyString(record.error)
    if (directError) {
      return directError
    }

    if (Array.isArray(record.errors) && record.errors.length > 0) {
      const firstError = record.errors[0]
      if (isRecord(firstError)) {
        const validatorMessage = readNonEmptyString(firstError.msg)
        if (validatorMessage) {
          return validatorMessage
        }
      }
    }

    const recordMessage = readNonEmptyString(record.message)
    if (recordMessage) {
      return recordMessage
    }
  }

  if (typeof data === 'string') {
    const plainText = readNonEmptyString(data)
    if (plainText && !isHtmlBody(plainText)) {
      return plainText
    }
  }

  const normalizedErrorMessage = readNonEmptyString(errorMessage)
  if (normalizedErrorMessage) {
    return normalizedErrorMessage
  }

  return readNonEmptyString(fallbackMessage) ?? DEFAULT_FALLBACK_MESSAGE
}

export class HttpError extends Error {
  readonly status?: number
  readonly payload?: unknown

  constructor(options: HttpErrorOptions) {
    super(options.message)
    this.name = 'HttpError'
    this.status = options.status
    this.payload = options.payload
    Object.setPrototypeOf(this, HttpError.prototype)
  }
}

export function isHttpError(error: unknown): error is HttpError {
  return error instanceof HttpError
}

export function getErrorMessage(
  error: unknown,
  fallbackMessage: string = DEFAULT_FALLBACK_MESSAGE
): string {
  if (isHttpError(error)) {
    return readNonEmptyString(error.message) ?? fallbackMessage
  }
  if (error instanceof Error) {
    return readNonEmptyString(error.message) ?? fallbackMessage
  }
  const plainText = readNonEmptyString(error)
  if (plainText && !isHtmlBody(plainText)) {
    return plainText
  }
  return readNonEmptyString(fallbackMessage) ?? DEFAULT_FALLBACK_MESSAGE
}
