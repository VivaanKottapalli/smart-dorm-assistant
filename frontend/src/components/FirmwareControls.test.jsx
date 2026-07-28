import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api', () => ({
  apiRequest: vi.fn(),
  getApiErrorMessage: error => error.message
}))

import { apiRequest } from '../api'
import { FirmwareControls } from './FirmwareControls'


const device = {
  id: 7,
  name: 'Dorm monitor',
  hardware_model: 'esp32-generic',
  is_enabled: true
}

const release = {
  id: 2,
  version: '2.1.0',
  release_notes: 'Safer buffering and OTA.',
  hardware_model: 'esp32-generic'
}

function status(overrides = {}) {
  return {
    device_id: 7,
    hardware_model: 'esp32-generic',
    installed_version: '2.0.0',
    latest_release: release,
    update_available: true,
    update: null,
    ...overrides
  }
}

function update(state, overrides = {}) {
  return {
    id: 9,
    device_id: 7,
    release,
    state,
    progress_percent: null,
    failure_code: null,
    status_message: null,
    installed_version: null,
    requested_at: '2026-07-28T12:00:00Z',
    ...overrides
  }
}

describe('FirmwareControls', () => {
  beforeEach(() => apiRequest.mockReset())
  afterEach(cleanup)

  it('renders loading and update-available states', async () => {
    apiRequest.mockResolvedValue(status())
    render(<FirmwareControls device={device} />)
    expect(screen.getByText('FIRMWARE CONTROL')).toBeTruthy()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Update to 2.1.0' })).toBeTruthy()
    })
    expect(screen.getByText('Safer buffering and OTA.')).toBeTruthy()
  })

  it('renders an unavailable state with retry', async () => {
    render(
      <FirmwareControls
        device={device}
        initialError="Firmware service unavailable"
      />
    )
    expect(screen.getByText('Status unavailable')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it.each([
    [
      'DOWNLOADING',
      { progress_percent: 25 },
      'Downloading verified release'
    ],
    [
      'SUCCESS',
      { progress_percent: 100, installed_version: '2.1.0' },
      'Update installed successfully'
    ],
    [
      'FAILED',
      {
        failure_code: 'CHECKSUM_MISMATCH',
        status_message: 'Existing firmware remains active.'
      },
      'CHECKSUM_MISMATCH'
    ]
  ])('renders the %s state', async (stateName, overrides, expected) => {
    apiRequest.mockResolvedValue(status())
    render(
      <FirmwareControls
        device={device}
        liveUpdate={update(stateName, overrides)}
      />
    )
    if (stateName === 'FAILED') {
      expect(await screen.findByText(/CHECKSUM_MISMATCH/)).toBeTruthy()
    } else {
      expect(await screen.findByText(expected)).toBeTruthy()
    }
  })
})
