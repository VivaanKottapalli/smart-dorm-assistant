import { useEffect, useMemo, useState } from 'react'

import { ALERT_LABELS } from './alertLabels'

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

  const setValue = (field, value) => {
    setDraft(current => ({ ...current, [field]: value }))
    setSaved(false)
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
  const [view, setView] = useState('alerts')
  const [filter, setFilter] = useState('active')

  useEffect(() => {
    if (!open) return undefined
    const closeOnEscape = event => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open, onClose])

  const visibleAlerts = useMemo(() => alerts.filter(alert => (
    filter === 'resolved'
      ? alert.status === 'RESOLVED'
      : alert.status !== 'RESOLVED'
  )), [alerts, filter])

  if (!open) return null

  return (
    <div className="alerts-overlay" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <aside
        className="alerts-center"
        role="dialog"
        aria-modal="true"
        aria-label="Notifications and alert settings"
      >
        <header className="alerts-center-header">
          <div>
            <p>SMART DORM / NOTIFICATIONS</p>
            <h2>{view === 'alerts' ? 'Alert center' : 'Alert rules'}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close alerts">×</button>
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

        {view === 'alerts' ? (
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
              <button type="button" onClick={onMarkAllRead}>Mark all read</button>
            </div>

            <div className="alerts-list">
              {visibleAlerts.map(alert => (
                <article
                  className={`alert-item ${alert.status.toLowerCase()} ${
                    alert.read_at ? '' : 'unread'
                  }`}
                  key={alert.id}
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
                      <button type="button" onClick={() => onOpenDevice(alert.device_id)}>
                        Open device
                      </button>
                      {alert.status === 'ACTIVE' && (
                        <button
                          type="button"
                          className="primary"
                          onClick={() => onAcknowledge(alert.id)}
                        >
                          Acknowledge
                        </button>
                      )}
                      {alert.status === 'ACKNOWLEDGED' && <span>Acknowledged</span>}
                    </footer>
                  </div>
                </article>
              ))}
              {visibleAlerts.length === 0 && (
                <div className="alerts-empty">
                  <span>✓</span>
                  <h3>No {filter} alerts</h3>
                  <p>New device conditions will appear here without duplicating every reading.</p>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="alert-settings">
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
                onClick={onRequestBrowserPermission}
                disabled={notificationPermission === 'denied' ||
                  notificationPermission === 'unsupported'}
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
                key={preference.id}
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
          </div>
        )}
      </aside>
    </div>
  )
}
