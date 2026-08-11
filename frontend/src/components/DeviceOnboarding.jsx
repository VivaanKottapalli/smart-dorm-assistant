import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { getApiErrorMessage } from '../api'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { MOTION } from '../motion/tokens'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
const INITIAL_FOCUS =
  'input:not([disabled]), select:not([disabled]), button:not(.device-modal__close):not([disabled]), [href]'

export function ModalFrame({
  open,
  onClose,
  eyebrow,
  title,
  description,
  children,
  dismissible = true,
  size = 'standard'
}) {
  const reducedMotion = useReducedMotion()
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
          initial={{ opacity: reducedMotion ? 1 : 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: reducedMotion ? 1 : 0 }}
          transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast }}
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
            initial={reducedMotion
              ? { opacity: 1 }
              : { opacity: 0, y: 24, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion
              ? { opacity: 1 }
              : { opacity: 0, y: 12, scale: 0.985 }}
            transition={{
              duration: reducedMotion ? 0 : MOTION.duration.route,
              ease: MOTION.ease
            }}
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

export function EditDeviceModal({ device, onClose, onSave }) {
  const [name, setName] = useState(device?.name || '')
  const [location, setLocation] = useState(device?.location || '')
  const [deviceType, setDeviceType] = useState(device?.device_type || 'ESP32')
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
    if (!name.trim() || !location.trim()) {
      setError('Enter both a device name and location.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave(device.id, {
        name: name.trim(),
        location: location.trim(),
        device_type: deviceType
      })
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
      title="Edit monitor"
      description="Keep the monitor identity and room assignment up to date."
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
            required
          />
        </label>
        <label>
          <span>Location</span>
          <input
            value={location}
            onChange={event => setLocation(event.target.value)}
            maxLength={200}
            autoComplete="off"
            required
          />
        </label>
        <label>
          <span>Device Type</span>
          <select
            value={deviceType}
            onChange={event => setDeviceType(event.target.value)}
          >
            <option value="ESP32">ESP32</option>
          </select>
        </label>
        {error && <div className="device-modal__error" role="alert">{error}</div>}
        <footer className="device-modal__actions">
          <button type="button" className="device-secondary-action" onClick={closeModal} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="device-primary-action" disabled={saving}>
            {saving && <i className="device-button-spinner" aria-hidden="true" />}
            <span>{saving ? 'Saving…' : 'Save changes'}</span>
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

export function DeviceActionModal({ device, action, onClose, onConfirm }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const content = {
    rotate: {
      eyebrow: 'SECURITY',
      title: 'Reconfigure this monitor securely?',
      description: `The current credential for ${device?.name || 'this monitor'} stays active until the physical monitor completes setup.`,
      copy: 'A temporary setup code will open in the guided wizard. The permanent replacement key is sent only to the ESP32.',
      confirm: 'Start secure reconfiguration'
    },
    disable: {
      eyebrow: 'DEVICE CONTROL',
      title: 'Disable this monitor?',
      description: `${device?.name || 'This monitor'} will remain in your account with its history intact.`,
      copy: 'New sensor readings will be rejected until you re-enable the device.',
      confirm: 'Disable monitor'
    },
    enable: {
      eyebrow: 'DEVICE CONTROL',
      title: 'Re-enable this monitor?',
      description: `${device?.name || 'This monitor'} will be allowed to submit readings again.`,
      copy: 'Its existing API key becomes active immediately.',
      confirm: 'Enable monitor'
    }
  }[action]

  const closeModal = () => {
    if (saving) return
    setError('')
    onClose()
  }

  const handleConfirm = async () => {
    setSaving(true)
    setError('')
    try {
      await onConfirm(device.id)
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
      setSaving(false)
    }
  }

  return (
    <ModalFrame
      open={Boolean(device && content)}
      onClose={closeModal}
      eyebrow={content?.eyebrow}
      title={content?.title}
      description={content?.description}
      dismissible={!saving}
      size="compact"
    >
      <div className="device-delete-panel">
        <p>{content?.copy}</p>
        {error && <div className="device-modal__error" role="alert">{error}</div>}
        <footer className="device-modal__actions">
          <button type="button" className="device-secondary-action" onClick={closeModal} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className={action === 'enable' ? 'device-primary-action' : 'device-danger-action'}
            onClick={handleConfirm}
            disabled={saving}
          >
            {saving && <i className="device-button-spinner" aria-hidden="true" />}
            <span>{saving ? 'Saving…' : content?.confirm}</span>
          </button>
        </footer>
      </div>
    </ModalFrame>
  )
}
