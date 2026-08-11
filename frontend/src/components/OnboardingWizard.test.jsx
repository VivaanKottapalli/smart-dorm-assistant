import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,qr')
  }
}))

vi.mock('../api', () => ({
  apiRequest: vi.fn(),
  getApiErrorMessage: error => error.message
}))

import { apiRequest } from '../api'
import { DeviceOnboardingWizard } from './OnboardingWizard'

const onboarding = {
  session_id: 'secure-session-id-12345',
  status: 'waiting_for_connection',
  setup_code: 'ABCDE-23456',
  expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  created_at: new Date().toISOString(),
  consumed_at: null,
  first_reading_at: null,
  firmware_version: null,
  hardware_id: null,
  failure_code: null,
  qr_payload: '{"version":1}',
  provisioning_url: 'http://192.168.1.20:8010/device-provisioning/exchange',
  device: {
    id: 12,
    name: 'Dorm Monitor',
    location: 'Room 214',
    status: 'never_connected',
    access_role: 'owner'
  }
}

function renderWizard(props = {}) {
  return render(
    <DeviceOnboardingWizard
      open
      onClose={vi.fn()}
      onSessionCreated={vi.fn()}
      onOpenDashboard={vi.fn()}
      {...props}
    />
  )
}

async function createMonitor() {
  fireEvent.change(screen.getByLabelText('Monitor name'), {
    target: { value: 'Dorm Monitor' }
  })
  fireEvent.change(screen.getByLabelText('Room or location'), {
    target: { value: 'Room 214' }
  })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByText('ABCDE-23456')
}

describe('DeviceOnboardingWizard', () => {
  beforeEach(() => {
    apiRequest.mockReset()
    apiRequest.mockImplementation(path => {
      if (path === '/devices/onboarding') return Promise.resolve(onboarding)
      if (path.includes('/onboarding/status')) return Promise.resolve({
        ...onboarding,
        setup_code: null,
        qr_payload: null
      })
      if (path.includes('/readings/latest')) return Promise.resolve({
        temperature: 72.4,
        humidity: 44
      })
      return Promise.resolve({})
    })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) }
    })
    delete navigator.serial
  })

  afterEach(cleanup)

  it('progresses from create to a temporary-code connect screen', async () => {
    const onSessionCreated = vi.fn()
    renderWizard({ onSessionCreated })
    await createMonitor()

    expect(screen.getByText('Set up over Wi-Fi')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Waiting for monitor' })).toBeTruthy()
    expect(await screen.findByRole('img', {
      name: /temporary Smart Dorm setup session/i
    })).toBeTruthy()
    expect(screen.queryByText(/device api key/i)).toBeNull()
    expect(onSessionCreated).toHaveBeenCalledWith(onboarding)
    expect(apiRequest).toHaveBeenCalledWith('/devices/onboarding', expect.objectContaining({
      method: 'POST'
    }))
  })

  it('copies only the setup code and recovers to the success screen from a live event', async () => {
    const view = renderWizard()
    await createMonitor()
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCDE-23456')
    })

    view.rerender(
      <DeviceOnboardingWizard
        open
        onClose={vi.fn()}
        onSessionCreated={vi.fn()}
        onOpenDashboard={vi.fn()}
        liveUpdate={{
          session_id: onboarding.session_id,
          status: 'connected',
          first_reading_at: new Date().toISOString(),
          firmware_version: '2.1.0'
        }}
      />
    )
    expect(await screen.findByRole('heading', {
      level: 2,
      name: 'Dorm Monitor is online'
    })).toBeTruthy()
    expect(screen.getByText('Your first sensor reading was received successfully.')).toBeTruthy()
  })

  it('shows a clear fallback when Web Serial is unavailable', async () => {
    renderWizard()
    await createMonitor()
    fireEvent.click(screen.getByRole('tab', { name: /Configure over USB/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Detect USB Monitor' }))
    expect(await screen.findByText(/requires Chrome or Edge/i)).toBeTruthy()
    expect(screen.getByText(/Use Wi-Fi setup/i)).toBeTruthy()
  })

  it('reuses one previously paired serial monitor and proceeds to Wi-Fi details', async () => {
    const writer = {
      write: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn()
    }
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '{"type":"smart_dorm","protocol_version":1}\n'
          ),
          done: false
        })
        .mockResolvedValueOnce({ value: undefined, done: true }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn()
    }
    const port = {
      open: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      readable: { getReader: () => reader },
      writable: { getWriter: () => writer }
    }
    const requestPort = vi.fn()
    Object.defineProperty(navigator, 'serial', {
      configurable: true,
      value: {
        getPorts: vi.fn().mockResolvedValue([port]),
        requestPort
      }
    })

    renderWizard()
    await createMonitor()
    fireEvent.click(screen.getByRole('tab', { name: /Configure over USB/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Detect USB Monitor' }))

    expect(await screen.findByText('Monitor detected. Enter its Wi-Fi details.')).toBeTruthy()
    expect(screen.getByLabelText('Wi-Fi network')).toBeTruthy()
    expect(port.open).toHaveBeenCalledWith({ baudRate: 115200 })
    expect(requestPort).not.toHaveBeenCalled()
  })

  it('routes an already-bound ESP32 to its existing monitor instead of hanging', async () => {
    const writer = {
      write: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn()
    }
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '{"type":"smart_dorm","protocol_version":1,"hardware_id":"esp32-BOUND01"}\n'
          ),
          done: false
        })
        .mockResolvedValueOnce({ value: undefined, done: true }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn()
    }
    const port = {
      open: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      readable: { getReader: () => reader },
      writable: { getWriter: () => writer }
    }
    Object.defineProperty(navigator, 'serial', {
      configurable: true,
      value: {
        getPorts: vi.fn().mockResolvedValue([port]),
        requestPort: vi.fn()
      }
    })
    const onOpenDashboard = vi.fn()
    const onClose = vi.fn()

    renderWizard({
      onOpenDashboard,
      onClose,
      existingDevices: [{
        id: 18,
        name: 'Existing Monitor',
        location: 'Room 214',
        hardware_id: 'esp32-BOUND01'
      }]
    })
    await createMonitor()
    fireEvent.click(screen.getByRole('tab', { name: /Configure over USB/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Detect USB Monitor' }))

    expect(await screen.findByText(/already connected as “Existing Monitor”/i)).toBeTruthy()
    expect(screen.queryByLabelText('Wi-Fi network')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open existing monitor' }))

    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith(
        '/devices/12/onboarding/cancel',
        { method: 'POST' }
      )
      expect(onOpenDashboard).toHaveBeenCalledWith(18)
      expect(onClose).toHaveBeenCalled()
    })
  })

  it('explains when an ESP32 belongs to another account', async () => {
    const view = renderWizard()
    await createMonitor()
    view.rerender(
      <DeviceOnboardingWizard
        open
        onClose={vi.fn()}
        onSessionCreated={vi.fn()}
        onOpenDashboard={vi.fn()}
        existingDevices={[]}
        liveUpdate={{
          session_id: onboarding.session_id,
          status: 'failed',
          hardware_id: 'esp32-FOREIGN01',
          failure_code: 'hardware_already_bound'
        }}
      />
    )

    expect(await screen.findByRole('heading', {
      name: 'Monitor belongs to another account'
    })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /Configure over USB/i }))
    expect(screen.getByText('Already linked to another account')).toBeTruthy()
    expect(screen.getByText(/Sign in to its original Smart Dorm account/i)).toBeTruthy()
    expect(screen.queryByLabelText('Wi-Fi network')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Generate new code' })).toBeNull()
  })

  it('recovers a pending server-side session after a page refresh', async () => {
    renderWizard({ resumeDeviceId: 12 })

    expect(await screen.findByRole('heading', {
      name: 'Connect your monitor'
    })).toBeTruthy()
    expect(screen.getByText('Generate a new code')).toBeTruthy()
    expect(screen.queryByText('ABCDE-23456')).toBeNull()
    expect(apiRequest).toHaveBeenCalledWith(
      '/devices/12/onboarding/status',
      expect.objectContaining({ timeout: 6000 })
    )
  })

  it('recovers an expired setup code without reusing it', async () => {
    apiRequest.mockImplementation((path, options = {}) => {
      if (path === '/devices/onboarding') return Promise.resolve(onboarding)
      if (path.endsWith('/regenerate') && options.method === 'POST') {
        return Promise.resolve({
          ...onboarding,
          setup_code: 'FGHJK-67892',
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString()
        })
      }
      if (path.includes('/onboarding/status')) {
        return Promise.resolve({ ...onboarding, setup_code: null, qr_payload: null })
      }
      return Promise.resolve({})
    })
    const view = renderWizard()
    await createMonitor()
    view.rerender(
      <DeviceOnboardingWizard
        open
        onClose={vi.fn()}
        onSessionCreated={vi.fn()}
        onOpenDashboard={vi.fn()}
        liveUpdate={{
          session_id: onboarding.session_id,
          status: 'expired'
        }}
      />
    )
    expect(await screen.findByRole('heading', {
      name: 'Setup code expired'
    })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /Configure over USB/i }))
    expect(screen.getByRole('button', {
      name: 'Generate a new code first'
    }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Generate new code' }))
    fireEvent.click(screen.getByRole('tab', { name: /Set up over Wi-Fi/i }))
    expect(await screen.findByText('FGHJK-67892')).toBeTruthy()
    expect(screen.queryByText('ABCDE-23456')).toBeNull()
  })
})
