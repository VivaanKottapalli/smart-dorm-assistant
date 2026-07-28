import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { getApiErrorMessage } from '../api'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
const INITIAL_FOCUS =
  'input:not([disabled]), select:not([disabled]), button:not(.device-modal__close):not([disabled]), [href]'

function ModalFrame({
  open,
  onClose,
  eyebrow,
  title,
  description,
  children,
  dismissible = true,
  size = 'standard'
}) {
  const titleId = useId()
  const descriptionId = useId()
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return undefined

    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const focusFrame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector(INITIAL_FOCUS)?.focus()
    })

    const handleKeyDown = event => {
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return

      const focusable = [...(panelRef.current?.querySelectorAll(FOCUSABLE) || [])]
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.cancelAnimationFrame(focusFrame)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previouslyFocused?.focus?.()
    }
  }, [dismissible, open])

  if (typeof document === 'undefined') return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="device-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={event => {
            if (dismissible && event.target === event.currentTarget) onClose()
          }}
        >
          <motion.section
            className={`device-modal device-modal--${size}`}
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descriptionId : undefined}
            initial={{ opacity: 0, y: 24, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="device-modal__header">
              <div>
                <p>{eyebrow}</p>
                <h2 id={titleId}>{title}</h2>
                {description && <span id={descriptionId}>{description}</span>}
              </div>
              {dismissible && (
                <button
                  className="device-modal__close"
                  type="button"
                  onClick={onClose}
                  aria-label="Close modal"
                >
                  ×
                </button>
              )}
            </header>
            {children}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

export function AddDeviceModal({ open, onClose, onCreate }) {
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [deviceType, setDeviceType] = useState('ESP32')
  const [fieldErrors, setFieldErrors] = useState({})
  const [requestError, setRequestError] = useState('')
  const [saving, setSaving] = useState(false)

  const resetForm = () => {
    setName('')
    setLocation('')
    setDeviceType('ESP32')
    setFieldErrors({})
    setRequestError('')
    setSaving(false)
  }

  const closeModal = () => {
    if (saving) return
    resetForm()
    onClose()
  }

  const handleSubmit = async event => {
    event.preventDefault()
    const errors = {}
    if (!name.trim()) errors.name = 'Enter a name for this monitor.'
    if (!location.trim()) errors.location = 'Enter the room or location.'
    if (!deviceType) errors.deviceType = 'Choose a device type.'
    setFieldErrors(errors)
    setRequestError('')
    if (Object.keys(errors).length > 0) return

    setSaving(true)
    try {
      await onCreate({
        name: name.trim(),
        location: location.trim(),
        device_type: deviceType
      })
      resetForm()
    } catch (error) {
      setRequestError(getApiErrorMessage(error))
      setSaving(false)
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={closeModal}
      eyebrow="NEW HARDWARE"
      title="Add a Smart Dorm monitor"
      description="Create the monitor here, then add its one-time key to your ESP32 firmware."
      dismissible={!saving}
    >
      <form className="device-modal__form" onSubmit={handleSubmit} noValidate>
        <label>
          <span>Device Name</span>
          <input
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="Dorm Monitor"
            maxLength={100}
            autoComplete="off"
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? 'device-name-error' : undefined}
          />
          {fieldErrors.name && <small id="device-name-error">{fieldErrors.name}</small>}
        </label>

        <label>
          <span>Location</span>
          <input
            value={location}
            onChange={event => setLocation(event.target.value)}
            placeholder="Room 214"
            maxLength={200}
            autoComplete="off"
            aria-invalid={Boolean(fieldErrors.location)}
            aria-describedby={fieldErrors.location ? 'device-location-error' : undefined}
          />
          {fieldErrors.location && <small id="device-location-error">{fieldErrors.location}</small>}
        </label>

        <label>
          <span>Device Type</span>
          <select
            value={deviceType}
            onChange={event => setDeviceType(event.target.value)}
            aria-invalid={Boolean(fieldErrors.deviceType)}
          >
            <option value="ESP32">ESP32</option>
          </select>
          {fieldErrors.deviceType && <small>{fieldErrors.deviceType}</small>}
        </label>

        {requestError && <div className="device-modal__error" role="alert">{requestError}</div>}

        <footer className="device-modal__actions">
          <button type="button" className="device-secondary-action" onClick={closeModal} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="device-primary-action" disabled={saving}>
            {saving && <i className="device-button-spinner" aria-hidden="true" />}
            <span>{saving ? 'Creating monitor…' : 'Create monitor'}</span>
          </button>
        </footer>
      </form>
    </ModalFrame>
  )
}

export function DeviceKeyModal({ credentials, onDone }) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')

  const handleDone = () => {
    setCopied(false)
    setCopyError('')
    onDone()
  }

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(credentials.apiKey)
      setCopied(true)
      setCopyError('')
    } catch {
      setCopyError('Copy failed. Select the key and copy it manually.')
    }
  }

  return (
    <ModalFrame
      open={Boolean(credentials)}
      onClose={handleDone}
      eyebrow="DEVICE CREATED"
      title="Device created successfully"
      description={`${credentials?.name || 'Your monitor'} is ready to connect.`}
      dismissible={false}
    >
      <div className="device-key-panel">
        <span>Your device API key</span>
        <code>{credentials?.apiKey}</code>
        <p>
          This key will only be shown once. Copy it now and add it to your ESP32 firmware.
        </p>
        {copyError && <div className="device-modal__error" role="alert">{copyError}</div>}
        <footer className="device-modal__actions">
          <button type="button" className="device-copy-action" onClick={copyKey}>
            {copied ? '✓ Copied' : 'Copy key'}
          </button>
          <button type="button" className="device-primary-action" onClick={handleDone}>
            Done
          </button>
        </footer>
      </div>
    </ModalFrame>
  )
}

export function RenameDeviceModal({ device, onClose, onRename }) {
  const [name, setName] = useState(device?.name || '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const closeModal = () => {
    if (saving) return
    setError('')
    setSaving(false)
    onClose()
  }

  const handleSubmit = async event => {
    event.preventDefault()
    if (!name.trim()) {
      setError('Enter a name for this monitor.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onRename(device.id, name.trim())
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
      setSaving(false)
    }
  }

  return (
    <ModalFrame
      open={Boolean(device)}
      onClose={closeModal}
      eyebrow="DEVICE SETTINGS"
      title="Rename monitor"
      description="Use a name that makes this monitor easy to recognize."
      dismissible={!saving}
      size="compact"
    >
      <form className="device-modal__form" onSubmit={handleSubmit}>
        <label>
          <span>Device Name</span>
          <input
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={100}
            autoComplete="off"
          />
        </label>
        {error && <div className="device-modal__error" role="alert">{error}</div>}
        <footer className="device-modal__actions">
          <button type="button" className="device-secondary-action" onClick={closeModal} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="device-primary-action" disabled={saving}>
            {saving && <i className="device-button-spinner" aria-hidden="true" />}
            <span>{saving ? 'Saving…' : 'Save name'}</span>
          </button>
        </footer>
      </form>
    </ModalFrame>
  )
}

export function DeleteDeviceModal({ device, onClose, onDelete }) {
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)

  const closeModal = () => {
    if (deleting) return
    setError('')
    setDeleting(false)
    onClose()
  }

  const handleDelete = async () => {
    setDeleting(true)
    setError('')
    try {
      await onDelete(device.id)
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
      setDeleting(false)
    }
  }

  return (
    <ModalFrame
      open={Boolean(device)}
      onClose={closeModal}
      eyebrow="REMOVE HARDWARE"
      title="Delete this monitor?"
      description={`This removes ${device?.name || 'the monitor'} and its stored readings from your account.`}
      dismissible={!deleting}
      size="compact"
    >
      <div className="device-delete-panel">
        <p>This action cannot be undone. Your ESP32 key will stop working immediately.</p>
        {error && <div className="device-modal__error" role="alert">{error}</div>}
        <footer className="device-modal__actions">
          <button type="button" className="device-secondary-action" onClick={closeModal} disabled={deleting}>
            Keep monitor
          </button>
          <button type="button" className="device-danger-action" onClick={handleDelete} disabled={deleting}>
            {deleting && <i className="device-button-spinner" aria-hidden="true" />}
            <span>{deleting ? 'Deleting…' : 'Delete monitor'}</span>
          </button>
        </footer>
      </div>
    </ModalFrame>
  )
}
