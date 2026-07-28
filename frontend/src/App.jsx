import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import './App.css'
import {
  apiRequest,
  getApiErrorMessage,
  onUnauthorized,
  TOKEN_KEY,
  USER_KEY
} from './api'
import LandingPage from './pages/LandingPage'
import { Redirect } from './navigation'
import { useRouter } from './navigation-context'
import { usePointerGlow } from './hooks/usePointerGlow'
import { useReducedMotion } from './hooks/useReducedMotion'
import {
  pollingIntervalForConnection,
  useDeviceWebSocket
} from './hooks/useDeviceWebSocket'
import {
  AddDeviceModal,
  DeleteDeviceModal,
  DeviceActionModal,
  DeviceKeyModal,
  EditDeviceModal
} from './components/DeviceOnboarding'
import { AlertsCenter } from './components/AlertsCenter'
import { alertLabel } from './components/alertLabels'
import { FirmwareControls } from './components/FirmwareControls'

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts'

function App() {
  const { navigate, pathname } = useRouter()
  usePointerGlow()
  const dashboardVisible = pathname === '/dashboard'
  const [authenticated, setAuthenticated] = useState(
    Boolean(localStorage.getItem(TOKEN_KEY))
  )
  const [currentUser, setCurrentUser] = useState(() => {
    const savedUser = localStorage.getItem(USER_KEY)

    try {
      return savedUser ? JSON.parse(savedUser) : null
    } catch {
      return null
    }
  })

  const [activePage, setActivePage] = useState('dashboard')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [devices, setDevices] = useState([])
  const [selectedDeviceId, setSelectedDeviceId] = useState('')

  const [stats, setStats] = useState(null)
  const [latest, setLatest] = useState(null)
  const [average, setAverage] = useState(null)
  const [highest, setHighest] = useState(null)
  const [history, setHistory] = useState([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastSuccessfulFetch, setLastSuccessfulFetch] = useState(null)
  const [statusNow, setStatusNow] = useState(() => Date.now())
  const [backendStatus, setBackendStatus] = useState('unknown')
  const [addDeviceOpen, setAddDeviceOpen] = useState(false)
  const [createdDeviceCredentials, setCreatedDeviceCredentials] = useState(null)
  const [editingDevice, setEditingDevice] = useState(null)
  const [deletingDevice, setDeletingDevice] = useState(null)
  const [deviceAction, setDeviceAction] = useState(null)
  const [alerts, setAlerts] = useState([])
  const [alertPreferences, setAlertPreferences] = useState([])
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState(() => (
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  ))
  const [firmwareUpdates, setFirmwareUpdates] = useState({})
  const statsRef = useRef(null)
  const seenReadingIdsRef = useRef(new Set())
  const alertPreferencesRef = useRef([])

  const selectedDevice = devices.find(
    device => String(device.id) === String(selectedDeviceId)
  )

  const studyScore = useMemo(() => {
    if (!latest) return 0
    return calculateStudyScore(latest)
  }, [latest])

  const alert = useMemo(() => {
    if (!latest) return null
    return createAlert(latest)
  }, [latest])

  const recommendations = useMemo(() => {
    if (!latest) return []
    return createRecommendations(latest)
  }, [latest])

  const deviceStatus = useMemo(() => {
    return getDeviceStatus(selectedDevice, statusNow)
  }, [selectedDevice, statusNow])
  const deviceOnline = deviceStatus.state === 'online'
  const unreadAlertCount = alerts.filter(item => !item.read_at).length

  useEffect(() => {
    alertPreferencesRef.current = alertPreferences
  }, [alertPreferences])

  const fetchData = useCallback(async signal => {
    if (!authenticated || !selectedDeviceId) return

    try {
      const [deviceData, statsData, latestData, historyData] = await Promise.all([
        apiRequest(`/devices/${selectedDeviceId}`, { signal }),
        apiRequest(`/devices/${selectedDeviceId}/stats`, { signal }),
        apiRequest(`/devices/${selectedDeviceId}/readings/latest`, { signal }),
        apiRequest(`/devices/${selectedDeviceId}/history?range=24h`, { signal })
      ])
      setDevices(current => current.map(device =>
        device.id === deviceData.id ? deviceData : device
      ))
      setStats(statsData)
      statsRef.current = statsData
      setLatest(latestData)
      setAverage({
        average_temperature: statsData.temperature.avg,
        average_humidity: statsData.humidity.avg,
        average_light: statsData.light.avg,
        average_noise: statsData.noise.avg
      })
      setHighest({ highest_temperature: statsData.temperature.max })
      const nextHistory = Array.isArray(historyData) ? historyData : []
      seenReadingIdsRef.current = new Set(
        nextHistory.map(reading => String(reading.id))
      )
      setHistory(nextHistory)

      setLastSuccessfulFetch(new Date())
      setBackendStatus('connected')
      setError('')
    } catch (fetchError) {
      if (fetchError.code === 'aborted') return
      if (['not_found', 'device_not_found'].includes(fetchError.code)) {
        setDevices(current => current.filter(
          device => String(device.id) !== String(selectedDeviceId)
        ))
        setSelectedDeviceId('')
        setLatest(null)
        setStats(null)
        setAverage(null)
        setHighest(null)
        setHistory([])
        statsRef.current = null
        seenReadingIdsRef.current = new Set()
      }
      setBackendStatus(
        ['network', 'timeout', 'server_error', 'not_ready'].includes(fetchError.code)
          ? 'unavailable'
          : 'connected'
      )
      setError(getApiErrorMessage(fetchError))
    } finally {
      setLoading(false)
    }
  }, [authenticated, selectedDeviceId])

  useEffect(() => {
    const interval = window.setInterval(() => setStatusNow(Date.now()), 5000)
    return () => window.clearInterval(interval)
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    setCurrentUser(null)
    setAuthenticated(false)
    setCreatedDeviceCredentials(null)
    setAddDeviceOpen(false)
    setEditingDevice(null)
    setDeletingDevice(null)
    setDeviceAction(null)
    setAlerts([])
    setAlertPreferences([])
    setAlertsOpen(false)
    setFirmwareUpdates({})
    setBackendStatus('unknown')
    navigate('/login', { replace: true })
  }, [navigate])

  const clearDeviceData = useCallback(() => {
    setLatest(null)
    setStats(null)
    setAverage(null)
    setHighest(null)
    setHistory([])
    setLastSuccessfulFetch(null)
    statsRef.current = null
    seenReadingIdsRef.current = new Set()
  }, [])

  const selectDevice = useCallback(deviceId => {
    setSelectedDeviceId(String(deviceId || ''))
    clearDeviceData()
    setLoading(Boolean(deviceId))
    setError('')
  }, [clearDeviceData])

  const applyLiveReading = useCallback((reading, messageDeviceId) => {
    if (String(messageDeviceId) !== String(selectedDeviceId)) return
    const readingId = String(reading.id)
    if (seenReadingIdsRef.current.has(readingId)) return
    seenReadingIdsRef.current.add(readingId)
    setLatest(reading)
    setHistory(current => mergeHistoryReading(current, reading))

    const nextStats = addReadingToStats(statsRef.current, reading)
    statsRef.current = nextStats
    setStats(nextStats)
    setAverage({
      average_temperature: nextStats.temperature.avg,
      average_humidity: nextStats.humidity.avg,
      average_light: nextStats.light.avg,
      average_noise: nextStats.noise.avg
    })
    setHighest({ highest_temperature: nextStats.temperature.max })
    setDevices(current => current.map(device =>
      String(device.id) === String(messageDeviceId)
        ? {
            ...device,
            last_seen: reading.timestamp,
            status: 'online',
            wifi_rssi: reading.wifi_rssi,
            uptime_seconds: reading.uptime_seconds,
            firmware_version: reading.firmware_version ?? device.firmware_version
          }
        : device
    ))
    setLastSuccessfulFetch(new Date())
    setBackendStatus('connected')
    setError('')
    setLoading(false)
  }, [selectedDeviceId])

  const applyLiveDeviceStatus = useCallback((message, messageDeviceId) => {
    if (String(messageDeviceId) !== String(selectedDeviceId)) return
    if (message.status === 'deleted') {
      setDevices(current => current.filter(
        device => String(device.id) !== String(messageDeviceId)
      ))
      setSelectedDeviceId('')
      clearDeviceData()
      return
    }
    setDevices(current => current.map(device =>
      String(device.id) === String(messageDeviceId)
        ? {
            ...device,
            last_seen: message.last_seen ?? device.last_seen,
            is_enabled: message.status === 'disabled' ? false : device.is_enabled,
            status: message.status
          }
        : device
    ))
  }, [clearDeviceData, selectedDeviceId])

  const applyLiveAlert = useCallback((message, messageDeviceId) => {
    const incoming = message.alert
    if (!incoming) return
    setAlerts(current => {
      const exists = current.some(alertItem => alertItem.id === incoming.id)
      const next = exists
        ? current.map(alertItem => (
            alertItem.id === incoming.id ? incoming : alertItem
          ))
        : [incoming, ...current]
      return next.sort(
        (left, right) =>
          new Date(right.last_triggered_at).getTime() -
          new Date(left.last_triggered_at).getTime()
      )
    })

    if (
      message.type === 'alert_new' &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      const preference = alertPreferencesRef.current.find(
        item => item.alert_type === incoming.alert_type
      )
      if (preference?.browser_notification_enabled) {
        const notification = new Notification(alertLabel(incoming.alert_type), {
          body: `${incoming.device_name}: ${incoming.message}`,
          tag: `smart-dorm-alert-${incoming.id}`
        })
        notification.onclick = () => {
          window.focus()
          selectDevice(messageDeviceId)
          setActivePage('dashboard')
          setAlertsOpen(false)
          notification.close()
        }
      }
    }
  }, [selectDevice])

  const applyLiveFirmwareUpdate = useCallback((update, messageDeviceId) => {
    setFirmwareUpdates(current => ({
      ...current,
      [String(messageDeviceId)]: update
    }))
    if (update.state === 'SUCCESS' && update.installed_version) {
      setDevices(current => current.map(device => (
        String(device.id) === String(messageDeviceId)
          ? { ...device, firmware_version: update.installed_version }
          : device
      )))
    }
  }, [])

  const websocketEnabled = Boolean(
    authenticated &&
    dashboardVisible &&
    selectedDeviceId &&
    selectedDevice?.is_enabled !== false
  )
  const {
    connectionStatus,
    reconnectAttempt
  } = useDeviceWebSocket({
    deviceId: selectedDeviceId,
    enabled: websocketEnabled,
    onReading: applyLiveReading,
    onDeviceStatus: applyLiveDeviceStatus,
    onAlert: applyLiveAlert,
    onFirmwareUpdate: applyLiveFirmwareUpdate,
    onUnauthorized: logout
  })
  const pollingInterval = pollingIntervalForConnection(connectionStatus)

  const handleCreateDevice = useCallback(async deviceData => {
    const created = await apiRequest('/devices', {
      method: 'POST',
      body: JSON.stringify(deviceData)
    })
    const { api_key: apiKey, ...publicDevice } = created
    try {
      const refreshedDevices = await apiRequest('/devices')
      setDevices(Array.isArray(refreshedDevices) ? refreshedDevices : [publicDevice])
    } catch {
      setDevices(current => [
        ...current.filter(device => device.id !== publicDevice.id),
        publicDevice
      ])
    }
    setSelectedDeviceId(String(created.id))
    clearDeviceData()
    setLoading(true)
    setError('')
    setAddDeviceOpen(false)
    setCreatedDeviceCredentials({
      name: created.name,
      apiKey
    })
    return created
  }, [clearDeviceData])

  const handleEditDevice = useCallback(async (deviceId, values) => {
    const updated = await apiRequest(`/devices/${deviceId}`, {
      method: 'PATCH',
      body: JSON.stringify(values)
    })
    setDevices(current => current.map(device =>
      device.id === updated.id ? updated : device
    ))
    setEditingDevice(null)
    return updated
  }, [])

  const handleRotateDeviceKey = useCallback(async deviceId => {
    const rotated = await apiRequest(`/devices/${deviceId}/rotate-key`, {
      method: 'POST'
    })
    const refreshed = await apiRequest(`/devices/${deviceId}`)
    setDevices(current => current.map(device =>
      device.id === refreshed.id ? refreshed : device
    ))
    setDeviceAction(null)
    setCreatedDeviceCredentials({
      name: rotated.name,
      apiKey: rotated.api_key,
      eyebrow: 'KEY ROTATED',
      title: 'New device key created'
    })
    return rotated
  }, [])

  const handleSetDeviceEnabled = useCallback(async deviceId => {
    const action = deviceAction?.action
    const updated = await apiRequest(
      `/devices/${deviceId}/${action === 'enable' ? 'enable' : 'disable'}`,
      { method: 'POST' }
    )
    setDevices(current => current.map(device =>
      device.id === updated.id ? updated : device
    ))
    setDeviceAction(null)
    return updated
  }, [deviceAction])

  const handleDeleteDevice = useCallback(async deviceId => {
    await apiRequest(`/devices/${deviceId}`, { method: 'DELETE' })
    const refreshedDevices = await apiRequest('/devices')
    const ownedDevices = Array.isArray(refreshedDevices) ? refreshedDevices : []
    setDevices(ownedDevices)
    setSelectedDeviceId(current => {
      if (String(current) !== String(deviceId)) return current
      return String(ownedDevices[0]?.id || '')
    })
    if (String(selectedDeviceId) === String(deviceId) || ownedDevices.length === 0) {
      clearDeviceData()
    }
    setDeletingDevice(null)
  }, [clearDeviceData, selectedDeviceId])

  const fetchAlerts = useCallback(async signal => {
    const data = await apiRequest('/alerts?limit=200', { signal })
    setAlerts(Array.isArray(data) ? data : [])
  }, [])

  const fetchAlertPreferences = useCallback(async (deviceId, signal) => {
    if (!deviceId) {
      setAlertPreferences([])
      return
    }
    const data = await apiRequest(
      `/devices/${deviceId}/alert-preferences`,
      { signal }
    )
    setAlertPreferences(Array.isArray(data) ? data : [])
  }, [])

  const handleAcknowledgeAlert = useCallback(async alertId => {
    const updated = await apiRequest(`/alerts/${alertId}/acknowledge`, {
      method: 'POST'
    })
    setAlerts(current => current.map(item => (
      item.id === updated.id ? updated : item
    )))
  }, [])

  const handleMarkAllAlertsRead = useCallback(async () => {
    await apiRequest('/alerts/read-all', { method: 'POST' })
    const readAt = new Date().toISOString()
    setAlerts(current => current.map(item => (
      item.read_at ? item : { ...item, read_at: readAt }
    )))
  }, [])

  const handleSaveAlertPreference = useCallback(async (alertType, values) => {
    if (!selectedDeviceId) return null
    const updated = await apiRequest(
      `/devices/${selectedDeviceId}/alert-preferences/${alertType}`,
      {
        method: 'PUT',
        body: JSON.stringify(values)
      }
    )
    setAlertPreferences(current => current.map(item => (
      item.id === updated.id ? updated : item
    )))
    return updated
  }, [selectedDeviceId])

  const handleBrowserNotificationPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      setNotificationPermission('unsupported')
      return
    }
    if (Notification.permission === 'denied') {
      setNotificationPermission('denied')
      return
    }
    const permission = await Notification.requestPermission()
    setNotificationPermission(permission)
  }, [])

  const handleOpenAlertDevice = useCallback(deviceId => {
    selectDevice(deviceId)
    setActivePage('dashboard')
    setAlertsOpen(false)
  }, [selectDevice])

  useEffect(() => {
    if (!authenticated || !dashboardVisible) return undefined
    onUnauthorized(logout)
    const controller = new AbortController()
    apiRequest('/auth/me', { signal: controller.signal })
      .then(setCurrentUser)
      .then(() => apiRequest('/devices', { signal: controller.signal }))
      .then(data => {
        const ownedDevices = Array.isArray(data) ? data : []
        setDevices(ownedDevices)
        setSelectedDeviceId(current => {
          const currentIsOwned = ownedDevices.some(
            device => String(device.id) === String(current)
          )
          return currentIsOwned ? current : String(ownedDevices[0]?.id || '')
        })
        if (ownedDevices.length === 0) {
          setLatest(null)
          setStats(null)
          setAverage(null)
          setHighest(null)
          setHistory([])
          statsRef.current = null
          seenReadingIdsRef.current = new Set()
        }
        setBackendStatus('connected')
        setError('')
      })
      .catch(fetchError => {
        if (fetchError.code !== 'aborted') {
          setBackendStatus(
            ['network', 'timeout', 'server_error', 'not_ready'].includes(fetchError.code)
              ? 'unavailable'
              : 'connected'
          )
          setError(getApiErrorMessage(fetchError))
        }
      })
      .finally(() => setLoading(false))
    return () => {
      controller.abort()
      onUnauthorized(null)
    }
  }, [authenticated, dashboardVisible, logout])

  useEffect(() => {
    if (!authenticated || !dashboardVisible) return undefined
    const controller = new AbortController()
    const load = () => fetchAlerts(controller.signal).catch(fetchError => {
      if (!['aborted', 'session_expired', 'invalid_token'].includes(fetchError.code)) {
        console.warn('Alert refresh failed:', getApiErrorMessage(fetchError))
      }
    })
    load()
    const interval = window.setInterval(load, 30_000)
    return () => {
      controller.abort()
      window.clearInterval(interval)
    }
  }, [authenticated, dashboardVisible, fetchAlerts])

  useEffect(() => {
    if (!authenticated || !dashboardVisible) return undefined
    const controller = new AbortController()
    const load = window.setTimeout(() => {
      fetchAlertPreferences(selectedDeviceId, controller.signal).catch(fetchError => {
        if (!['aborted', 'session_expired', 'invalid_token'].includes(fetchError.code)) {
          console.warn('Alert rule refresh failed:', getApiErrorMessage(fetchError))
        }
      })
    }, 0)
    return () => {
      controller.abort()
      window.clearTimeout(load)
    }
  }, [
    authenticated,
    dashboardVisible,
    selectedDeviceId,
    fetchAlertPreferences
  ])

  useEffect(() => {
    if (!authenticated || !dashboardVisible || !selectedDeviceId) return undefined
    const controller = new AbortController()
    const initialFetch = setTimeout(() => fetchData(controller.signal), 0)
    const interval = setInterval(
      () => fetchData(controller.signal),
      pollingInterval
    )
    return () => {
      controller.abort()
      clearTimeout(initialFetch)
      clearInterval(interval)
    }
  }, [
    selectedDeviceId,
    authenticated,
    dashboardVisible,
    fetchData,
    pollingInterval
  ])

  function handleLogin(authData) {
    localStorage.setItem(TOKEN_KEY, authData.access_token)
    localStorage.setItem(USER_KEY, JSON.stringify(authData.user))
    setCurrentUser(authData.user)
    setAuthenticated(true)
    setError('')
    navigate('/dashboard', { replace: true })
  }

  if (pathname === '/') {
    return (
      <RouteTransition routeKey={pathname}>
        <LandingPage authenticated={authenticated} />
      </RouteTransition>
    )
  }

  if (pathname === '/login' || pathname === '/register') {
    if (authenticated) return <Redirect to="/dashboard" />

    const initialMode = pathname === '/register' ? 'register' : 'login'
    return (
      <RouteTransition routeKey={pathname}>
        <LoginScreen
          key={pathname}
          initialMode={initialMode}
          onLogin={handleLogin}
          onModeChange={mode => navigate(mode === 'register' ? '/register' : '/login')}
          onBack={() => navigate('/')}
        />
      </RouteTransition>
    )
  }

  if (pathname !== '/dashboard') return <Redirect to="/" />
  if (!authenticated) return <Redirect to="/login" />

  return (
    <RouteTransition routeKey={pathname}>
    <div className="application-background">
      <div className={`app-shell ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
        <Sidebar
          activePage={activePage}
          setActivePage={setActivePage}
          logout={logout}
          currentUser={currentUser}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
        />

        <main className="main-content">
          <Topbar
            devices={devices}
            selectedDeviceId={selectedDeviceId}
            setSelectedDeviceId={selectDevice}
            deviceStatus={deviceStatus}
            connectionStatus={connectionStatus}
            reconnectAttempt={reconnectAttempt}
            backendStatus={backendStatus}
            onAddDevice={() => setAddDeviceOpen(true)}
            unreadAlertCount={unreadAlertCount}
            onOpenAlerts={() => setAlertsOpen(true)}
          />

          <AnimatePresence mode="wait">
          <motion.div
            key={activePage}
            className="page-transition"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            {activePage === 'dashboard' && (
              <DashboardPage
                selectedDevice={selectedDevice}
                deviceOnline={deviceOnline}
                deviceStatus={deviceStatus}
                connectionStatus={connectionStatus}
                backendStatus={backendStatus}
                loading={loading}
                error={error}
                latest={latest}
                stats={stats}
                average={average}
                highest={highest}
                studyScore={studyScore}
                alert={alert}
                recommendations={recommendations}
                history={history}
                refresh={fetchData}
                currentUser={currentUser}
                onAddDevice={() => setAddDeviceOpen(true)}
                pollingInterval={pollingInterval}
              />
            )}

            {activePage === 'analytics' && (
              <AnalyticsPage
                selectedDevice={selectedDevice}
                history={history}
              />
            )}

            {activePage === 'devices' && (
              <DevicesPage
                devices={devices}
                selectedDeviceId={selectedDeviceId}
                setSelectedDeviceId={selectDevice}
                statusNow={statusNow}
                onAddDevice={() => setAddDeviceOpen(true)}
                onEditDevice={setEditingDevice}
                onDeviceAction={(device, action) => setDeviceAction({ device, action })}
                onDeleteDevice={setDeletingDevice}
                firmwareUpdates={firmwareUpdates}
              />
            )}

            {activePage === 'settings' && (
              <SettingsPage
                currentUser={currentUser}
                selectedDevice={selectedDevice}
                deviceOnline={deviceOnline}
                lastSuccessfulFetch={lastSuccessfulFetch}
              />
            )}
          </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <AddDeviceModal
        open={addDeviceOpen}
        onClose={() => setAddDeviceOpen(false)}
        onCreate={handleCreateDevice}
      />
      <DeviceKeyModal
        credentials={createdDeviceCredentials}
        onDone={() => setCreatedDeviceCredentials(null)}
      />
      <EditDeviceModal
        key={editingDevice?.id || 'edit-closed'}
        device={editingDevice}
        onClose={() => setEditingDevice(null)}
        onSave={handleEditDevice}
      />
      <DeviceActionModal
        key={`${deviceAction?.action || 'action'}-${deviceAction?.device?.id || 'closed'}`}
        device={deviceAction?.device}
        action={deviceAction?.action}
        onClose={() => setDeviceAction(null)}
        onConfirm={deviceAction?.action === 'rotate'
          ? handleRotateDeviceKey
          : handleSetDeviceEnabled}
      />
      <DeleteDeviceModal
        key={deletingDevice?.id || 'delete-closed'}
        device={deletingDevice}
        onClose={() => setDeletingDevice(null)}
        onDelete={handleDeleteDevice}
      />
      <AlertsCenter
        open={alertsOpen}
        onClose={() => setAlertsOpen(false)}
        alerts={alerts}
        preferences={alertPreferences}
        selectedDevice={selectedDevice}
        notificationPermission={notificationPermission}
        onRequestBrowserPermission={handleBrowserNotificationPermission}
        onAcknowledge={handleAcknowledgeAlert}
        onMarkAllRead={handleMarkAllAlertsRead}
        onOpenDevice={handleOpenAlertDevice}
        onSavePreference={handleSaveAlertPreference}
      />
    </div>
    </RouteTransition>
  )
}

function RouteTransition({ routeKey, children }) {
  const reducedMotion = useReducedMotion()

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        className="route-frame"
        key={routeKey}
        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 8, filter: 'blur(5px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6, filter: 'blur(3px)' }}
        transition={{ duration: reducedMotion ? 0 : 0.38, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

function LoginScreen({ onLogin, initialMode = 'login', onModeChange, onBack }) {
  const [mode, setMode] = useState(initialMode)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const registering = mode === 'register'

  async function handleSubmit(event) {
    event.preventDefault()

    if (registering && username.trim().length < 2) {
      setFormError('Username must contain at least 2 characters.')
      return
    }

    if (!email.trim()) {
      setFormError('Enter your email address.')
      return
    }

    if (password.length < 8) {
      setFormError('Password must contain at least 8 characters.')
      return
    }

    setSubmitting(true)
    setFormError('')

    try {
      const endpoint = registering ? '/auth/register' : '/auth/login'
      const body = registering
        ? { username: username.trim(), email: email.trim(), password }
        : { email: email.trim(), password }

      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
        auth: false
      })
      onLogin(data)
    } catch (error) {
      setFormError(error.message || 'Unable to connect to the backend.')
    } finally {
      setSubmitting(false)
    }
  }

  function switchMode() {
    const nextMode = mode === 'login' ? 'register' : 'login'
    setMode(nextMode)
    onModeChange?.(nextMode)
    setFormError('')
  }

  return (
    <div className="login-page">
      <div className="login-background-grid" aria-hidden="true" />
      <div className="login-auth-orbit" aria-hidden="true"><i /><i /><i /></div>

      <main className="login-shell">
        <section className="login-hero">
          <header className="login-brand">
            <div className="brand-icon">SD</div>
            <div>
              <strong>Smart Dorm</strong>
              <span>Environmental intelligence</span>
            </div>
          </header>

          <div className="login-hero-content">
            <p className="login-eyebrow">PRIVATE ENVIRONMENTAL DATA</p>
            <h1>Return to a room you understand.</h1>
            <p className="login-hero-description">
              Your live conditions, history, and device controls stay connected
              to one secure account.
            </p>
            <div className="login-device-visual" aria-hidden="true">
              <div className="login-device-screen">
                <span>ROOM 214</span>
                <strong>72.4°</strong>
                <small>43% HUMIDITY</small>
              </div>
              <i />
            </div>
          </div>

          <div className="login-trust-line">
            <span><i />Encrypted session</span>
            <span>Account-scoped readings</span>
          </div>
        </section>

        <section className="login-access">
          <button type="button" className="login-back-button" onClick={onBack}>
            <span aria-hidden="true">←</span> Overview
          </button>

          <div className="login-form-card">
            <div className="login-card-heading">
              <p className="login-eyebrow">{registering ? 'BEGIN MONITORING' : 'DASHBOARD ACCESS'}</p>
              <h2>{registering ? 'Create your space.' : 'Welcome back.'}</h2>
              <p>
                {registering
                  ? 'Create a secure account for your monitor and its sensor history.'
                  : 'Sign in to continue to your environmental dashboard.'}
              </p>
            </div>

            <form onSubmit={handleSubmit}>
              {registering && (
                <label>
                  <span>Username</span>

                  <div className="login-input-group">
                    <input
                      type="text"
                      placeholder="Vivaan"
                      value={username}
                      onChange={event => setUsername(event.target.value)}
                      autoComplete="username"
                    />
                  </div>
                </label>
              )}

              <label>
                <span>Email address</span>

                <div className="login-input-group">
                  <input
                    type="email"
                    placeholder="user@example.com"
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    autoComplete="email"
                  />
                </div>
              </label>

              <label>
                <span>Password</span>

                <div className="login-input-group">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete={registering ? 'new-password' : 'current-password'}
                  />

                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(current => !current)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>

              {formError && <p className="form-error">{formError}</p>}

              <button type="submit" className="login-submit" disabled={submitting}>
                <span>
                  {submitting
                    ? 'Connecting...'
                    : registering
                      ? 'Create account'
                      : 'Open dashboard'}
                </span>
                <span className="login-submit-arrow">→</span>
              </button>
            </form>

            <button type="button" className="logout-button" onClick={switchMode}>
              {registering
                ? 'Already have an account? Sign in'
                : 'New here? Create an account'}
            </button>

            <p className="login-privacy-note">
              Passwords are hashed. Dashboard requests use authenticated JWT sessions.
            </p>
          </div>
        </section>
      </main>
    </div>
  )
}

function Sidebar({
  activePage,
  setActivePage,
  logout,
  currentUser,
  collapsed,
  setCollapsed
}) {
  const links = [
    { id: 'dashboard', label: 'Overview', icon: '01' },
    { id: 'analytics', label: 'Analytics', icon: '02' },
    { id: 'devices', label: 'Devices', icon: '03' },
    { id: 'settings', label: 'Settings', icon: '04' }
  ]

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-icon">SD</div>

        <div>
          <strong>Smart Dorm</strong>
          <span>Assistant</span>
        </div>
        <button
          type="button"
          className="sidebar-collapse"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed(current => !current)}
        >
          {collapsed ? '→' : '←'}
        </button>
      </div>

      <nav className="sidebar-navigation">
        <p className="sidebar-label">WORKSPACE</p>

        {links.map(link => (
          <button
            key={link.id}
            className={activePage === link.id ? 'nav-item active' : 'nav-item'}
            onClick={() => setActivePage(link.id)}
            title={collapsed ? link.label : undefined}
          >
            <span className="nav-icon">{link.icon}</span>
            <span>{link.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="user-card">
          <div className="user-avatar">{getInitials(currentUser?.username)}</div>

          <div>
            <strong>{currentUser?.username || 'User'}</strong>
            <span>{currentUser?.email || 'Signed in'}</span>
          </div>
        </div>

        <button className="logout-button" onClick={logout} aria-label="Log out">
          <span>Log out</span>
          <i aria-hidden="true">↗</i>
        </button>
      </div>
    </aside>
  )
}

function Topbar({
  devices,
  selectedDeviceId,
  setSelectedDeviceId,
  deviceStatus,
  connectionStatus,
  reconnectAttempt,
  backendStatus,
  onAddDevice,
  unreadAlertCount,
  onOpenAlerts
}) {
  const hasSelectedDevice = Boolean(selectedDeviceId)
  const transport = getTransportStatus({
    hasSelectedDevice,
    deviceStatus,
    connectionStatus,
    reconnectAttempt,
    backendStatus
  })

  return (
    <header className="topbar">
      <div>
        <p>SMART DORM / LIVE WORKSPACE</p>
        <h2>Environmental control</h2>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="notification-bell"
          onClick={onOpenAlerts}
          aria-label={`${unreadAlertCount} unread alerts`}
          title="Open alerts"
        >
          <span aria-hidden="true">!</span>
          {unreadAlertCount > 0 && (
            <strong>{Math.min(unreadAlertCount, 99)}</strong>
          )}
        </button>
        <div className={`transport-status ${transport.state}`} title={transport.detail}>
          <span />
          {transport.label}
        </div>
        <div className={`status ${deviceStatus.state}`}>
          <span />
          {hasSelectedDevice ? `Device ${deviceStatus.label.toLowerCase()}` : 'No device selected'}
        </div>

        <select
          value={selectedDeviceId}
          onChange={event => setSelectedDeviceId(event.target.value)}
        >
          <option value="">Select a device</option>
          {devices.map(device => (
            <option value={device.id} key={device.id}>
              {device.name}
            </option>
          ))}
        </select>
        <button className="topbar-add-device" type="button" onClick={onAddDevice}>
          <span aria-hidden="true">+</span>
          Add Monitor
        </button>
      </div>
    </header>
  )
}

function DashboardPage({
  selectedDevice,
  deviceOnline,
  deviceStatus,
  connectionStatus,
  backendStatus,
  loading,
  error,
  latest,
  stats,
  average,
  highest,
  studyScore,
  alert,
  recommendations,
  history,
  refresh,
  currentUser,
  onAddDevice,
  pollingInterval
}) {
  if (!selectedDevice) {
    return (
      <PageContainer>
        <section className="empty-device">
          <div>SD</div>
          <p className="eyebrow">NO DEVICES YET</p>
          <h1>Add your first monitor</h1>
          <p>Create your first Smart Dorm monitor.</p>
          <button className="empty-device-add" type="button" onClick={onAddDevice}>
            <span aria-hidden="true">+</span>
            Add Monitor
          </button>
        </section>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <section className="page-heading dashboard-heading">
        <div>
          <p className="eyebrow">LIVE ROOM / {selectedDevice.location || 'UNASSIGNED'}</p>
          <h1>Good afternoon,<br />{currentUser?.username || 'User'}.</h1>
          <p>
            Your room at a glance, with the context behind every reading.
          </p>
        </div>

        <button className="refresh-button" onClick={() => refresh()}>
          <span>Refresh</span><i aria-hidden="true">↻</i>
        </button>
      </section>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => refresh()}>Retry</button>
        </div>
      )}
      {!loading && !error && !latest && (
        <div className="error-banner">
          No readings yet — configure your ESP32 using the device key.
        </div>
      )}
      {selectedDevice.is_enabled === false && (
        <div className="error-banner">
          This device is disabled. Historical readings remain available, but new ingestion is blocked.
        </div>
      )}

      <section className="dashboard-hero stagger-card">
        <div className="dashboard-score">
          <span className="dashboard-score__ring" style={{ '--score': `${studyScore * 3.6}deg` }}>
            <strong>{studyScore}</strong><small>/100</small>
          </span>
          <div>
            <p className="eyebrow">ENVIRONMENT SCORE</p>
            <h2>{studyScore >= 80 ? 'Ready for focus.' : 'A few adjustments will help.'}</h2>
            <p>Calculated from the latest temperature, humidity, light, and noise readings.</p>
          </div>
        </div>
        <div className="dashboard-device-brief">
          <div>
            <span className={deviceOnline ? 'device-beacon online' : 'device-beacon'}><i /></span>
            <p>ACTIVE MONITOR</p>
          </div>
          <h3>{selectedDevice.name}</h3>
          <p>{selectedDevice.location || 'No location set'} · ESP32 Environment Monitor</p>
          <dl>
            <div><dt>Status</dt><dd className={deviceOnline ? 'green-text' : 'red-text'}>{deviceStatus.label}</dd></div>
            <div><dt>Last seen</dt><dd>{formatLastSeen(selectedDevice.last_seen)}</dd></div>
            <div><dt>Readings</dt><dd>{formatNumber(stats?.count)}</dd></div>
          </dl>
        </div>
      </section>

      {alert && (
        <section className={`condition-banner ${alert.type} stagger-card`}>
          <div>
            <span className="condition-icon">{alert.icon}</span>

            <div>
              <strong>{alert.title}</strong>
              <p>{alert.message}</p>
            </div>
          </div>

          <span>Latest room assessment</span>
        </section>
      )}

      <section className="metric-grid">
        <MetricCard
          label="Temperature"
          value={loading ? '—' : formatValue(latest?.temperature, '°F')}
          detail={`Average ${formatValue(
            average?.average_temperature,
            '°F'
          )}`}
          icon="01"
          tone="temperature"
        />

        <MetricCard
          label="Humidity"
          value={loading ? '—' : formatValue(latest?.humidity, '%')}
          detail={`Average ${formatValue(average?.average_humidity, '%')}`}
          icon="02"
          tone="humidity"
        />

        <MetricCard
          label="Light level"
          value={loading ? '—' : formatNumber(latest?.light)}
          detail={`Average ${formatNumber(average?.average_light)}`}
          icon="03"
          tone="light"
        />

        <MetricCard
          label="Noise level"
          value={loading ? '—' : formatNumber(latest?.noise)}
          detail={`Average ${formatNumber(average?.average_noise)}`}
          icon="04"
          tone="noise"
        />
      </section>

      <section className="dashboard-story">
        <Chart
          title="Room temperature"
          subtitle="The latest movement across your recorded history"
          data={history}
          dataKey="temperature"
          stroke="#8eabff"
          unit="°F"
          featured
        />
        <RecommendationsCard recommendations={recommendations} />
      </section>

      <section className="detail-grid dashboard-detail-rail">
        <DetailCard
          label="Highest temperature"
          value={formatValue(highest?.highest_temperature, '°F')}
        />
        <DetailCard
          label="Refresh interval"
          value={
            connectionStatus === 'live'
              ? `${Math.round(pollingInterval / 1000)}s reconciliation`
              : `${Math.round(pollingInterval / 1000)}s polling fallback`
          }
        />
        <DetailCard
          label="Backend"
          value={backendStatus === 'unavailable' ? 'Unavailable' : 'Connected'}
        />
        <DetailCard label="History window" value="24 hours" />
      </section>
    </PageContainer>
  )
}

function AnalyticsPage({ selectedDevice, history }) {
  const [metric, setMetric] = useState('temperature')
  const metricConfig = {
    temperature: { label: 'Temperature', unit: '°F', stroke: '#8eabff' },
    humidity: { label: 'Humidity', unit: '%', stroke: '#7ccac3' },
    light: { label: 'Light', unit: '', stroke: '#d7b071' },
    noise: { label: 'Noise', unit: '', stroke: '#c9969e' }
  }
  const config = metricConfig[metric]
  const readings = history
    .map(item => Number(item[metric]))
    .filter(value => Number.isFinite(value))
  const averageValue = readings.length
    ? readings.reduce((sum, value) => sum + value, 0) / readings.length
    : null
  const currentValue = readings.at(-1)
  const previousValue = readings.at(-2)
  const change = Number.isFinite(currentValue) && Number.isFinite(previousValue)
    ? currentValue - previousValue
    : null

  if (!selectedDevice) {
    return (
      <PageContainer>
        <section className="empty-device"><h1>No device selected</h1></section>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <section className="analytics-heading">
        <div>
          <p className="eyebrow">24-HOUR HISTORY</p>
          <h1>Read the room<br />over time.</h1>
        </div>
        <p>
          Explore one signal at a time to see how {selectedDevice.name} changes
          throughout the day.
        </p>
      </section>

      <nav className="metric-filter" aria-label="Select a sensor metric">
        {Object.entries(metricConfig).map(([key, item], index) => (
          <button
            type="button"
            className={metric === key ? 'active' : ''}
            onClick={() => setMetric(key)}
            key={key}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            {item.label}
          </button>
        ))}
      </nav>

      <section className="analytics-focus">
        <Chart
          title={config.label}
          subtitle={`Recorded by ${selectedDevice.name}`}
          data={history}
          dataKey={metric}
          stroke={config.stroke}
          unit={config.unit}
          featured
        />
        <aside className="analytics-inspector">
          <p>SELECTED SIGNAL</p>
          <strong>{formatValue(currentValue, config.unit)}</strong>
          <span className={change >= 0 ? 'is-rising' : 'is-falling'}>
            {Number.isFinite(change) ? `${change >= 0 ? '↑' : '↓'} ${Math.abs(change).toFixed(1)}${config.unit}` : 'No comparison'}
          </span>
          <dl>
            <div><dt>Average</dt><dd>{formatValue(averageValue, config.unit)}</dd></div>
            <div><dt>Lowest</dt><dd>{formatValue(readings.length ? Math.min(...readings) : null, config.unit)}</dd></div>
            <div><dt>Highest</dt><dd>{formatValue(readings.length ? Math.max(...readings) : null, config.unit)}</dd></div>
            <div><dt>Samples</dt><dd>{readings.length}</dd></div>
          </dl>
        </aside>
      </section>

      <section className="reading-stream">
        <header><span>RECENT READING STREAM</span><span>Newest first</span></header>
        {history.slice(-5).reverse().map((item, index) => (
          <div key={item.id ?? index}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <strong>{formatValue(item[metric], config.unit)}</strong>
            <small>{item.timestamp ? new Date(item.timestamp).toLocaleString() : `Reading ${item.id ?? '—'}`}</small>
          </div>
        ))}
      </section>
    </PageContainer>
  )
}

function DevicesPage({
  devices,
  selectedDeviceId,
  setSelectedDeviceId,
  statusNow,
  onAddDevice,
  onEditDevice,
  onDeviceAction,
  onDeleteDevice,
  firmwareUpdates
}) {
  return (
    <PageContainer>
      <section className="devices-heading">
        <div>
          <p className="eyebrow">HARDWARE LIBRARY</p>
          <h1>Your physical<br />connection.</h1>
          <p>Choose the monitor that supplies live readings to this workspace.</p>
        </div>
        <button className="devices-add-button" type="button" onClick={onAddDevice}>
          <span aria-hidden="true">+</span>
          Add Device
        </button>
      </section>

      <section className="devices-workbench">
        {devices.map((device, index) => {
          const deviceStatus = getDeviceStatus(device, statusNow)
          const selected = String(device.id) === String(selectedDeviceId)

          return (
            <article
              className={`device-card stagger-card ${
                selected ? 'selected' : ''
              }`}
              style={{ animationDelay: `${index * 100}ms` }}
              key={device.id}
            >
              <div className="device-card-visual" aria-hidden="true">
                <div className="device-card-monitor">
                  <span>SD</span><i />
                </div>
                <small>{device.device_type || 'ESP32'} / UNIT {String(index + 1).padStart(2, '0')}</small>
              </div>
              <div className="device-card-content">
                <div className={`status ${deviceStatus.state}`}>
                  <span />
                  {deviceStatus.label}
                </div>
                <h3>{device.name}</h3>
                <p>{device.location || 'No room assigned'}</p>
                <dl>
                  <div><dt>Hardware</dt><dd>{device.device_type || 'ESP32'}</dd></div>
                  <div><dt>Created</dt><dd>{formatDeviceDate(device.created_at)}</dd></div>
                  <div><dt>Firmware</dt><dd>{device.firmware_version || 'Not reported'}</dd></div>
                  <div><dt>Last seen</dt><dd>{formatLastSeen(device.last_seen)}</dd></div>
                  <div><dt>Wi-Fi signal</dt><dd>{formatWifiRssi(device.wifi_rssi)}</dd></div>
                  <div><dt>Uptime</dt><dd>{formatUptime(device.uptime_seconds)}</dd></div>
                  <div><dt>Buffered</dt><dd>{device.buffered_reading_count ?? 0}</dd></div>
                  <div><dt>Oldest queued</dt><dd>{
                    device.oldest_buffered_age_seconds == null
                      ? '—'
                      : `${device.oldest_buffered_age_seconds}s`
                  }</dd></div>
                  <div><dt>Dropped</dt><dd>{device.dropped_reading_count ?? 0}</dd></div>
                  <div><dt>Retry state</dt><dd>{device.retry_state || 'idle'}</dd></div>
                </dl>
                <FirmwareControls
                  device={device}
                  liveUpdate={firmwareUpdates[String(device.id)]}
                />
              </div>

              <div className="device-card-actions">
                <button
                  className={selected ? 'device-button selected' : 'device-button'}
                  onClick={() => setSelectedDeviceId(String(device.id))}
                >
                  {selected ? <><i />Currently selected</> : <>Use this monitor <span>→</span></>}
                </button>
                <div className="device-management-actions">
                  <button type="button" onClick={() => onEditDevice(device)}>Edit</button>
                  <button type="button" onClick={() => onDeviceAction(device, 'rotate')}>Rotate key</button>
                  <button
                    type="button"
                    onClick={() => onDeviceAction(
                      device,
                      device.is_enabled === false ? 'enable' : 'disable'
                    )}
                  >
                    {device.is_enabled === false ? 'Enable' : 'Disable'}
                  </button>
                  <button className="danger" type="button" onClick={() => onDeleteDevice(device)}>Delete</button>
                </div>
              </div>
            </article>
          )
        })}
      </section>

      {devices.length === 0 && (
        <section className="device-empty-state">
          <span>SD</span>
          <div>
            <h2>No monitors connected.</h2>
            <p>Create your first Smart Dorm monitor.</p>
            <button className="devices-add-button" type="button" onClick={onAddDevice}>
              <span aria-hidden="true">+</span>
              Add Device
            </button>
          </div>
        </section>
      )}

      <aside className="device-enrollment-note">
        <span>CONNECTING NEW HARDWARE</span>
        <p>A device key is shown once when a monitor is created. Add it to your ESP32 firmware before uploading.</p>
        <strong>One-time secure key <i>✓</i></strong>
      </aside>
    </PageContainer>
  )
}

function SettingsPage({
  currentUser,
  selectedDevice,
  deviceOnline,
  lastSuccessfulFetch
}) {
  const pipeline = [
    ['ESP32 monitor', deviceOnline ? 'Transmitting' : 'Awaiting signal', deviceOnline],
    ['FastAPI service', 'Authenticated', true],
    ['PostgreSQL history', 'Persistent storage', true],
    ['React workspace', 'Current session', true]
  ]

  return (
    <PageContainer>
      <section className="settings-heading">
        <div>
          <p className="eyebrow">WORKSPACE SETTINGS</p>
          <h1>Account and<br />system health.</h1>
        </div>
        <span className="settings-health"><i />Services operational</span>
      </section>

      <section className="settings-layout">
        <article className="settings-account">
          <p className="eyebrow">SIGNED-IN ACCOUNT</p>
          <div className="settings-avatar">{getInitials(currentUser?.username)}</div>
          <h2>{currentUser?.username || 'User'}</h2>
          <p>{currentUser?.email || 'Signed in'}</p>
          <dl>
            <div><dt>Session</dt><dd>JWT authenticated</dd></div>
            <div><dt>Data access</dt><dd>Account scoped</dd></div>
            <div><dt>Active device</dt><dd>{selectedDevice?.name || 'None selected'}</dd></div>
            <div><dt>Last sync</dt><dd>{formatTime(lastSuccessfulFetch)}</dd></div>
          </dl>
        </article>

        <div className="settings-pipeline">
          <header><span>SYSTEM PATH</span><span>Live diagnostics</span></header>
          {pipeline.map(([title, copy, healthy], index) => (
            <article key={title}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <i className={healthy ? 'healthy' : ''} />
              <div><strong>{title}</strong><small>{copy}</small></div>
              <em>{healthy ? 'Ready' : 'Offline'}</em>
            </article>
          ))}
        </div>
      </section>

      <section className="settings-security">
        <div><span>AUTHENTICATION</span><strong>Hashed passwords + JWT</strong></div>
        <div><span>DEVICE ACCESS</span><strong>Per-device API key</strong></div>
        <div><span>TRANSPORT</span><strong>HTTP / JSON on local network</strong></div>
      </section>
    </PageContainer>
  )
}

function PageContainer({ children }) {
  return <div className="page-container">{children}</div>
}

function MetricCard({ label, value, detail, icon, tone }) {
  const pending = value === '—'

  return (
    <article className={`metric-card stagger-card ${pending ? 'is-loading' : ''}`} aria-busy={pending}>
      <div className={`metric-icon ${tone}`}>{icon}</div>

      <div>
        <span>{label}</span>
        <strong>{pending ? <i className="skeleton-line" /> : value}</strong>
        <p>{detail}</p>
      </div>
    </article>
  )
}

function RecommendationsCard({ recommendations }) {
  return (
    <article className="panel-card stagger-card">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SMART INSIGHTS</p>
          <h3>Recommendations</h3>
        </div>
      </div>

      <div className="recommendation-list">
        {recommendations.map(recommendation => (
          <div className="recommendation-item" key={recommendation.title}>
            <span>{recommendation.icon}</span>

            <div>
              <strong>{recommendation.title}</strong>
              <p>{recommendation.message}</p>
            </div>
          </div>
        ))}
      </div>
    </article>
  )
}

function Chart({ title, subtitle, data, dataKey, stroke, unit, featured = false }) {
  const recentData = Array.isArray(data) ? data.slice(-30) : []

  return (
    <article className={`chart-card stagger-card ${featured ? 'is-featured' : ''}`}>
      <div className="chart-heading">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>

        <span>Last {recentData.length} readings</span>
      </div>

      <div className="chart-container">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={1}
          minHeight={1}
          initialDimension={{ width: 800, height: featured ? 390 : 320 }}
        >
          <LineChart data={recentData}>
            <CartesianGrid
              strokeDasharray="4 4"
              vertical={false}
              stroke="rgba(148, 163, 184, 0.14)"
            />

            <XAxis
              dataKey="id"
              tick={{ fill: '#687890', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />

            <YAxis
              tick={{ fill: '#687890', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={45}
            />

            <Tooltip
              contentStyle={{
                background: '#11151b',
                border: '1px solid rgba(255,255,255,.14)',
                borderRadius: '10px',
                color: '#f8fafc'
              }}
              formatter={value => [`${value}${unit}`, title]}
            />

            <Line
              type="monotone"
              dataKey={dataKey}
              stroke={stroke}
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 5 }}
              animationDuration={900}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </article>
  )
}

function DetailCard({ label, value }) {
  return (
    <article className="detail-card stagger-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  )
}

function calculateStudyScore(data) {
  let score = 100

  const temperature = Number(data.temperature ?? 0)
  const humidity = Number(data.humidity ?? 0)
  const noise = Number(data.noise ?? 0)
  const light = Number(data.light ?? 0)

  if (temperature > 85 || temperature < 60) score -= 30
  else if (temperature > 80 || temperature < 65) score -= 15

  if (humidity > 70 || humidity < 25) score -= 20
  else if (humidity > 60 || humidity < 35) score -= 10

  if (noise > 60) score -= 25
  else if (noise > 40) score -= 10

  if (light > 0 && light < 300) score -= 20

  return Math.max(score, 0)
}

function createAlert(data) {
  if (data.temperature > 85) {
    return {
      type: 'danger',
      icon: '!',
      title: 'High temperature detected',
      message: 'Consider cooling the room or improving air circulation.'
    }
  }

  if (data.humidity > 70) {
    return {
      type: 'warning',
      icon: '!',
      title: 'High humidity detected',
      message: 'Ventilation may improve comfort and reduce moisture.'
    }
  }

  if (data.noise > 60) {
    return {
      type: 'warning',
      icon: '!',
      title: 'High noise detected',
      message: 'The environment may be too loud for focused work.'
    }
  }

  if (data.light > 0 && data.light < 300) {
    return {
      type: 'warning',
      icon: '!',
      title: 'Low light detected',
      message: 'Increase lighting to create a better study environment.'
    }
  }

  return {
    type: 'success',
    icon: '✓',
    title: 'Room conditions look good',
    message: 'The current environment is suitable for studying.'
  }
}

function createRecommendations(data) {
  return [
    data.temperature > 80
      ? {
          icon: 'T',
          title: 'Cool the room',
          message: 'A cooler temperature may improve comfort.'
        }
      : {
          icon: 'T',
          title: 'Temperature is stable',
          message: 'No temperature adjustment is necessary.'
        },

    data.noise > 60
      ? {
          icon: 'N',
          title: 'Reduce background noise',
          message: 'Close the door or use headphones.'
        }
      : {
          icon: 'N',
          title: 'Noise level looks good',
          message: 'The room currently supports focused work.'
        },

    data.light > 0 && data.light < 300
      ? {
          icon: 'L',
          title: 'Increase lighting',
          message: 'Use a desk lamp or open the blinds.'
        }
      : {
          icon: 'L',
          title: 'Lighting is acceptable',
          message: 'No lighting adjustment is necessary.'
        }
  ]
}

function getInitials(name) {
  if (!name) return 'U'

  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || 'U'
}

function getDeviceStatus(device, now = Date.now()) {
  if (!device) return { state: 'neutral', label: 'No device selected' }
  if (device.is_enabled === false) return { state: 'disabled', label: 'Disabled' }
  if (!device.last_seen) return { state: 'never', label: 'Never connected' }
  const lastSeen = new Date(device.last_seen).getTime()
  if (!Number.isFinite(lastSeen)) return { state: 'never', label: 'Never connected' }
  return now - lastSeen < 30000
    ? { state: 'online', label: 'Online' }
    : { state: 'offline', label: 'Offline' }
}

function getTransportStatus({
  hasSelectedDevice,
  deviceStatus,
  connectionStatus,
  reconnectAttempt,
  backendStatus
}) {
  if (!hasSelectedDevice) {
    return {
      state: 'idle',
      label: 'No device selected',
      detail: 'Select a monitor to start live updates.'
    }
  }
  if (deviceStatus.state === 'disabled') {
    return {
      state: 'disabled',
      label: 'Device disabled',
      detail: 'Live transport is paused while this device is disabled.'
    }
  }
  if (connectionStatus === 'live') {
    return {
      state: 'live',
      label: 'Live',
      detail: 'Dashboard updates arrive immediately over WebSocket.'
    }
  }
  if (backendStatus === 'unavailable') {
    return {
      state: 'unavailable',
      label: 'Backend unavailable',
      detail: 'Historical data remains visible while the app reconnects.'
    }
  }
  if (connectionStatus === 'connecting') {
    return {
      state: 'connecting',
      label: 'Connecting…',
      detail: 'Opening the live dashboard connection.'
    }
  }
  if (connectionStatus === 'reconnecting') {
    return {
      state: 'reconnecting',
      label: `Reconnecting…${reconnectAttempt ? ` ${reconnectAttempt}` : ''}`,
      detail: 'Polling fallback is active until live updates recover.'
    }
  }
  if (connectionStatus === 'unauthorized') {
    return {
      state: 'unauthorized',
      label: 'Live access unavailable',
      detail: 'This session cannot subscribe to the selected device.'
    }
  }
  return {
    state: 'fallback',
    label: 'Polling fallback',
    detail: 'The dashboard is refreshing over HTTP.'
  }
}

function mergeHistoryReading(history, reading, limit = 500) {
  const rows = Array.isArray(history) ? history : []
  if (rows.some(row => String(row.id) === String(reading.id))) return rows
  return [...rows, reading]
    .sort((left, right) => {
      const timeDifference =
        new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime()
      return timeDifference || Number(left.id) - Number(right.id)
    })
    .slice(-limit)
}

function addReadingToStats(current, reading) {
  const previousCount = Number(current?.count || 0)
  const count = previousCount + 1

  const metric = (name, value) => {
    const number = Number(value)
    const previous = current?.[name]
    if (!Number.isFinite(number)) {
      return previous || { avg: null, min: null, max: null }
    }
    const previousAverage = Number(previous?.avg)
    return {
      avg: previousCount && Number.isFinite(previousAverage)
        ? ((previousAverage * previousCount) + number) / count
        : number,
      min: Number.isFinite(Number(previous?.min))
        ? Math.min(Number(previous.min), number)
        : number,
      max: Number.isFinite(Number(previous?.max))
        ? Math.max(Number(previous.max), number)
        : number
    }
  }

  return {
    count,
    temperature: metric('temperature', reading.temperature),
    humidity: metric('humidity', reading.humidity),
    light: metric('light', reading.light),
    noise: metric('noise', reading.noise)
  }
}

function formatDeviceDate(value) {
  if (!value) return 'Unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}

function formatLastSeen(value) {
  if (!value) return 'Never connected'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Never connected'
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (elapsedSeconds < 10) return 'Just now'
  if (elapsedSeconds < 60) return `${elapsedSeconds} seconds ago`
  const minutes = Math.floor(elapsedSeconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

function formatWifiRssi(value) {
  if (!Number.isFinite(value)) return 'Not reported'
  const quality = value >= -55 ? 'Excellent' : value >= -67 ? 'Good' : value >= -75 ? 'Fair' : 'Weak'
  return `${value} dBm · ${quality}`
}

function formatUptime(value) {
  if (!Number.isFinite(value)) return 'Not reported'
  const days = Math.floor(value / 86400)
  const hours = Math.floor((value % 86400) / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  if (days) return `${days}d ${hours}h`
  if (hours) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function formatValue(value, suffix = '') {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number.toFixed(1)}${suffix}`
}

function formatNumber(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'

  return number.toLocaleString(undefined, {
    maximumFractionDigits: 1
  })
}

function formatTime(date) {
  if (!date) return 'Waiting for data'

  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  })
}

export default App
