import { describe, expect, it } from 'vitest'

import { ApiError, getApiErrorMessage } from './api'

describe('API error copy', () => {
  it('turns structured validation details into an actionable field message', () => {
    const error = new ApiError('The request contains invalid data.', {
      code: 'validation_error',
      status: 422,
      details: [{
        location: ['body', 'password'],
        message: 'Value error, Password must be at most 72 UTF-8 bytes'
      }]
    })

    expect(getApiErrorMessage(error)).toBe(
      'Password: Password must be at most 72 UTF-8 bytes.'
    )
  })

  it('distinguishes network and authorization failures', () => {
    expect(getApiErrorMessage(new ApiError('', { code: 'network' }))).toContain(
      'API is offline'
    )
    expect(getApiErrorMessage(new ApiError('', {
      code: 'device_forbidden'
    }))).toBe('This device belongs to a different account.')
  })
})
