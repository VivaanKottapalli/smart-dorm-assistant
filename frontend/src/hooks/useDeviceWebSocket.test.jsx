import { StrictMode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api', () => ({
  API_BASE_URL: 'http://127.0.0.1:8010',
  apiRequest: vi.fn()
}))

import { apiRequest } from '../api'
import {
  FALLBACK_POLL_INTERVAL,
  LIVE_RECONCILIATION_INTERVAL,
  pollingIntervalForConnection,
  useDeviceWebSocket
} from './useDeviceWebSocket'


class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances = []

  constructor(url, protocols) {
    this.url = url
    this.protocols = protocols
    this.readyState = FakeWebSocket.CONNECTING
    this.sent = []
    this.closeCalls = []
    FakeWebSocket.instances.push(this)
  }

  send(value) {
    this.sent.push(value)
  }

  close(code = 1000, reason = '') {
    this.readyState = FakeWebSocket.CLOSED
    this.closeCalls.push({ code, reason })
    this.onclose?.({ code, reason })
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  message(payload) {
    this.onmessage?.({
      data: typeof payload === 'string' ? payload : JSON.stringify(payload)
    })
  }

  fail(code = 1006) {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason: 'network interruption' })
  }
}


describe('useDeviceWebSocket', () => {
  beforeEach(() => {
    FakeWebSocket.instances = []
    globalThis.WebSocket = FakeWebSocket
    apiRequest.mockReset()
    apiRequest.mockResolvedValue({ ticket: 'short-lived-ticket' })
  })

  it('opens one socket in Strict Mode and disconnects when authentication ends', async () => {
    const wrapper = ({ children }) => <StrictMode>{children}</StrictMode>
    const { result, rerender } = renderHook(
      ({ enabled }) => useDeviceWebSocket({ deviceId: 12, enabled }),
      { initialProps: { enabled: true }, wrapper }
    )

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    expect(FakeWebSocket.instances[0].url).not.toContain('ticket')
    expect(FakeWebSocket.instances[0].protocols).toEqual([
      'smart-dorm-ticket',
      'short-lived-ticket'
    ])
    act(() => FakeWebSocket.instances[0].open())
    expect(result.current.connectionStatus).toBe('live')

    rerender({ enabled: false })
    await waitFor(() => expect(result.current.connectionStatus).toBe('idle'))
    expect(FakeWebSocket.instances[0].closeCalls).toHaveLength(1)
  })

  it('deduplicates readings, ignores malformed data, and answers heartbeats', async () => {
    const onReading = vi.fn()
    const { result } = renderHook(() => useDeviceWebSocket({
      deviceId: 12,
      enabled: true,
      onReading
    }))
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket = FakeWebSocket.instances[0]
    act(() => socket.open())

    act(() => {
      socket.message('not-json')
      socket.message({
        type: 'sensor_reading',
        device_id: 12,
        reading: { id: 91, temperature: 72, timestamp: '2026-07-28T01:00:00Z' }
      })
      socket.message({
        type: 'sensor_reading',
        device_id: 12,
        reading: { id: 91, temperature: 72, timestamp: '2026-07-28T01:00:00Z' }
      })
      socket.message({ type: 'heartbeat' })
    })

    expect(onReading).toHaveBeenCalledTimes(1)
    expect(JSON.parse(socket.sent[0])).toEqual({ type: 'pong' })
    expect(result.current.latestMessage.type).toBe('heartbeat')
  })

  it('closes the old socket and ignores late messages when devices change', async () => {
    const onReading = vi.fn()
    const { rerender } = renderHook(
      ({ deviceId }) => useDeviceWebSocket({
        deviceId,
        enabled: true,
        onReading
      }),
      { initialProps: { deviceId: 10 } }
    )
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const oldSocket = FakeWebSocket.instances[0]
    act(() => oldSocket.open())

    rerender({ deviceId: 20 })
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2))
    expect(oldSocket.closeCalls).toHaveLength(1)
    const newSocket = FakeWebSocket.instances[1]
    act(() => {
      oldSocket.message({
        type: 'sensor_reading',
        device_id: 10,
        reading: { id: 1 }
      })
      newSocket.open()
      newSocket.message({
        type: 'sensor_reading',
        device_id: 20,
        reading: { id: 2 }
      })
    })
    expect(onReading).toHaveBeenCalledOnce()
    expect(onReading).toHaveBeenCalledWith({ id: 2 }, 20)
  })

  it('shows reconnecting and selects the correct polling strategy', async () => {
    const { result } = renderHook(() => useDeviceWebSocket({
      deviceId: 12,
      enabled: true
    }))
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket = FakeWebSocket.instances[0]
    act(() => {
      socket.open()
      socket.fail()
    })
    expect(result.current.connectionStatus).toBe('reconnecting')
    expect(result.current.reconnectAttempt).toBe(1)
    expect(pollingIntervalForConnection('reconnecting')).toBe(
      FALLBACK_POLL_INTERVAL
    )
    expect(pollingIntervalForConnection('live')).toBe(
      LIVE_RECONCILIATION_INTERVAL
    )
  })

  it('delivers owner-authorized onboarding events', async () => {
    const onOnboarding = vi.fn()
    renderHook(() => useDeviceWebSocket({
      deviceId: 12,
      enabled: true,
      onOnboarding
    }))
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket = FakeWebSocket.instances[0]
    act(() => {
      socket.open()
      socket.message({
        type: 'onboarding.connected',
        device_id: 12,
        onboarding: {
          session_id: 'setup-session',
          status: 'connected'
        }
      })
    })
    expect(onOnboarding).toHaveBeenCalledWith(
      { session_id: 'setup-session', status: 'connected' },
      12
    )
  })
})
