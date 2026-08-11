import { useEffect, useState } from 'react'
import { apiRequest, getApiErrorMessage } from '../api'
import { ModalFrame } from './DeviceOnboarding'

const ROLE_COPY = {
  viewer: 'Can view live readings, history, and device status.',
  manager: 'Can also edit monitor settings, alert rules, and acknowledge alerts.'
}

export function PendingSharingInvitations({ invitations, onAccept, acceptingId }) {
  if (!invitations?.length) return null
  return (
    <section className="sharing-invitations" aria-labelledby="sharing-invitations-title">
      <div>
        <p className="eyebrow">SHARED WITH YOU</p>
        <h2 id="sharing-invitations-title">Monitor invitations</h2>
      </div>
      {invitations.map(invitation => (
        <article key={invitation.id}>
          <div>
            <strong>{invitation.device_name}</strong>
            <span>{invitation.owner_name} invited you as {invitation.role}.</span>
          </div>
          <button
            type="button"
            className="devices-add-button"
            onClick={() => onAccept(invitation.id)}
            disabled={acceptingId === invitation.id}
          >
            {acceptingId === invitation.id ? 'Accepting…' : 'Accept invitation'}
          </button>
        </article>
      ))}
    </section>
  )
}

export function ShareMonitorModal({ device, onClose }) {
  const [overview, setOverview] = useState(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('viewer')
  const [loading, setLoading] = useState(Boolean(device?.id))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = async signal => {
    if (!device?.id) return
    setLoading(true)
    try {
      const data = await apiRequest(`/devices/${device.id}/sharing`, { signal })
      setOverview(data)
      setError('')
    } catch (loadError) {
      if (loadError.code !== 'aborted') setError(getApiErrorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!device?.id) return undefined
    const controller = new AbortController()
    apiRequest(`/devices/${device.id}/sharing`, { signal: controller.signal })
      .then(data => {
        setOverview(data)
        setError('')
      })
      .catch(loadError => {
        if (loadError.code !== 'aborted') setError(getApiErrorMessage(loadError))
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [device?.id])

  const invite = async event => {
    event.preventDefault()
    if (!email.trim()) {
      setError('Enter the email address to invite.')
      return
    }
    setLoading(true)
    setError('')
    setNotice('')
    try {
      await apiRequest(`/devices/${device.id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), role })
      })
      setEmail('')
      setNotice('Invitation created. It will appear when that person signs in.')
      await load()
    } catch (inviteError) {
      setError(getApiErrorMessage(inviteError))
    } finally {
      setLoading(false)
    }
  }

  const updateRole = async (membershipId, nextRole) => {
    setLoading(true)
    setError('')
    try {
      await apiRequest(`/devices/${device.id}/members/${membershipId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole })
      })
      await load()
    } catch (roleError) {
      setError(getApiErrorMessage(roleError))
    } finally {
      setLoading(false)
    }
  }

  const removeMember = async membershipId => {
    setLoading(true)
    setError('')
    try {
      await apiRequest(`/devices/${device.id}/members/${membershipId}`, {
        method: 'DELETE'
      })
      await load()
    } catch (removeError) {
      setError(getApiErrorMessage(removeError))
    } finally {
      setLoading(false)
    }
  }

  const revokeInvitation = async invitationId => {
    setLoading(true)
    setError('')
    try {
      await apiRequest(`/devices/${device.id}/invitations/${invitationId}`, {
        method: 'DELETE'
      })
      await load()
    } catch (revokeError) {
      setError(getApiErrorMessage(revokeError))
    } finally {
      setLoading(false)
    }
  }

  return (
    <ModalFrame
      open={Boolean(device)}
      onClose={onClose}
      eyebrow="PRIVATE SHARING"
      title={`Share ${device?.name || 'monitor'}`}
      description="Devices stay private until you explicitly grant access."
      dismissible={!loading}
      size="wide"
    >
      <div className="share-monitor">
        <form className="share-monitor__invite" onSubmit={invite}>
          <div>
            <label>
              <span>Recipient email</span>
              <input
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                placeholder="roommate@example.com"
                maxLength={255}
                required
                autoComplete="email"
              />
            </label>
            <label>
              <span>Role</span>
              <select value={role} onChange={event => setRole(event.target.value)}>
                <option value="viewer">Viewer</option>
                <option value="manager">Manager</option>
              </select>
            </label>
            <button type="submit" className="device-primary-action" disabled={loading}>
              {loading ? 'Saving…' : 'Send invitation'}
            </button>
          </div>
          <p><strong>{role === 'viewer' ? 'Viewer' : 'Manager'}:</strong> {ROLE_COPY[role]}</p>
        </form>

        {error && <div className="device-modal__error" role="alert">{error}</div>}
        {notice && <div className="share-monitor__notice" role="status">{notice}</div>}

        <section className="share-monitor__people">
          <header>
            <div><span>CURRENT ACCESS</span><strong>Members</strong></div>
            <small>{overview?.members?.length || 1} total</small>
          </header>
          {overview?.members?.map(member => (
            <article key={`${member.role}-${member.user_id}`}>
              <div className="share-avatar" aria-hidden="true">
                {member.username?.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <strong>{member.username}</strong>
                <span>{member.email}</span>
              </div>
              {member.role === 'owner' ? (
                <span className="share-role">Owner</span>
              ) : (
                <>
                  <select
                    aria-label={`Role for ${member.username}`}
                    value={member.role}
                    onChange={event => updateRole(member.membership_id, event.target.value)}
                    disabled={loading}
                  >
                    <option value="viewer">Viewer</option>
                    <option value="manager">Manager</option>
                  </select>
                  <button
                    type="button"
                    className="share-remove"
                    onClick={() => removeMember(member.membership_id)}
                    disabled={loading}
                  >
                    Revoke
                  </button>
                </>
              )}
            </article>
          ))}
        </section>

        {overview?.invitations?.length > 0 && (
          <section className="share-monitor__pending">
            <header><span>PENDING INVITATIONS</span></header>
            {overview.invitations.map(invitation => (
              <article key={invitation.id}>
                <div>
                  <strong>{invitation.recipient_email}</strong>
                  <span>{invitation.role} · expires {new Date(invitation.expires_at).toLocaleDateString()}</span>
                </div>
                <button
                  type="button"
                  onClick={() => revokeInvitation(invitation.id)}
                  disabled={loading}
                >
                  Revoke
                </button>
              </article>
            ))}
          </section>
        )}

        <footer className="device-modal__actions">
          <button type="button" className="device-primary-action" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </ModalFrame>
  )
}
