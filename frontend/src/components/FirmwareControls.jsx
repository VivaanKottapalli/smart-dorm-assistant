import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState
} from 'react'
import { AnimatePresence, motion } from 'framer-motion'

import { apiRequest, getApiErrorMessage } from '../api'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { MOTION } from '../motion/tokens'

const ACTIVE_STATES = new Set([
  'REQUESTED',
  'DOWNLOADING',
  'VERIFYING',
  'INSTALLING',
  'REBOOTING'
])

const STATE_COPY = {
  REQUESTED: 'Waiting for the monitor',
  DOWNLOADING: 'Downloading verified release',
  VERIFYING: 'Verifying size and SHA-256',
  INSTALLING: 'Writing the inactive OTA partition',
  REBOOTING: 'Rebooting into the candidate image',
  SUCCESS: 'Update installed successfully',
  FAILED: 'Update stopped safely'
}

function formatAttempt(value) {
  if (!value) return 'No update attempted'
  return new Date(value).toLocaleString()
}

export function FirmwareControls({ device, liveUpdate, initialError = '' }) {
  const reducedMotion = useReducedMotion()
  const confirmationTitleId = useId()
  const confirmationRef = useRef(null)
  const submittingRef = useRef(false)
  const [status, setStatus] = useState(null)
  const [requestedUpdate, setRequestedUpdate] = useState(null)
  const [error, setError] = useState(initialError)
  const [confirming, setConfirming] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    submittingRef.current = submitting
  }, [submitting])

  const loadStatus = useCallback(signal => {
    return apiRequest(
        `/api/devices/${device.id}/firmware-status`,
        { signal }
      )
      .then(next => {
        setStatus(next)
        setError('')
      })
      .catch(loadError => {
        if (loadError.code !== 'aborted') {
          setError(getApiErrorMessage(loadError))
        }
      })
  }, [device.id])

  useEffect(() => {
    if (initialError) return undefined
    const controller = new AbortController()
    const initial = window.setTimeout(() => {
      void loadStatus(controller.signal)
    }, 0)
    const interval = window.setInterval(
      () => {
        if (!document.hidden) void loadStatus(controller.signal)
      },
      15_000
    )
    const refreshWhenVisible = () => {
      if (!document.hidden) void loadStatus(controller.signal)
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      controller.abort()
      window.clearTimeout(initial)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [initialError, loadStatus])

  useEffect(() => {
    if (!confirming) return undefined
    const previouslyFocused = document.activeElement
    const focusFrame = window.requestAnimationFrame(() => {
      confirmationRef.current?.querySelector('button')?.focus()
    })
    const closeOnEscape = event => {
      if (event.key === 'Escape' && !submittingRef.current) {
        event.preventDefault()
        setConfirming(false)
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      window.cancelAnimationFrame(focusFrame)
      document.removeEventListener('keydown', closeOnEscape)
      previouslyFocused?.focus?.()
    }
  }, [confirming])

  const update = useMemo(() => {
    if (
      liveUpdate &&
      String(liveUpdate.device_id) === String(device.id) &&
      (!status?.update || liveUpdate.id === status.update.id)
    ) {
      return liveUpdate
    }
    return requestedUpdate || status?.update || null
  }, [device.id, liveUpdate, requestedUpdate, status?.update])

  const latest = status?.latest_release
  const active = Boolean(update && ACTIVE_STATES.has(update.state))

  const requestUpdate = async () => {
    if (!latest) return
    setSubmitting(true)
    setError('')
    try {
      const created = await apiRequest(
        `/api/devices/${device.id}/firmware-update`,
        {
          method: 'POST',
          body: JSON.stringify({ release_id: latest.id })
        }
      )
      setRequestedUpdate(created)
      setConfirming(false)
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
    } finally {
      setSubmitting(false)
    }
  }

  if (!status && !error) {
    return (
      <section className="firmware-controls is-loading" aria-busy="true">
        <span>FIRMWARE CONTROL</span>
        <div className="firmware-skeleton" />
      </section>
    )
  }

  if (error && !status) {
    return (
      <section className="firmware-controls unavailable">
        <span>FIRMWARE CONTROL</span>
        <strong>Status unavailable</strong>
        <p>{error}</p>
        <button type="button" onClick={() => {
          void loadStatus()
        }}>Retry</button>
      </section>
    )
  }

  return (
    <section className={`firmware-controls ${update?.state?.toLowerCase() || ''}`}>
      <header>
        <span>FIRMWARE CONTROL</span>
        <em>{status?.hardware_model || device.hardware_model}</em>
      </header>
      <div className="firmware-version-row">
        <div>
          <small>Installed</small>
          <strong>{status?.installed_version || 'Not reported'}</strong>
        </div>
        <i aria-hidden="true">→</i>
        <div>
          <small>Latest compatible</small>
          <strong>{latest?.version || 'No release'}</strong>
        </div>
      </div>

      {latest?.release_notes && (
        <p className="firmware-release-notes">{latest.release_notes}</p>
      )}

      {update && (
        <div className={`firmware-update-state ${update.state.toLowerCase()}`}>
          <div>
            <strong>{STATE_COPY[update.state] || update.state}</strong>
            <span>{update.status_message || `State: ${update.state}`}</span>
          </div>
          {update.progress_percent != null && (
            <em>{Math.round(update.progress_percent)}%</em>
          )}
          <div className="firmware-progress" aria-hidden="true">
            <span style={{
              width: `${update.progress_percent ?? (
                update.state === 'SUCCESS' ? 100 : 8
              )}%`
            }} />
          </div>
          <span className="sr-only" role="status">
            {update.progress_percent == null
              ? STATE_COPY[update.state] || update.state
              : `${Math.round(update.progress_percent)} percent complete`}
          </span>
          {update.state === 'FAILED' && (
            <p>
              {update.failure_code || 'UPDATE_FAILED'} — {
                update.status_message || 'The installed partition was left unchanged.'
              }
            </p>
          )}
        </div>
      )}

      <footer>
        <span>Last attempt: {formatAttempt(update?.requested_at)}</span>
        <button
          type="button"
          disabled={
            !status?.update_available ||
            active ||
            device.is_enabled === false
          }
          onClick={() => setConfirming(true)}
          aria-haspopup="dialog"
          aria-expanded={confirming}
        >
          {active
            ? 'Update in progress'
            : status?.update_available
              ? `Update to ${latest?.version}`
              : 'Firmware current'}
        </button>
      </footer>

      <AnimatePresence>
      {confirming && (
        <motion.div
          className="firmware-confirmation"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={confirmationTitleId}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast }}
          onMouseDown={event => {
            if (event.target === event.currentTarget && !submitting) {
              setConfirming(false)
            }
          }}
        >
          <motion.div
            ref={confirmationRef}
            initial={reducedMotion ? false : { opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
          >
            <p>CONFIRM SAFE OTA UPDATE</p>
            <h4 id={confirmationTitleId}>Install firmware {latest?.version}?</h4>
            <span>
              The monitor will verify the file and write only the inactive OTA
              partition before rebooting.
            </span>
            <footer>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button type="button" onClick={requestUpdate} disabled={submitting}>
                {submitting ? 'Requesting…' : 'Approve update'}
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </section>
  )
}
