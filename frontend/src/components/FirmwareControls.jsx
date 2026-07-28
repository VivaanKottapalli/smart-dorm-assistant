import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, getApiErrorMessage } from '../api'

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
  const [status, setStatus] = useState(null)
  const [requestedUpdate, setRequestedUpdate] = useState(null)
  const [error, setError] = useState(initialError)
  const [confirming, setConfirming] = useState(false)
  const [submitting, setSubmitting] = useState(false)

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
        void loadStatus(controller.signal)
      },
      15_000
    )
    return () => {
      controller.abort()
      window.clearTimeout(initial)
      window.clearInterval(interval)
    }
  }, [initialError, loadStatus])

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
        >
          {active
            ? 'Update in progress'
            : status?.update_available
              ? `Update to ${latest?.version}`
              : 'Firmware current'}
        </button>
      </footer>

      {confirming && (
        <div className="firmware-confirmation" role="alertdialog" aria-modal="true">
          <div>
            <p>CONFIRM SAFE OTA UPDATE</p>
            <h4>Install firmware {latest?.version}?</h4>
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
          </div>
        </div>
      )}
    </section>
  )
}
