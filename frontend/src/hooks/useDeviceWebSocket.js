import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest, API_BASE_URL } from '../api'


export const LIVE_RECONCILIATION_INTERVAL = 90_000
export const FALLBACK_POLL_INTERVAL = 7_500
const BACKOFF_DELAYS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000]
const STABLE_CONNECTION_MS = 5_000
const RECENT_READING_ID_LIMIT = 512


export function pollingIntervalForConnection(connectionStatus) {
  return connectionStatus === 'live'
    ? LIVE_RECONCILIATION_INTERVAL
    : FALLBACK_POLL_INTERVAL
}


function websocketUrl(deviceId) {
  const url = new URL(API_BASE_URL)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = `${url.pathname.replace(/\/$/, '')}/ws/devices/${deviceId}`
  url.search = ''
  return url.toString()
}


function retryDelay(attempt) {
  const base = BACKOFF_DELAYS[Math.min(attempt, BACKOFF_DELAYS.length - 1)]
  const jitter = base * (Math.random() * 0.3 - 0.15)
  return Math.max(250, Math.round(base + jitter))
}


export function useDeviceWebSocket({
  deviceId,
  enabled,
  onReading,
  onDeviceStatus,
  onAlert,
  onFirmwareUpdate,
  onOnboarding,
  onUnauthorized
}) {
  const [connectionStatus, setConnectionStatus] = useState('idle')
  const [latestMessage, setLatestMessage] = useState(null)
  const [reconnectAttempt, setReconnectAttempt] = useState(0)
  const startRef = useRef(null)
  const stopRef = useRef(null)
  const callbacksRef = useRef({
    onReading,
    onDeviceStatus,
    onAlert,
    onFirmwareUpdate,
    onOnboarding,
    onUnauthorized
  })

  useEffect(() => {
    callbacksRef.current = {
      onReading,
      onDeviceStatus,
      onAlert,
      onFirmwareUpdate,
      onOnboarding,
      onUnauthorized
    }
  }, [
    onReading,
    onDeviceStatus,
    onAlert,
    onFirmwareUpdate,
    onOnboarding,
    onUnauthorized
  ])

  const connect = useCallback(() => {
    startRef.current?.()
  }, [])

  const disconnect = useCallback(() => {
    stopRef.current?.(true)
  }, [])

  useEffect(() => {
    const canConnect = Boolean(enabled && deviceId)
    let active = canConnect
    let intentionalDisconnect = false
    let socket = null
    let retryTimer = null
    let stableTimer = null
    let generation = 0
    let attempt = 0
    const seenReadingIds = new Set()

    const clearTimers = () => {
      if (retryTimer) window.clearTimeout(retryTimer)
      if (stableTimer) window.clearTimeout(stableTimer)
      retryTimer = null
      stableTimer = null
    }

    const stop = (intentional = false) => {
      generation += 1
      active = false
      intentionalDisconnect = intentional
      clearTimers()
      if (socket) {
        socket.onopen = null
        socket.onmessage = null
        socket.onerror = null
        socket.onclose = null
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close(1000, 'Client disconnected')
        }
      }
      socket = null
      if (intentional) setConnectionStatus('disconnected')
    }

    const scheduleReconnect = currentGeneration => {
      if (!active || intentionalDisconnect || currentGeneration !== generation) return
      attempt += 1
      setReconnectAttempt(attempt)
      setConnectionStatus('reconnecting')
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        open()
      }, retryDelay(attempt - 1))
    }

    const open = async () => {
      if (!active || intentionalDisconnect || socket) return
      const currentGeneration = ++generation
      setConnectionStatus(attempt ? 'reconnecting' : 'connecting')
      try {
        const response = await apiRequest(`/devices/${deviceId}/ws-ticket`, {
          method: 'POST'
        })
        if (!active || currentGeneration !== generation) return

        socket = new WebSocket(
          websocketUrl(deviceId),
          ['smart-dorm-ticket', response.ticket]
        )
        const currentSocket = socket

        currentSocket.onopen = () => {
          if (!active || currentGeneration !== generation) {
            currentSocket.close(1000, 'Superseded connection')
            return
          }
          setConnectionStatus('live')
          stableTimer = window.setTimeout(() => {
            if (active && currentSocket === socket) {
              attempt = 0
              setReconnectAttempt(0)
            }
          }, STABLE_CONNECTION_MS)
        }

        currentSocket.onmessage = event => {
          if (!active || currentGeneration !== generation || currentSocket !== socket) return
          let message
          try {
            message = JSON.parse(event.data)
          } catch {
            return
          }
          if (!message || typeof message.type !== 'string') return
          setLatestMessage(message)

          if (message.type === 'heartbeat') {
            if (currentSocket.readyState === WebSocket.OPEN) {
              currentSocket.send(JSON.stringify({ type: 'pong' }))
            }
            return
          }

          if (
            message.type === 'sensor_reading' &&
            String(message.device_id) === String(deviceId) &&
            message.reading &&
            Number.isFinite(Number(message.reading.id))
          ) {
            const readingId = String(message.reading.id)
            if (seenReadingIds.has(readingId)) return
            seenReadingIds.add(readingId)
            if (seenReadingIds.size > RECENT_READING_ID_LIMIT) {
              seenReadingIds.delete(seenReadingIds.values().next().value)
            }
            callbacksRef.current.onReading?.(message.reading, message.device_id)
            return
          }

          if (message.type === 'device_status') {
            callbacksRef.current.onDeviceStatus?.(message, deviceId)
            return
          }

          if (
            ['alert_new', 'alert_update', 'alert_resolved', 'alert_acknowledged']
              .includes(message.type) &&
            message.alert
          ) {
            callbacksRef.current.onAlert?.(message, deviceId)
            return
          }

          if (message.type === 'firmware_update' && message.update) {
            callbacksRef.current.onFirmwareUpdate?.(message.update, deviceId)
            return
          }

          if (
            message.type.startsWith('onboarding.') &&
            message.onboarding
          ) {
            callbacksRef.current.onOnboarding?.(message.onboarding, deviceId)
          }
        }

        currentSocket.onerror = () => {
          // onclose owns reconnection so browsers cannot schedule it twice.
        }

        currentSocket.onclose = event => {
          if (currentSocket !== socket) return
          socket = null
          if (stableTimer) window.clearTimeout(stableTimer)
          stableTimer = null
          if (!active || intentionalDisconnect || currentGeneration !== generation) return
          if ([4401, 4403, 4404].includes(event.code)) {
            setConnectionStatus('unauthorized')
            if (event.code === 4401) callbacksRef.current.onUnauthorized?.()
            return
          }
          scheduleReconnect(currentGeneration)
        }
      } catch (error) {
        if (!active || currentGeneration !== generation) return
        if ([401, 403, 404].includes(error.status)) {
          setConnectionStatus('unauthorized')
          if (error.status === 401) callbacksRef.current.onUnauthorized?.()
          return
        }
        scheduleReconnect(currentGeneration)
      }
    }

    startRef.current = () => {
      if (!canConnect) return
      active = true
      intentionalDisconnect = false
      if (active && !socket && !retryTimer) open()
    }
    stopRef.current = stop

    if (active) {
      open()
    } else {
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        if (!active) {
          setConnectionStatus('idle')
          setReconnectAttempt(0)
          setLatestMessage(null)
        }
      }, 0)
    }

    return () => {
      stop(false)
      startRef.current = null
      stopRef.current = null
    }
  }, [deviceId, enabled])

  return {
    connectionStatus,
    latestMessage,
    reconnectAttempt,
    connect,
    disconnect
  }
}
