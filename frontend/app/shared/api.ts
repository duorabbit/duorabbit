import createClient from 'openapi-fetch'
import type { components, paths } from '~/contract.gen'

type Kind =
  | 'network'
  | 'offline'
  | 'timeout'
  | 'unauthorized'
  | 'forbidden'
  | 'validation'
  | 'rate-limit'
  | 'server'
  | 'unknown'
type Code = components['schemas']['Error']['code']

export class ApiError extends Error {
  constructor(
    readonly kind: Kind,
    readonly status?: number,
    readonly code?: Code,
    readonly retryAfter?: string,
  ) {
    super(kind)
  }
}

export function retryAfterMs(value: string | undefined) {
  if (!value) return 0
  if (/^\d+$/.test(value)) return Number(value) * 1000
  // Date.parse also accepts non-HTTP dates and normalizes invalid calendar days.
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toUTCString() === value
    ? Math.max(0, date.getTime() - Date.now())
    : 0
}

// Never copy arbitrary response text into an error.
const codes = {
  route_not_found: true,
  cross_origin: true,
  invalid_request: true,
  request_too_large: true,
  unauthenticated: true,
  invalid_credentials: true,
  wrong_password: true,
  too_many_attempts: true,
  already_set_up: true,
  project_not_found: true,
  picture_not_found: true,
  invalid_email: true,
  invalid_password: true,
  same_password: true,
  weak_password: true,
  invalid_name: true,
  invalid_description: true,
  invalid_time_zone: true,
  invalid_domain: true,
  too_many_domains: true,
  invalid_picture: true,
  invalid_period: true,
  invalid_event: true,
  domain_not_allowed: true,
  events_overloaded: true,
  internal_error: true,
} satisfies Record<Code, true>

function errorCode(body: unknown) {
  if (
    body &&
    typeof body === 'object' &&
    'code' in body &&
    typeof body.code === 'string' &&
    Object.hasOwn(codes, body.code)
  )
    return body.code as Code
  return undefined
}

function httpKind(status: number): Kind {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 400 || status === 422) return 'validation'
  if (status === 429) return 'rate-limit'
  if (status >= 500) return 'server'
  return 'unknown'
}

let session: { signal: AbortSignal; expired: () => void } | undefined

export function bindSession(signal: AbortSignal, expired: () => void) {
  session = { signal, expired }
}

const client = createClient<paths>({ mode: 'same-origin' })
client.use({
  async onResponse({ response, request, schemaPath }) {
    if (
      response.status === 401 &&
      !request.signal.aborted &&
      !['/api/login', '/api/setup', '/api/me', '/api/version'].includes(schemaPath)
    )
      session?.expired()
    if (response.ok) return
    const body: unknown = await response.json().catch(() => undefined)
    throw new ApiError(
      httpKind(response.status),
      response.status,
      errorCode(body),
      response.headers.get('Retry-After') ?? undefined,
    )
  },
  onError() {
    return new ApiError(navigator.onLine ? 'network' : 'offline')
  },
})

function checkCancellation(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
}

export async function request<T>(
  signal: AbortSignal,
  send: (api: typeof client, signal: AbortSignal) => Promise<T>,
  timeoutMs = 15000,
): Promise<T> {
  if (session) signal = AbortSignal.any([signal, session.signal])
  checkCancellation(signal)
  if (!navigator.onLine) throw new ApiError('offline')
  const timeout = new AbortController()
  const attempt = AbortSignal.any([signal, timeout.signal])
  const timer = window.setTimeout(() => {
    timeout.abort()
  }, timeoutMs)
  try {
    const result = await send(client, attempt)
    attempt.throwIfAborted()
    return result
  } catch (error) {
    checkCancellation(signal)
    if (timeout.signal.aborted) throw new ApiError('timeout')
    if (error instanceof ApiError) throw error
    throw new ApiError(error instanceof TypeError ? 'network' : 'unknown')
  } finally {
    window.clearTimeout(timer)
  }
}

export function requestErrorKey(error: unknown) {
  if (error instanceof ApiError) {
    if (error.kind === 'timeout') return 'errors.timeout' as const
    if (error.kind === 'forbidden') return 'errors.forbidden' as const
    if (error.kind === 'network') return 'errors.connection' as const
  }
  if (!navigator.onLine || (error instanceof ApiError && error.kind === 'offline'))
    return 'errors.offline' as const
  return 'errors.server' as const
}
