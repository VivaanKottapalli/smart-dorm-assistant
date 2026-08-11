import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api', () => ({
  apiRequest: vi.fn(),
  getApiErrorMessage: error => error.message
}))

import { apiRequest } from '../api'
import { ShareMonitorModal } from './DeviceSharing'

const overview = {
  members: [
    {
      membership_id: null,
      user_id: 1,
      username: 'Vivaan',
      email: 'vivaan@example.com',
      role: 'owner',
      joined_at: '2026-07-29T12:00:00Z'
    },
    {
      membership_id: 4,
      user_id: 2,
      username: 'Roommate',
      email: 'roommate@example.com',
      role: 'viewer',
      joined_at: '2026-07-29T12:00:00Z'
    }
  ],
  invitations: []
}

describe('ShareMonitorModal', () => {
  beforeEach(() => {
    apiRequest.mockReset()
    apiRequest.mockImplementation((path, options = {}) => {
      if (path.endsWith('/sharing')) return Promise.resolve(overview)
      if (options.method === 'POST') return Promise.resolve({})
      return Promise.resolve(overview)
    })
  })
  afterEach(cleanup)

  it('explains roles and sends an explicit invitation', async () => {
    render(
      <ShareMonitorModal
        device={{ id: 12, name: 'Dorm Monitor' }}
        onClose={vi.fn()}
      />
    )
    expect(await screen.findByText('Vivaan')).toBeTruthy()
    expect(screen.getByText('Roommate')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Recipient email'), {
      target: { value: 'new@example.com' }
    })
    fireEvent.change(screen.getByLabelText('Role'), {
      target: { value: 'manager' }
    })
    expect(screen.getByText(/acknowledge alerts/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))
    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith(
        '/devices/12/invitations',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            email: 'new@example.com',
            role: 'manager'
          })
        })
      )
    })
  })
})
