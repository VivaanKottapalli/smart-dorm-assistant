import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { AnimatePresence, motion } from 'framer-motion'
import { apiRequest, getApiErrorMessage } from '../api'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { MOTION } from '../motion/tokens'
import { ModalFrame } from './DeviceOnboarding'

const STATUS_ORDER = [
  'waiting_for_connection',
  'wifi_connecting',
  'wifi_connected',
  'exchanging_code',
  'authenticated',
  'waiting_for_first_reading',
  'connected'
]

const STATUS_LABELS = {
  waiting_for_connection: 'Waiting for monitor',
  wifi_connecting: 'Connecting to Wi-Fi',
  wifi_connected: 'Wi-Fi connected',
  exchanging_code: 'Verifying monitor',
  authenticated: 'Monitor authenticated',
  waiting_for_first_reading: 'Waiting for first reading',
  connected: 'First reading received',
  expired: 'Setup code expired',
  failed: 'Setup needs attention',
  cancelled: 'Setup cancelled'
}

const SERIAL_PROGRESS = {
  credentials_received: 'Configuration received',
  wifi_connecting: 'Connecting to Wi-Fi',
  wifi_connected: 'Wi-Fi connected',
  exchanging_code: 'Verifying monitor',
  authenticated: 'Monitor authenticated',
  first_reading_sent: 'First reading sent',
  failed: 'Setup failed'
}

function secondsUntil(value) {
  if (!value) return 0
  return Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 1000))
}

function formatCountdown(seconds) {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function statusIndex(status) {
  if (status === 'connected') return STATUS_ORDER.length - 1
  return STATUS_ORDER.indexOf(status)
}

function ProgressTimeline({ status }) {
  const currentIndex = statusIndex(status)
  const steps = [
    ['waiting_for_connection', 'Waiting for monitor'],
    ['wifi_connecting', 'Connecting to Wi-Fi'],
    ['exchanging_code', 'Verifying monitor'],
    ['authenticated', 'Monitor authenticated'],
    ['waiting_for_first_reading', 'Waiting for first reading'],
    ['connected', 'Connected']
  ]

  return (
    <ol className="onboarding-timeline" aria-label="Monitor setup progress">
      {steps.map(([key, label]) => {
        const index = statusIndex(key)
        const complete = currentIndex >= index && currentIndex >= 0
        const current = status === key || (
          key === 'exchanging_code' && status === 'wifi_connected'
        )
        return (
          <li
            key={key}
            className={`${complete ? 'is-complete' : ''} ${current ? 'is-current' : ''}`}
            aria-current={current ? 'step' : undefined}
          >
            <i aria-hidden="true">{complete ? '✓' : ''}</i>
            <span>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Stepper({ step }) {
  return (
    <nav className="onboarding-stepper" aria-label="Device setup steps">
      {['Create', 'Connect', 'Confirm'].map((label, index) => {
        const number = index + 1
        return (
          <div
            key={label}
            className={`${step === number ? 'is-current' : ''} ${step > number ? 'is-complete' : ''}`}
            aria-current={step === number ? 'step' : undefined}
          >
            <span>{step > number ? '✓' : number}</span>
            <strong>{label}</strong>
          </div>
        )
      })}
    </nav>
  )
}

export function DeviceOnboardingWizard({
  open,
  onClose,
  onSessionCreated,
  onOpenDashboard,
  liveUpdate,
  resumeDeviceId,
  existingDevices = []
}) {
  const reducedMotion = useReducedMotion()
  const [step, setStep] = useState(1)
  const [form, setForm] = useState({
    name: '',
    location: '',
    reporting_interval_seconds: 5,
    description: ''
  })
  const [session, setSession] = useState(null)
  const [latestReading, setLatestReading] = useState(null)
  const [method, setMethod] = useState('wifi')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copyState, setCopyState] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [countdown, setCountdown] = useState(0)
  const [showTroubleshooting, setShowTroubleshooting] = useState(false)
  const [connectionTest, setConnectionTest] = useState(null)
  const [serialState, setSerialState] = useState('idle')
  const [serialMessage, setSerialMessage] = useState('')
  const [serialForm, setSerialForm] = useState({ ssid: '', password: '' })
  const [detectedHardwareId, setDetectedHardwareId] = useState('')
  const portRef = useRef(null)
  const readerRef = useRef(null)
  const writerRef = useRef(null)
  const serialReadActiveRef = useRef(false)
  const serialBufferRef = useRef('')
  const handshakeTimerRef = useRef(null)
  const serialHardwareIdRef = useRef('')

  const reset = useCallback(() => {
    setStep(1)
    setForm({
      name: '',
      location: '',
      reporting_interval_seconds: 5,
      description: ''
    })
    setSession(null)
    setLatestReading(null)
    setMethod('wifi')
    setSaving(false)
    setError('')
    setCopyState('')
    setQrDataUrl('')
    setCountdown(0)
    setShowTroubleshooting(false)
    setConnectionTest(null)
    setSerialState('idle')
    setSerialMessage('')
    setSerialForm({ ssid: '', password: '' })
    setDetectedHardwareId('')
    serialHardwareIdRef.current = ''
  }, [])

  const disconnectSerial = useCallback(async () => {
    serialReadActiveRef.current = false
    if (handshakeTimerRef.current) window.clearTimeout(handshakeTimerRef.current)
    handshakeTimerRef.current = null
    try {
      await readerRef.current?.cancel()
    } catch {
      // A disconnected cable rejects cancellation; cleanup still continues.
    }
    try {
      readerRef.current?.releaseLock()
    } catch {
      // Lock may already have been released by the read loop.
    }
    try {
      writerRef.current?.releaseLock()
    } catch {
      // Lock may already have been released by a browser disconnect.
    }
    readerRef.current = null
    writerRef.current = null
    try {
      await portRef.current?.close()
    } catch {
      // The operating system may have closed the port first.
    }
    portRef.current = null
  }, [])

  useEffect(() => {
    if (open) return undefined
    disconnectSerial().finally(reset)
    return undefined
  }, [disconnectSerial, open, reset])

  useEffect(() => {
    if (!open || session || !liveUpdate?.device?.id || !liveUpdate.setup_code) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      setSession(liveUpdate)
      setStep(liveUpdate.status === 'connected' ? 3 : 2)
      setCountdown(secondsUntil(liveUpdate.expires_at))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [liveUpdate, open, session])

  useEffect(() => {
    if (!open || !resumeDeviceId || session) return undefined
    const controller = new AbortController()
    apiRequest(`/devices/${resumeDeviceId}/onboarding/status`, {
      signal: controller.signal,
      timeout: 6000
    })
      .then(status => {
        setSession(status)
        setStep(status.status === 'connected' ? 3 : 2)
        setCountdown(secondsUntil(status.expires_at))
      })
      .catch(resumeError => {
        if (resumeError.code !== 'aborted') {
          setError(getApiErrorMessage(resumeError))
        }
      })
    return () => controller.abort()
  }, [open, resumeDeviceId, session])

  useEffect(() => () => {
    disconnectSerial()
  }, [disconnectSerial])

  useEffect(() => {
    if (!session?.expires_at) return undefined
    const update = () => setCountdown(secondsUntil(session.expires_at))
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [session?.expires_at])

  useEffect(() => {
    if (!session?.qr_payload) return undefined
    let active = true
    QRCode.toDataURL(session.qr_payload, {
      width: 256,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0a1020', light: '#ffffff' }
    })
      .then(url => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {
        if (active) setQrDataUrl('')
      })
    return () => {
      active = false
    }
  }, [session?.qr_payload])

  useEffect(() => {
    if (step !== 2) return undefined
    const timer = window.setTimeout(() => setShowTroubleshooting(true), 30_000)
    return () => window.clearTimeout(timer)
  }, [step, session?.session_id])

  const mergeStatus = useCallback(update => {
    if (!update) return
    setSession(current => {
      if (!current) return current
      const incomingId = update.session_id || update.onboarding?.session_id
      if (incomingId && incomingId !== current.session_id) return current
      const data = update.onboarding || update
      return {
        ...current,
        ...data,
        device: data.device || current.device,
        setup_code: data.setup_code ?? current.setup_code,
        qr_payload: data.qr_payload ?? current.qr_payload
      }
    })
    const status = update.status || update.onboarding?.status
    if (status === 'connected') {
      setShowTroubleshooting(false)
      setStep(3)
    }
  }, [])

  useEffect(() => {
    if (!liveUpdate) return undefined
    const timer = window.setTimeout(() => mergeStatus(liveUpdate), 0)
    return () => window.clearTimeout(timer)
  }, [liveUpdate, mergeStatus])

  useEffect(() => {
    if (!open || !session?.device?.id || step !== 2) return undefined
    if (['connected', 'cancelled'].includes(session.status)) return undefined
    const controller = new AbortController()
    const poll = async () => {
      try {
        const status = await apiRequest(
          `/devices/${session.device.id}/onboarding/status`,
          { signal: controller.signal, timeout: 6000 }
        )
        mergeStatus(status)
      } catch (pollError) {
        if (!['aborted', 'timeout', 'network'].includes(pollError.code)) {
          setError(getApiErrorMessage(pollError))
        }
      }
    }
    const timer = window.setInterval(poll, 3000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [mergeStatus, open, session?.device?.id, session?.status, step])

  useEffect(() => {
    if (step !== 3 || !session?.device?.id) return undefined
    const controller = new AbortController()
    apiRequest(`/devices/${session.device.id}/readings/latest`, {
      signal: controller.signal
    })
      .then(setLatestReading)
      .catch(() => setLatestReading(null))
    return () => controller.abort()
  }, [session?.device?.id, step])

  const activeHardwareId = detectedHardwareId || session?.hardware_id || ''
  const existingMonitor = activeHardwareId
    ? existingDevices.find(device => (
        device.hardware_id === activeHardwareId &&
        device.id !== session?.device?.id
      ))
    : null
  const ownershipConflict = (
    session?.failure_code === 'hardware_already_bound' && !existingMonitor
  )
  const currentStatusLabel = existingMonitor
    ? 'Monitor already connected'
    : ownershipConflict
      ? 'Monitor belongs to another account'
    : STATUS_LABELS[session?.status] || 'Preparing setup'
  const serialSupported = typeof navigator !== 'undefined' && 'serial' in navigator
  const setupCodeReady = Boolean(
    session?.setup_code &&
    countdown > 0 &&
    !['expired', 'cancelled'].includes(session?.status)
  )

  const createMonitor = async event => {
    event.preventDefault()
    if (!form.name.trim() || !form.location.trim()) {
      setError('Enter a monitor name and room or location.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const created = await apiRequest('/devices/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          name: form.name.trim(),
          location: form.location.trim(),
          description: form.description.trim(),
          device_type: 'ESP32'
        })
      })
      setSession(created)
      setQrDataUrl('')
      setCountdown(secondsUntil(created.expires_at))
      setStep(2)
      await onSessionCreated?.(created)
    } catch (createError) {
      setError(getApiErrorMessage(createError))
    } finally {
      setSaving(false)
    }
  }

  const regenerate = async restart => {
    if (!session?.device?.id) return
    setSaving(true)
    setError('')
    setConnectionTest(null)
    try {
      await disconnectSerial()
      const updated = await apiRequest(
        `/devices/${session.device.id}/onboarding/${restart ? 'restart' : 'regenerate'}`,
        { method: 'POST' }
      )
      setSession(updated)
      setQrDataUrl('')
      setCountdown(secondsUntil(updated.expires_at))
      setCopyState('')
      setShowTroubleshooting(false)
      setSerialState('idle')
      setSerialMessage('')
    } catch (regenerateError) {
      setError(getApiErrorMessage(regenerateError))
    } finally {
      setSaving(false)
    }
  }

  const testConnection = async () => {
    if (!session?.device?.id) return
    setSaving(true)
    setError('')
    try {
      const result = await apiRequest(
        `/devices/${session.device.id}/onboarding/test`,
        { method: 'POST' }
      )
      setConnectionTest(result)
      if (result.status === 'connected') setStep(3)
    } catch (testError) {
      setError(getApiErrorMessage(testError))
    } finally {
      setSaving(false)
    }
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(session.setup_code)
      setCopyState('Setup code copied.')
    } catch {
      setCopyState('Copy failed. Select the code and copy it manually.')
    }
  }

  const sendSerial = useCallback(async payload => {
    if (!writerRef.current) throw new Error('USB monitor is not connected.')
    const encoded = new TextEncoder().encode(`${JSON.stringify(payload)}\n`)
    await writerRef.current.write(encoded)
  }, [])

  const handleSerialLine = useCallback(message => {
    if (!message || typeof message.type !== 'string') return
    if (
      message.type === 'smart_dorm' &&
      Number(message.protocol_version) === 1
    ) {
      if (handshakeTimerRef.current) window.clearTimeout(handshakeTimerRef.current)
      const hardwareId = String(message.hardware_id || '')
      serialHardwareIdRef.current = hardwareId
      setDetectedHardwareId(hardwareId)
      const boundMonitor = existingDevices.find(device => (
        hardwareId &&
        device.hardware_id === hardwareId &&
        device.id !== session?.device?.id
      ))
      if (boundMonitor) {
        setSerialState('already-connected')
        setSerialMessage(
          `This ESP32 is already connected as “${boundMonitor.name}”. Open that monitor instead of creating a duplicate.`
        )
        return
      }
      setSerialState('detected')
      setSerialMessage('Monitor detected. Enter its Wi-Fi details.')
      return
    }
    if (message.type === 'progress' && SERIAL_PROGRESS[message.status]) {
      const boundMonitor = existingDevices.find(device => (
        serialHardwareIdRef.current &&
        device.hardware_id === serialHardwareIdRef.current &&
        device.id !== session?.device?.id
      ))
      if (boundMonitor) {
        setSerialState('already-connected')
        setSerialMessage(
          `This ESP32 is already connected as “${boundMonitor.name}”. Open that monitor instead of creating a duplicate.`
        )
        return
      }
      setSerialState(message.status === 'failed' ? 'error' : 'configuring')
      setSerialMessage(
        message.status === 'failed'
          ? 'The monitor could not finish setup. Check Wi-Fi and retry.'
          : SERIAL_PROGRESS[message.status]
      )
    }
  }, [existingDevices, session?.device?.id])

  const readSerial = useCallback(async port => {
    readerRef.current = port.readable.getReader()
    serialReadActiveRef.current = true
    const decoder = new TextDecoder()
    try {
      while (serialReadActiveRef.current) {
        const { value, done } = await readerRef.current.read()
        if (done) break
        serialBufferRef.current += decoder.decode(value, { stream: true })
        const lines = serialBufferRef.current.split('\n')
        serialBufferRef.current = lines.pop() || ''
        for (const line of lines) {
          try {
            handleSerialLine(JSON.parse(line.trim()))
          } catch {
            // Ignore malformed or unrelated serial output.
          }
        }
      }
    } catch {
      if (serialReadActiveRef.current) {
        setSerialState('disconnected')
        setSerialMessage('USB cable disconnected. Reconnect it and retry.')
      }
    } finally {
      try {
        readerRef.current?.releaseLock()
      } catch {
        // The browser may release the reader during disconnect.
      }
      readerRef.current = null
    }
  }, [handleSerialLine])

  const detectSerialMonitor = async () => {
    if (!serialSupported) {
      setSerialState('unsupported')
      setSerialMessage('Web Serial requires Chrome or Edge on a desktop computer.')
      return
    }
    if (!setupCodeReady) {
      setSerialState('error')
      setSerialMessage('Generate a new setup code before connecting over USB.')
      return
    }
    setSerialState('connecting')
    setSerialMessage(
      'Choose the CP2102 row, then press Connect. “Paired” means permission is remembered, not that the port is open.'
    )
    setError('')
    try {
      const authorizedPorts = typeof navigator.serial.getPorts === 'function'
        ? await navigator.serial.getPorts()
        : []
      const port = authorizedPorts.length === 1
        ? authorizedPorts[0]
        : await navigator.serial.requestPort()
      await port.open({ baudRate: 115200 })
      portRef.current = port
      writerRef.current = port.writable.getWriter()
      readSerial(port)
      await sendSerial({ type: 'hello', protocol_version: 1 })
      handshakeTimerRef.current = window.setTimeout(() => {
        setSerialState(current => {
          if (current === 'connecting') {
            setSerialMessage('No Smart Dorm response was detected. Confirm the firmware and port.')
            return 'error'
          }
          return current
        })
      }, 8000)
    } catch (serialError) {
      await disconnectSerial()
      setSerialState('error')
      setSerialMessage(
        serialError?.name === 'NotFoundError'
          ? 'No serial device was selected.'
          : 'The USB monitor could not be opened. Cancel any open port chooser, close Arduino Serial Monitor, unplug and reconnect the cable, then retry.'
      )
    }
  }

  const configureOverSerial = async event => {
    event.preventDefault()
    if (!serialForm.ssid.trim() || !session?.setup_code) {
      setSerialMessage('Enter the Wi-Fi network name before continuing.')
      return
    }
    setSerialState('configuring')
    setSerialMessage('Sending configuration to the monitor…')
    try {
      await sendSerial({
        type: 'configure',
        protocol_version: 1,
        wifi_ssid: serialForm.ssid.trim(),
        wifi_password: serialForm.password,
        setup_code: session.setup_code,
        provisioning_url: session.provisioning_url
      })
    } catch {
      setSerialState('disconnected')
      setSerialMessage('USB connection was lost. Reconnect the monitor and retry.')
    }
  }

  const dismissWizard = async () => {
    if (saving) return
    await disconnectSerial()
    onClose()
  }

  const openExistingMonitor = async () => {
    if (!existingMonitor || saving) return
    setSaving(true)
    setError('')
    try {
      if (session?.device?.id && session.status !== 'cancelled') {
        await apiRequest(
          `/devices/${session.device.id}/onboarding/cancel`,
          { method: 'POST' }
        )
      }
      await disconnectSerial()
      onOpenDashboard?.(existingMonitor.id)
      onClose()
    } catch (openError) {
      setError(getApiErrorMessage(openError))
    } finally {
      setSaving(false)
    }
  }

  const cancelSetup = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      if (session?.device?.id && session.status !== 'cancelled') {
        await apiRequest(
          `/devices/${session.device.id}/onboarding/cancel`,
          { method: 'POST' }
        )
      }
      await disconnectSerial()
      onClose()
    } catch (cancelError) {
      setError(getApiErrorMessage(cancelError))
    } finally {
      setSaving(false)
    }
  }

  const title = step === 1
    ? 'Add a Smart Dorm monitor'
    : step === 2
      ? 'Connect your monitor'
      : `${session?.device?.name || 'Dorm Monitor'} is online`

  return (
    <ModalFrame
      open={open}
      onClose={dismissWizard}
      eyebrow="MONITOR SETUP"
      title={title}
      description="Three guided steps. No firmware editing or permanent key copying."
      dismissible={!saving}
      size="wide"
    >
      <div className="onboarding-wizard">
        <Stepper step={step} />

        <AnimatePresence initial={false}>
        {step === 1 && (
          <motion.form
            className="onboarding-create"
            onSubmit={createMonitor}
            key="create"
            initial={reducedMotion ? false : { opacity: 0, x: -18, filter: 'blur(4px)' }}
            animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
            exit={reducedMotion ? undefined : { opacity: 0, x: -12, filter: 'blur(3px)' }}
            transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
          >
            <div className="onboarding-form-grid">
              <label>
                <span>Monitor name</span>
                <input
                  value={form.name}
                  onChange={event => setForm(current => ({ ...current, name: event.target.value }))}
                  placeholder="Dorm Monitor"
                  maxLength={100}
                  required
                  autoComplete="off"
                />
              </label>
              <label>
                <span>Room or location</span>
                <input
                  value={form.location}
                  onChange={event => setForm(current => ({ ...current, location: event.target.value }))}
                  placeholder="Room 214"
                  maxLength={200}
                  required
                  autoComplete="off"
                />
              </label>
              <label>
                <span>Reporting interval</span>
                <select
                  value={form.reporting_interval_seconds}
                  onChange={event => setForm(current => ({
                    ...current,
                    reporting_interval_seconds: Number(event.target.value)
                  }))}
                >
                  <option value={5}>Every 5 seconds</option>
                  <option value={15}>Every 15 seconds</option>
                  <option value={30}>Every 30 seconds</option>
                  <option value={60}>Every minute</option>
                </select>
              </label>
              <label className="onboarding-description-field">
                <span>Description <small>Optional</small></span>
                <textarea
                  value={form.description}
                  onChange={event => setForm(current => ({ ...current, description: event.target.value }))}
                  placeholder="Desk-side environmental monitor"
                  maxLength={500}
                  rows={3}
                />
              </label>
            </div>
            {error && <div className="device-modal__error" role="alert">{error}</div>}
            <footer className="device-modal__actions">
              <button type="button" className="device-secondary-action" onClick={dismissWizard}>
                Cancel
              </button>
              <button type="submit" className="device-primary-action" disabled={saving}>
                {saving ? 'Creating monitor…' : 'Continue'}
              </button>
            </footer>
          </motion.form>
        )}

        {step === 2 && session && (
          <motion.div
            className="onboarding-connect"
            aria-live="polite"
            key="connect"
            initial={reducedMotion ? false : { opacity: 0, x: 18, filter: 'blur(4px)' }}
            animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
            exit={reducedMotion ? undefined : { opacity: 0, x: -12, filter: 'blur(3px)' }}
            transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
          >
            <div className="onboarding-methods" role="tablist" aria-label="Setup method">
              <button
                type="button"
                role="tab"
                aria-selected={method === 'wifi'}
                className={method === 'wifi' ? 'is-active' : ''}
                onClick={() => setMethod('wifi')}
              >
                <strong>Set up over Wi-Fi</strong>
                <span>Recommended · works with phones</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={method === 'usb'}
                className={method === 'usb' ? 'is-active' : ''}
                onClick={() => setMethod('usb')}
              >
                <strong>Configure over USB</strong>
                <span>Chrome or Edge desktop</span>
              </button>
            </div>

            <div className="onboarding-connect-grid">
              <section className="onboarding-setup-card">
                <AnimatePresence initial={false}>
                {method === 'wifi' ? (
                  <motion.div
                    className="onboarding-method-panel"
                    key="wifi"
                    initial={reducedMotion ? false : { opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
                    transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast, ease: MOTION.ease }}
                  >
                    <div className="onboarding-code-layout">
                      <div className="onboarding-qr">
                        {qrDataUrl
                          ? <img src={qrDataUrl} alt="QR code containing the temporary Smart Dorm setup session" />
                          : <span aria-label="Generating setup QR code">SD</span>}
                      </div>
                      <div className="onboarding-code">
                        <span>ONE-TIME SETUP CODE</span>
                        <strong>{session.setup_code || 'Generate a new code'}</strong>
                        <button
                          type="button"
                          onClick={copyCode}
                          disabled={!session.setup_code}
                        >
                          Copy code
                        </button>
                        <small className={countdown < 60 ? 'is-expiring' : ''}>
                          Expires in {formatCountdown(countdown)}
                        </small>
                        <span className="sr-only" role="status">{copyState}</span>
                      </div>
                    </div>
                    <ol className="onboarding-instructions">
                      <li>Power on the ESP32 monitor.</li>
                      <li>Join the Wi-Fi network named <strong>SmartDorm-XXXX</strong>.</li>
                      <li>Open <strong>192.168.4.1</strong> if the setup page does not appear.</li>
                      <li>Choose your dorm Wi-Fi and enter the temporary code above.</li>
                    </ol>
                  </motion.div>
                ) : (
                  <motion.div
                    className="onboarding-usb onboarding-method-panel"
                    key="usb"
                    initial={reducedMotion ? false : { opacity: 0, x: 12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, x: -10 }}
                    transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast, ease: MOTION.ease }}
                  >
                    <div className={`onboarding-usb-status is-${
                      existingMonitor
                        ? 'already-connected'
                        : ownershipConflict
                          ? 'account-conflict'
                          : serialState
                    }`}>
                      <i aria-hidden="true">USB</i>
                      <div>
                        <strong>{
                          existingMonitor
                            ? 'Already connected'
                            : ownershipConflict
                              ? 'Already linked to another account'
                            : serialState === 'detected' || serialState === 'configuring'
                            ? 'Monitor detected'
                            : serialState === 'unsupported'
                              ? 'Browser not supported'
                              : 'Connect your monitor'
                        }</strong>
                        <span>{
                          existingMonitor
                            ? `This ESP32 is already connected as “${existingMonitor.name}”. Its OLED readings are being uploaded to that monitor.`
                            : ownershipConflict
                              ? 'This ESP32 is already connected to another Smart Dorm account.'
                            : serialMessage ||
                          (setupCodeReady
                            ? 'Click Detect. If a chooser appears, select CP2102 and then press Connect.'
                            : 'Generate a new setup code before connecting the USB monitor.')
                        }</span>
                      </div>
                    </div>
                    {existingMonitor && (
                      <div className="onboarding-existing-monitor" role="status">
                        <div>
                          <strong>{existingMonitor.name}</strong>
                          <span>{existingMonitor.location || 'Existing Smart Dorm monitor'}</span>
                        </div>
                        <button
                          type="button"
                          className="device-primary-action"
                          onClick={openExistingMonitor}
                          disabled={saving}
                        >
                          {saving ? 'Opening…' : 'Open existing monitor'}
                        </button>
                      </div>
                    )}
                    {ownershipConflict && (
                      <div className="onboarding-account-conflict" role="alert">
                        <div>
                          <strong>Use the account that owns this monitor</strong>
                          <span>
                            Sign in to its original Smart Dorm account, or have that owner share the monitor with this account.
                          </span>
                        </div>
                        <button
                          type="button"
                          className="device-secondary-action"
                          onClick={cancelSetup}
                          disabled={saving}
                        >
                          {saving ? 'Cancelling…' : 'Cancel this setup'}
                        </button>
                      </div>
                    )}
                    {!existingMonitor && !ownershipConflict && !['detected', 'configuring'].includes(serialState) && (
                      <button
                        type="button"
                        className="device-primary-action"
                        onClick={detectSerialMonitor}
                        disabled={!setupCodeReady || saving}
                      >
                        {setupCodeReady ? 'Detect USB Monitor' : 'Generate a new code first'}
                      </button>
                    )}
                    {!existingMonitor && !ownershipConflict && ['detected', 'configuring'].includes(serialState) && (
                      <form onSubmit={configureOverSerial}>
                        <label>
                          <span>Wi-Fi network</span>
                          <input
                            value={serialForm.ssid}
                            onChange={event => setSerialForm(current => ({ ...current, ssid: event.target.value }))}
                            required
                            autoComplete="off"
                          />
                        </label>
                        <label>
                          <span>Wi-Fi password</span>
                          <input
                            type="password"
                            value={serialForm.password}
                            onChange={event => setSerialForm(current => ({ ...current, password: event.target.value }))}
                            autoComplete="new-password"
                          />
                        </label>
                        <button type="submit" className="device-primary-action">
                          Send configuration
                        </button>
                      </form>
                    )}
                    {!serialSupported && (
                      <p>Use Wi-Fi setup, or open this page in Chrome or Edge on desktop.</p>
                    )}
                  </motion.div>
                )}
                </AnimatePresence>

                {!ownershipConflict && (
                  <div className="onboarding-setup-actions">
                    <button type="button" onClick={() => regenerate(false)} disabled={saving}>
                      Generate new code
                    </button>
                    <button type="button" onClick={() => regenerate(true)} disabled={saving}>
                      Restart setup
                    </button>
                    <button type="button" onClick={testConnection} disabled={saving}>
                      Test connection
                    </button>
                  </div>
                )}
                {connectionTest && (
                  <div className="onboarding-test-result" role="status">
                    <strong>{connectionTest.monitor_authenticated
                      ? 'Monitor authenticated'
                      : 'Smart Dorm service reachable'}</strong>
                    <span>{connectionTest.first_reading_received
                      ? 'The first reading has arrived.'
                      : 'Still waiting for the physical monitor.'}</span>
                  </div>
                )}
              </section>

              <aside className="onboarding-progress-card">
                <span className="onboarding-live-label"><i /> LIVE SETUP</span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.h3
                    key={currentStatusLabel}
                    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, y: -5 }}
                    transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast, ease: MOTION.ease }}
                  >
                    {currentStatusLabel}
                  </motion.h3>
                </AnimatePresence>
                <ProgressTimeline status={session.status} />
                {showTroubleshooting && session.status !== 'connected' && (
                  <details open className="onboarding-troubleshooting">
                    <summary>Setup taking longer than expected?</summary>
                    <ul>
                      <li>Confirm the ESP32 is powered and SmartDorm-XXXX is visible.</li>
                      <li>Move closer, reopen 192.168.4.1, or restart the monitor.</li>
                      <li>Regenerate the setup code if it expired.</li>
                      <li>Use USB setup if the captive portal cannot open.</li>
                    </ul>
                  </details>
                )}
              </aside>
            </div>
            {error && <div className="device-modal__error" role="alert">{error}</div>}
            <footer className="device-modal__actions onboarding-connect-footer">
              <button type="button" className="device-secondary-action" onClick={cancelSetup}>
                Cancel setup
              </button>
              {session.status === 'connected' && (
                <button type="button" className="device-primary-action" onClick={() => setStep(3)}>
                  Continue
                </button>
              )}
            </footer>
          </motion.div>
        )}

        {step === 3 && session && (
          <motion.section
            className="onboarding-confirm"
            aria-live="polite"
            key="confirm"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.985, filter: 'blur(5px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.99 }}
            transition={{ duration: reducedMotion ? 0 : MOTION.duration.standard, ease: MOTION.ease }}
          >
            <div className="onboarding-success-mark" aria-hidden="true">✓</div>
            <p className="eyebrow">SETUP COMPLETE</p>
            <h3>{session.device.name} is online</h3>
            <p>Your first sensor reading was received successfully.</p>
            <p>You can now disconnect from the SmartDorm setup network.</p>
            <dl>
              <div><dt>Location</dt><dd>{session.device.location}</dd></div>
              <div><dt>Firmware</dt><dd>{session.firmware_version || session.device.firmware_version || 'Connected'}</dd></div>
              <div><dt>First reading</dt><dd>{
                session.first_reading_at
                  ? new Date(session.first_reading_at).toLocaleString()
                  : 'Received'
              }</dd></div>
              {latestReading && (
                <>
                  <div><dt>Temperature</dt><dd>{Number(latestReading.temperature).toFixed(1)}°F</dd></div>
                  <div><dt>Humidity</dt><dd>{Number(latestReading.humidity).toFixed(1)}%</dd></div>
                </>
              )}
            </dl>
            <footer className="device-modal__actions">
              <button type="button" className="device-secondary-action" onClick={dismissWizard}>
                View monitor
              </button>
              <button
                type="button"
                className="device-primary-action"
                onClick={() => {
                  onOpenDashboard?.(session.device.id)
                  onClose()
                }}
              >
                Open dashboard
              </button>
            </footer>
          </motion.section>
        )}
        </AnimatePresence>
      </div>
    </ModalFrame>
  )
}
