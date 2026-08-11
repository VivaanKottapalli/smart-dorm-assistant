export const TOKEN_KEY = 'smartDormAccessToken'
export const USER_KEY = 'smartDormUser'
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8010'

export class ApiError extends Error {
  constructor(message, {
    status = 0,
    code = 'http_error',
    details = null,
    retryable = false
  } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.retryable = retryable
  }
}

let unauthorizedHandler = null

export function onUnauthorized(handler) {
  unauthorizedHandler = handler
}

function errorCodeForStatus(status) {
  if (status === 401) return 'session_expired'
  if (status === 403) return 'permission_denied'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 422) return 'validation_error'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'server_error'
  return 'http_error'
}

function messageFromPayload(data, status) {
  if (typeof data?.error?.message === 'string') return data.error.message
  if (typeof data?.detail === 'string') return data.detail
  if (Array.isArray(data?.detail)) {
    return data.detail
      .map(item => item?.msg)
      .filter(Boolean)
      .join(' ') || 'The submitted data is invalid.'
  }
  if (typeof data === 'string' && data.trim()) return data
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return 'You do not have permission to access this device.'
  if (status === 404) return 'The requested device could not be found.'
  if (status === 422) return 'The request contains invalid data.'
  if (status === 429) return 'Too many requests. Please wait and try again.'
  if (status >= 500) return 'The backend encountered an unexpected error.'
  return `Request failed with status ${status}.`
}

export function getApiErrorMessage(error) {
  if (!(error instanceof ApiError)) {
    return 'Something unexpected happened. Please try again.'
  }
  if (error.code === 'validation_error' && Array.isArray(error.details)) {
    const first = error.details[0]
    const field = first?.location?.at(-1)
    const message = first?.message?.replace(/^Value error,\s*/i, '')
    if (field && message) {
      const label = String(field)
        .replaceAll('_', ' ')
        .replace(/^\w/, character => character.toUpperCase())
      return `${label}: ${message.replace(/[.!?]+$/, '')}.`
    }
  }

  const messages = {
    network: 'The Smart Dorm API is offline. Start FastAPI, then retry.',
    timeout: 'The Smart Dorm API took too long to respond. Please retry.',
    session_expired: 'Your session expired. Please sign in again.',
    invalid_token: 'Your session expired. Please sign in again.',
    permission_denied: 'This device belongs to a different account.',
    device_forbidden: 'This device belongs to a different account.',
    not_found: 'The selected device no longer exists.',
    device_not_found: 'The selected device no longer exists.',
    device_disabled: 'This device is disabled. Re-enable it before sending readings.',
    device_role_forbidden: 'Your sharing role does not allow this action.',
    invalid_setup_code: 'This setup code expired or is no longer available. Generate a new code.',
    setup_attempts_exceeded: 'Too many setup attempts. Generate a new setup code.',
    monitor_already_provisioned: 'This monitor is already assigned. Reset or transfer it before trying again.',
    invitation_already_pending: 'An invitation is already pending for that email address.',
    member_already_exists: 'That person already has access to this monitor.',
    invitation_not_available: 'This invitation expired or is no longer available.',
    validation_error: 'Check the highlighted values and try again.',
    account_conflict: 'That email address or username is already registered.',
    device_conflict: 'The device could not be saved because of a conflict.',
    invalid_time_range: 'Choose a valid start and end time.',
    not_ready: 'The Smart Dorm database is temporarily unavailable.',
    rate_limited: 'Too many requests. Wait a moment, then retry.',
    aborted: ''
  }
  return messages[error.code] ?? error.message
}

export async function apiRequest(path, options = {}) {
  const {
    timeout = 10000,
    auth = true,
    signal: outerSignal,
    headers,
    ...fetchOptions
  } = options
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  const abort = () => controller.abort()
  const hasOuterSignal =
    outerSignal &&
    typeof outerSignal.addEventListener === 'function' &&
    typeof outerSignal.removeEventListener === 'function'
  if (hasOuterSignal) {
    outerSignal.addEventListener('abort', abort, { once: true })
  }

  try {
    const token = localStorage.getItem(TOKEN_KEY)
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      signal: controller.signal,
      credentials: 'include',
      headers: {
        ...(fetchOptions.body ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      }
    })
    const text = await response.text()
    let data = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }
    if (!response.ok) {
      if (response.status === 401 && auth) unauthorizedHandler?.()
      const code = data?.error?.code?.toLowerCase() || errorCodeForStatus(response.status)
      throw new ApiError(
        messageFromPayload(data, response.status),
        {
          status: response.status,
          code,
          details: data?.error?.details ?? data?.detail ?? null,
          retryable: response.status === 429 || response.status >= 500
        }
      )
    }
    return data
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (hasOuterSignal && outerSignal.aborted) {
      throw new ApiError('Request cancelled.', { code: 'aborted' })
    }
    if (error.name === 'AbortError') {
      throw new ApiError('The backend took too long to respond.', { code: 'timeout' })
    }
    throw new ApiError(
      'The Smart Dorm API is unavailable.',
      { code: 'network', retryable: true }
    )
  } finally {
    clearTimeout(timer)
    if (hasOuterSignal) outerSignal.removeEventListener('abort', abort)
  }
}
