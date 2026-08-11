import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'

import { getApiErrorMessage } from '../api'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { MOTION } from '../motion/tokens'
import { ALERT_LABELS } from './alertLabels'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

const LOW_RULES = new Set([
  'LOW_TEMPERATURE',
  'LOW_HUMIDITY',
  'LOW_ENVIRONMENT_SCORE'
])

const HIGH_RULES = new Set([
  'HIGH_TEMPERATURE',
  'HIGH_HUMIDITY',
  'HIGH_NOISE',
  'REPEATED_UPLOAD_FAILURE'
])

function formatMetric(value) {
  if (value === null || value === undefined) return '—'
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(1)
}

function relativeTime(value) {
  if (!value) return 'Unknown time'
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}

function RuleRow({ preference, onSave }) {
  const [draft, setDraft] = useState(preference)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const setValue = (field, value) => {
    setDraft(current => ({ ...current, [field]: value }))
    setSaved(false)
    setError('')
  }

  const save = async () => {
    setSaving(true)
    try {
      await onSave(preference.alert_type, {
        enabled: Boolean(draft.enabled),
        threshold_min: draft.threshold_min,
        threshold_max: draft.threshold_max,
        minimum_violation_seconds: Number(draft.minimum_violation_seconds),
        cooldown_seconds: Number(draft.cooldown_seconds),
        hysteresis: Number(draft.hysteresis),
        browser_notification_enabled: Boolean(draft.browser_notification_enabled),
        in_app_notification_enabled: Boolean(draft.in_app_notification_enabled)
      })
      setSaved(true)
    } catch (saveError) {
      setError(getApiErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="alert-rule">
      <header>
        <div>
          <strong>{ALERT_LABELS[preference.alert_type] || preference.alert_type}</strong>
          <span>{draft.enabled ? 'Rule enabled' : 'Rule paused'}</span>
        </div>
        <label className="alert-switch">
          <input
            type="checkbox"
            checked={Boolean(draft.enabled)}
            onChange={event => setValue('enabled', event.target.checked)}
          />
          <span />
        </label>
      </header>

      <div className="alert-rule-fields">
        {LOW_RULES.has(preference.alert_type) && (
          <label>
            Minimum
            <input
              type="number"
              value={draft.threshold_min ?? ''}
              onChange={event => setValue('threshold_min', Number(event.target.value))}
            />
          </label>
        )}
        {HIGH_RULES.has(preference.alert_type) && (
          <label>
            Maximum
            <input
              type="number"
              value={draft.threshold_max ?? ''}
              onChange={event => setValue('threshold_max', Number(event.target.value))}
            />
          </label>
        )}
        {preference.alert_type === 'LIGHT_OUTSIDE_RANGE' && (
          <>
            <label>
              Minimum
              <input
                type="number"
                value={draft.threshold_min ?? ''}
                onChange={event => setValue('threshold_min', Number(event.target.value))}
              />
            </label>
            <label>
              Maximum
              <input
                type="number"
                value={draft.threshold_max ?? ''}
                onChange={event => setValue('threshold_max', Number(event.target.value))}
              />
            </label>
          </>
        )}
        <label>
          Violation (sec)
          <input
            type="number"
            min="0"
            value={draft.minimum_violation_seconds}
            onChange={event => setValue(
              'minimum_violation_seconds',
              Number(event.target.value)
            )}
          />
        </label>
        <label>
          Cooldown (sec)
          <input
            type="number"
            min="0"
            value={draft.cooldown_seconds}
            onChange={event => setValue('cooldown_seconds', Number(event.target.value))}
          />
        </label>
      </div>

      <footer>
        <label>
          <input
            type="checkbox"
            checked={Boolean(draft.in_app_notification_enabled)}
            onChange={event => setValue(
              'in_app_notification_enabled',
              event.target.checked
            )}
          />
          In-app
        </label>
        <label>
          <input
            type="checkbox"
            checked={Boolean(draft.browser_notification_enabled)}
            onChange={event => setValue(
              'browser_notification_enabled',
              event.target.checked
            )}
          />
          Browser
        </label>
        <button type="button" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : saved ? 'Saved' : 'Save rule'}
        </button>
      </footer>
      {error && <p className="alert-rule-error" role="alert">{error}</p>}
    </article>
  )
}

export function AlertsCenter({
  open,
  onClose,
  alerts,
  preferences,
  selectedDevice,
  notificationPermission,
  onRequestBrowserPermission,
  onAcknowledge,
  onMarkAllRead,
  onOpenDevice,
  onSavePreference
}) {
  const reducedMotion = useReducedMotion()
  const [view, setView] = useState('alerts')
  const [filter, setFilter] = useState('active')
  const [actionError, setActionError] = useState('')
  const [pendingAction, setPendingAction] = useState('')
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const closePanel = () => {
    setActionError('')
    setPendingAction('')
    onClose()
  }

  useEffect(() => {
    onCloseRef.current = closePanel
  })

  useEffect(() => {
    if (!open) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusFrame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector('button')?.focus()
    })

    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = [
        ...(panelRef.current?.querySelectorAll(FOCUSABLE) || [])
      ]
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
  }, [open])

  const visibleAlerts = useMemo(() => alerts.filter(alert => (
    filter === 'resolved'
      ? alert.status === 'RESOLVED'
      : alert.status !== 'RESOLVED'
  )), [alerts, filter])

  const runAction = async (key, action) => {
    setPendingAction(key)
    setActionError('')
    try {
      await action()
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    } finally {
      setPendingAction('')
    }
  }

  return createPortal(
    <AnimatePresence>
    {open && (
    <motion.div
      className="alerts-overlay"
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reducedMotion ? undefined : { opacity: 0 }}
      transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast }}
      onMouseDown={event => {
        if (event.target === event.currentTarget) closePanel()
      }}
    >
      <motion.aside
        className="alerts-center"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Notifications and alert settings"
        initial={reducedMotion ? false : { opacity: 0, x: 24, scale: 0.99 }}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0, x: 18, scale: 0.99 }}
        transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
      >
        <header className="alerts-center-header">
          <div>
            <p>SMART DORM / NOTIFICATIONS</p>
            <h2>{view === 'alerts' ? 'Alert center' : 'Alert rules'}</h2>
          </div>
          <button type="button" onClick={closePanel} aria-label="Close alerts">×</button>
        </header>

        <nav className="alerts-center-tabs">
          <button
            type="button"
            className={view === 'alerts' ? 'active' : ''}
            onClick={() => setView('alerts')}
          >
            Alerts
          </button>
          <button
            type="button"
            className={view === 'settings' ? 'active' : ''}
            onClick={() => setView('settings')}
          >
            Rules
          </button>
        </nav>

        <AnimatePresence mode="wait" initial={false}>
        {view === 'alerts' ? (
          <motion.div
            className="alerts-view"
            key="alerts"
            initial={reducedMotion ? false : { opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, x: 8 }}
            transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast, ease: MOTION.ease }}
          >
          <>
            <div className="alerts-toolbar">
              <div>
                <button
                  type="button"
                  className={filter === 'active' ? 'active' : ''}
                  onClick={() => setFilter('active')}
                >
                  Active
                </button>
                <button
                  type="button"
                  className={filter === 'resolved' ? 'active' : ''}
                  onClick={() => setFilter('resolved')}
                >
                  Resolved
                </button>
              </div>
              <button
                type="button"
                onClick={() => runAction('read-all', onMarkAllRead)}
                disabled={pendingAction === 'read-all' || alerts.every(alert => alert.read_at)}
              >
                {pendingAction === 'read-all' ? 'Marking…' : 'Mark all read'}
              </button>
            </div>

            <div className="alerts-list">
              {actionError && (
                <div className="alerts-action-error" role="alert">
                  {actionError}
                </div>
              )}
              <AnimatePresence initial={false}>
              {visibleAlerts.map(alert => (
                <motion.article
                  className={`alert-item ${alert.status.toLowerCase()} ${
                    alert.read_at ? '' : 'unread'
                  }`}
                  key={alert.id}
                  layout="position"
                  initial={reducedMotion ? false : { opacity: 0, x: 18, scale: 0.99 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={reducedMotion ? undefined : { opacity: 0, x: 14, scale: 0.985 }}
                  transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
                >
                  <span className="alert-item-signal" />
                  <div>
                    <header>
                      <strong>{ALERT_LABELS[alert.alert_type] || alert.alert_type}</strong>
                      <time>{relativeTime(alert.last_triggered_at)}</time>
                    </header>
                    <p>{alert.message}</p>
                    <dl>
                      <div><dt>Device</dt><dd>{alert.device_name}</dd></div>
                      <div><dt>Value</dt><dd>{formatMetric(alert.trigger_value)}</dd></div>
                      <div><dt>Threshold</dt><dd>{formatMetric(alert.threshold)}</dd></div>
                    </dl>
                    <footer>
                      <button type="button" onClick={() => {
                        setActionError('')
                        setPendingAction('')
                        onOpenDevice(alert.device_id)
                      }}>
                        Open device
                      </button>
                      {alert.status === 'ACTIVE' && (
                        <button
                          type="button"
                          className="primary"
                          onClick={() => runAction(
                            `ack-${alert.id}`,
                            () => onAcknowledge(alert.id)
                          )}
                          disabled={pendingAction === `ack-${alert.id}`}
                        >
                          {pendingAction === `ack-${alert.id}`
                            ? 'Acknowledging…'
                            : 'Acknowledge'}
                        </button>
                      )}
                      {alert.status === 'ACKNOWLEDGED' && <span>Acknowledged</span>}
                    </footer>
                  </div>
                </motion.article>
              ))}
              </AnimatePresence>
              {visibleAlerts.length === 0 && (
                <motion.div
                  className="alerts-empty"
                  initial={reducedMotion ? false : { opacity: 0, scale: 0.985 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
                >
                  <span>✓</span>
                  <h3>No {filter} alerts</h3>
                  <p>New device conditions will appear here without duplicating every reading.</p>
                </motion.div>
              )}
            </div>
          </>
          </motion.div>
        ) : (
          <motion.div
            className="alert-settings"
            key="settings"
            initial={reducedMotion ? false : { opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, x: -8 }}
            transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast, ease: MOTION.ease }}
          >
            <section className="browser-permission-card">
              <div>
                <strong>Browser notifications while this app is open</strong>
                <p>
                  This is not background push. Permission is requested only when you
                  choose to enable it.
                </p>
              </div>
              <button
                type="button"
                onClick={() => runAction(
                  'browser-permission',
                  onRequestBrowserPermission
                )}
                disabled={notificationPermission === 'denied' ||
                  notificationPermission === 'unsupported' ||
                  pendingAction === 'browser-permission'}
              >
                {notificationPermission === 'granted'
                  ? 'Enabled'
                  : notificationPermission === 'denied'
                    ? 'Denied in browser'
                    : notificationPermission === 'unsupported'
                      ? 'Not supported'
                      : 'Enable browser notifications'}
              </button>
            </section>

            <div className="alert-settings-heading">
              <span>Rules for</span>
              <strong>{selectedDevice?.name || 'Select a monitor'}</strong>
            </div>
            {preferences.map(preference => (
              <RuleRow
                key={`${preference.id}-${preference.updated_at}`}
                preference={preference}
                onSave={onSavePreference}
              />
            ))}
            {!selectedDevice && (
              <div className="alerts-empty">
                <h3>Select a monitor</h3>
                <p>Alert thresholds are scoped to an individual device.</p>
              </div>
            )}
          </motion.div>
        )}
        </AnimatePresence>
      </motion.aside>
    </motion.div>
    )}
    </AnimatePresence>,
    document.body
  )
}
