import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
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
  DeleteDeviceModal,
  DeviceActionModal,
  EditDeviceModal
} from './components/DeviceOnboarding'
import { DeviceOnboardingWizard } from './components/OnboardingWizard'
import {
  PendingSharingInvitations,
  ShareMonitorModal
} from './components/DeviceSharing'
import { AlertsCenter } from './components/AlertsCenter'
import { alertLabel } from './components/alertLabels'
import { FirmwareControls } from './components/FirmwareControls'
import { getDeviceStatus, greetingForDate } from './dashboardUtils'
import {
  MaskedText,
  PageTransition,
  Reveal,
  StaggerGroup,
  StaggerItem
} from './motion/MotionPrimitives'
import { MOTION } from './motion/tokens'

const SensorChart = lazy(() => import('./components/SensorChart'))

function App() {
  const { navigate, pathname } = useRouter()
  usePointerGlow()
  const reducedMotion = useReducedMotion()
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
  const [resumeOnboardingDeviceId, setResumeOnboardingDeviceId] = useState(null)
  const [onboardingLiveUpdate, setOnboardingLiveUpdate] = useState(null)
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
  const [sharingDevice, setSharingDevice] = useState(null)
  const [sharingInvitations, setSharingInvitations] = useState([])
  const [acceptingInvitationId, setAcceptingInvitationId] = useState('')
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
    setOnboardingLiveUpdate(null)
    setAddDeviceOpen(false)
    setResumeOnboardingDeviceId(null)
    setEditingDevice(null)
    setDeletingDevice(null)
    setDeviceAction(null)
    setAlerts([])
    setAlertPreferences([])
    setAlertsOpen(false)
    setFirmwareUpdates({})
    setSharingDevice(null)
    setSharingInvitations([])
    setAcceptingInvitationId('')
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

  const applyLiveOnboarding = useCallback((update, messageDeviceId) => {
    setOnboardingLiveUpdate({
      ...update,
      device_id: messageDeviceId
    })
    if (update.status === 'connected') {
      setDevices(current => current.map(device => (
        String(device.id) === String(messageDeviceId)
          ? {
              ...device,
              status: 'online',
              firmware_version: update.firmware_version || device.firmware_version
            }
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
    onOnboarding: applyLiveOnboarding,
    onUnauthorized: logout
  })
  const pollingInterval = pollingIntervalForConnection(connectionStatus)

  const handleOnboardingCreated = useCallback(async onboarding => {
    const publicDevice = onboarding.device
    try {
      const refreshedDevices = await apiRequest('/devices')
      setDevices(Array.isArray(refreshedDevices) ? refreshedDevices : [publicDevice])
    } catch {
      setDevices(current => [
        ...current.filter(device => device.id !== publicDevice.id),
        publicDevice
      ])
    }
    setSelectedDeviceId(String(publicDevice.id))
    clearDeviceData()
    setLoading(true)
    setError('')
    setOnboardingLiveUpdate(onboarding)
    setResumeOnboardingDeviceId(null)
    return onboarding
  }, [clearDeviceData])

  const openNewDeviceSetup = useCallback(() => {
    setResumeOnboardingDeviceId(null)
    setOnboardingLiveUpdate(null)
    setAddDeviceOpen(true)
  }, [])

  const resumeDeviceSetup = useCallback(deviceId => {
    setResumeOnboardingDeviceId(deviceId)
    setOnboardingLiveUpdate(null)
    setAddDeviceOpen(true)
  }, [])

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
    const onboarding = await apiRequest(
      `/devices/${deviceId}/onboarding/rotate-credential`,
      {
      method: 'POST'
      }
    )
    setDeviceAction(null)
    setResumeOnboardingDeviceId(null)
    setOnboardingLiveUpdate(onboarding)
    setAddDeviceOpen(true)
    return onboarding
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

  const refreshSharingInvitations = useCallback(async signal => {
    const data = await apiRequest('/sharing/invitations', { signal })
    setSharingInvitations(Array.isArray(data) ? data : [])
  }, [])

  const handleAcceptSharingInvitation = useCallback(async invitationId => {
    setAcceptingInvitationId(invitationId)
    try {
      await apiRequest(`/sharing/invitations/${invitationId}/accept`, {
        method: 'POST'
      })
      const [refreshedDevices, refreshedInvitations] = await Promise.all([
        apiRequest('/devices'),
        apiRequest('/sharing/invitations')
      ])
      setDevices(Array.isArray(refreshedDevices) ? refreshedDevices : [])
      setSharingInvitations(
        Array.isArray(refreshedInvitations) ? refreshedInvitations : []
      )
    } catch (acceptError) {
      setError(getApiErrorMessage(acceptError))
    } finally {
      setAcceptingInvitationId('')
    }
  }, [])

  const handleLeaveSharedDevice = useCallback(async deviceId => {
    await apiRequest(`/devices/${deviceId}/sharing/leave`, { method: 'POST' })
    const refreshed = await apiRequest('/devices')
    const nextDevices = Array.isArray(refreshed) ? refreshed : []
    setDevices(nextDevices)
    if (String(selectedDeviceId) === String(deviceId)) {
      selectDevice(nextDevices[0]?.id || '')
    }
  }, [selectDevice, selectedDeviceId])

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
    const load = () => refreshSharingInvitations(controller.signal).catch(
      invitationError => {
        if (!['aborted', 'session_expired', 'invalid_token'].includes(invitationError.code)) {
          setError(getApiErrorMessage(invitationError))
        }
      }
    )
    load()
    const interval = window.setInterval(load, 60_000)
    return () => {
      controller.abort()
      window.clearInterval(interval)
    }
  }, [authenticated, dashboardVisible, refreshSharingInvitations])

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
    if (
      !selectedDeviceId ||
      !selectedDevice?.id ||
      selectedDevice.access_role === 'viewer'
    ) {
      const clear = window.setTimeout(() => setAlertPreferences([]), 0)
      return () => window.clearTimeout(clear)
    }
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
    selectedDevice?.id,
    selectedDevice?.access_role,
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
      <PageTransition routeKey={pathname}>
        <LandingPage authenticated={authenticated} />
      </PageTransition>
    )
  }

  if (pathname === '/login' || pathname === '/register') {
    if (authenticated) return <Redirect to="/dashboard" />

    const initialMode = pathname === '/register' ? 'register' : 'login'
    return (
      <PageTransition routeKey={pathname}>
        <LoginScreen
          key={pathname}
          initialMode={initialMode}
          onLogin={handleLogin}
          onModeChange={mode => navigate(mode === 'register' ? '/register' : '/login')}
          onBack={() => navigate('/')}
        />
      </PageTransition>
    )
  }

  if (pathname !== '/dashboard') return <Redirect to="/" />
  if (!authenticated) return <Redirect to="/login" />

  return (
    <PageTransition routeKey={pathname}>
    <div className="application-background">
      <a className="skip-link" href="#workspace-main">Skip to main content</a>
      <div className={`app-shell ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
        <Sidebar
          activePage={activePage}
          setActivePage={setActivePage}
          logout={logout}
          currentUser={currentUser}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
        />

        <main className="main-content" id="workspace-main" tabIndex="-1">
          <Topbar
            devices={devices}
            selectedDeviceId={selectedDeviceId}
            setSelectedDeviceId={selectDevice}
            deviceStatus={deviceStatus}
            connectionStatus={connectionStatus}
            reconnectAttempt={reconnectAttempt}
            backendStatus={backendStatus}
            onAddDevice={openNewDeviceSetup}
            unreadAlertCount={unreadAlertCount}
            onOpenAlerts={() => setAlertsOpen(true)}
            alertsOpen={alertsOpen}
          />

          <AnimatePresence mode="wait">
          <motion.div
            key={activePage}
            className="page-transition"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
            transition={{
              duration: reducedMotion ? 0 : MOTION.duration.route,
              ease: MOTION.ease
            }}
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
                onAddDevice={openNewDeviceSetup}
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
                onAddDevice={openNewDeviceSetup}
                onResumeDevice={resumeDeviceSetup}
                onEditDevice={setEditingDevice}
                onDeviceAction={(device, action) => setDeviceAction({ device, action })}
                onDeleteDevice={setDeletingDevice}
                onShareDevice={setSharingDevice}
                onLeaveDevice={handleLeaveSharedDevice}
                firmwareUpdates={firmwareUpdates}
                sharingInvitations={sharingInvitations}
                onAcceptInvitation={handleAcceptSharingInvitation}
                acceptingInvitationId={acceptingInvitationId}
              />
            )}

            {activePage === 'settings' && (
              <SettingsPage
                currentUser={currentUser}
                selectedDevice={selectedDevice}
                deviceStatus={deviceStatus}
                backendStatus={backendStatus}
                connectionStatus={connectionStatus}
                lastSuccessfulFetch={lastSuccessfulFetch}
              />
            )}
          </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <DeviceOnboardingWizard
        open={addDeviceOpen}
        onClose={() => {
          setAddDeviceOpen(false)
          setResumeOnboardingDeviceId(null)
        }}
        onSessionCreated={handleOnboardingCreated}
        liveUpdate={onboardingLiveUpdate}
        resumeDeviceId={resumeOnboardingDeviceId}
        existingDevices={devices}
        onOpenDashboard={deviceId => {
          selectDevice(deviceId)
          setActivePage('dashboard')
        }}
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
      <ShareMonitorModal
        key={sharingDevice?.id || 'sharing-closed'}
        device={sharingDevice}
        onClose={() => setSharingDevice(null)}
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
    </PageTransition>
  )
}

function LoginScreen({ onLogin, initialMode = 'login', onModeChange, onBack }) {
  const reducedMotion = useReducedMotion()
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
      setFormError(getApiErrorMessage(error))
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
      <motion.div
        className="login-background-grid"
        aria-hidden="true"
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reducedMotion ? 0 : MOTION.duration.slow }}
      />
      <motion.div
        className="login-auth-orbit"
        aria-hidden="true"
        initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: reducedMotion ? 0 : 1.1, ease: MOTION.ease }}
      ><i /><i /><i /></motion.div>

      <main className="login-shell">
        <section className="login-hero">
          <Reveal as="header" className="login-brand" direction="down" distance={14} blur={4} trigger="mount">
            <div className="brand-icon">SD</div>
            <div>
              <strong>Smart Dorm</strong>
              <span>Environmental intelligence</span>
            </div>
          </Reveal>

          <StaggerGroup className="login-hero-content" trigger="mount" delay={0.08} stagger={0.1}>
            <StaggerItem as="p" className="login-eyebrow" direction="left" distance={18}>
              PRIVATE ENVIRONMENTAL DATA
            </StaggerItem>
            <MaskedText
              as="h1"
              lines={['Return to a room', 'you understand.']}
              trigger="mount"
              delay={0.08}
              ariaLabel="Return to a room you understand."
            />
            <StaggerItem as="p" className="login-hero-description" direction="up" distance={16}>
              Your live conditions, history, and device controls stay connected
              to one secure account.
            </StaggerItem>
            <StaggerItem className="login-device-visual" direction="scale" blur={7} aria-hidden="true">
              <div className="login-device-screen">
                <span>ROOM 214</span>
                <strong>72.4°</strong>
                <small>43% HUMIDITY</small>
              </div>
              <i />
            </StaggerItem>
          </StaggerGroup>

          <Reveal className="login-trust-line" direction="up" distance={12} trigger="mount" delay={0.42}>
            <span><i />Encrypted session</span>
            <span>Account-scoped readings</span>
          </Reveal>
        </section>

        <Reveal
          as="section"
          className="login-access"
          direction="right"
          distance={24}
          trigger="mount"
          delay={0.08}
        >
          <button type="button" className="login-back-button" onClick={onBack}>
            <span aria-hidden="true">←</span> Overview
          </button>

          <Reveal className="login-form-card" direction="up" distance={22} trigger="mount" delay={0.14}>
            <StaggerGroup className="login-card-heading" trigger="mount" stagger={0.07}>
              <StaggerItem as="p" className="login-eyebrow" direction="left" distance={12}>
                {registering ? 'BEGIN MONITORING' : 'DASHBOARD ACCESS'}
              </StaggerItem>
              <StaggerItem as="h2" direction="up" distance={14}>
                {registering ? 'Create your space.' : 'Welcome back.'}
              </StaggerItem>
              <StaggerItem as="p" direction="fade" blur={5}>
                {registering
                  ? 'Create a secure account for your monitor and its sensor history.'
                  : 'Sign in to continue to your environmental dashboard.'}
              </StaggerItem>
            </StaggerGroup>

            <StaggerGroup
              as="form"
              onSubmit={handleSubmit}
              aria-busy={submitting}
              aria-describedby={formError ? 'login-form-error' : undefined}
              trigger="mount"
              delay={0.16}
              stagger={0.075}
            >
              {registering && (
                <StaggerItem as="label" direction="up" distance={12}>
                  <span>Username</span>

                  <div className="login-input-group">
                    <input
                      type="text"
                      placeholder="Vivaan"
                      value={username}
                      onChange={event => setUsername(event.target.value)}
                      autoComplete="username"
                      required
                      minLength={2}
                      maxLength={50}
                      aria-invalid={Boolean(formError && registering && username.trim().length < 2)}
                    />
                  </div>
                </StaggerItem>
              )}

              <StaggerItem as="label" direction="up" distance={12}>
                <span>Email address</span>

                <div className="login-input-group">
                  <input
                    type="email"
                    placeholder="user@example.com"
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    autoComplete="email"
                    required
                    maxLength={254}
                  />
                </div>
              </StaggerItem>

              <StaggerItem as="label" direction="up" distance={12}>
                <span>Password</span>

                <div className="login-input-group">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    aria-label="Password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete={registering ? 'new-password' : 'current-password'}
                    required
                    minLength={8}
                    maxLength={72}
                  />

                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(current => !current)}
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </StaggerItem>

              <AnimatePresence initial={false}>
                {formError && (
                  <motion.p
                    className="form-error"
                    id="login-form-error"
                    role="alert"
                    initial={reducedMotion ? false : { opacity: 0, y: -7, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: 'auto' }}
                    exit={reducedMotion ? undefined : { opacity: 0, y: -5, height: 0 }}
                    transition={{ duration: reducedMotion ? 0 : MOTION.duration.fast, ease: MOTION.ease }}
                  >
                    {formError}
                  </motion.p>
                )}
              </AnimatePresence>

              <StaggerItem
                as="button"
                type="submit"
                className="login-submit"
                disabled={submitting}
                aria-busy={submitting}
                direction="up"
                distance={10}
              >
                <span>
                  {submitting
                    ? 'Connecting...'
                    : registering
                      ? 'Create account'
                      : 'Open dashboard'}
                </span>
                <span className="login-submit-arrow">→</span>
              </StaggerItem>
            </StaggerGroup>

            <Reveal as="button" type="button" className="logout-button" onClick={switchMode} trigger="mount" delay={0.34} direction="fade" blur={3}>
              {registering
                ? 'Already have an account? Sign in'
                : 'New here? Create an account'}
            </Reveal>

            <Reveal as="p" className="login-privacy-note" trigger="mount" delay={0.4} direction="fade" blur={3}>
              Passwords are hashed. Dashboard requests use authenticated JWT sessions.
            </Reveal>
          </Reveal>
        </Reveal>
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
            aria-current={activePage === link.id ? 'page' : undefined}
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
  onOpenAlerts,
  alertsOpen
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
          aria-haspopup="dialog"
          aria-expanded={alertsOpen}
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
          aria-label="Active monitor"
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
  const reducedMotion = useReducedMotion()
  const [refreshing, setRefreshing] = useState(false)

  const refreshDashboard = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      await refresh()
    } finally {
      setRefreshing(false)
    }
  }

  if (!selectedDevice) {
    return (
      <PageContainer>
        <Reveal as="section" className="empty-device" direction="scale" trigger="mount">
          <div>SD</div>
          <p className="eyebrow">NO DEVICES YET</p>
          <h1>Add your first monitor</h1>
          <p>Create your first Smart Dorm monitor.</p>
          <button className="empty-device-add" type="button" onClick={onAddDevice}>
            <span aria-hidden="true">+</span>
            Add Monitor
          </button>
        </Reveal>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <StaggerGroup as="section" className="page-heading dashboard-heading" trigger="mount" stagger={0.09}>
        <StaggerItem direction="left" distance={22}>
          <p className="eyebrow">LIVE ROOM / {selectedDevice.location || 'UNASSIGNED'}</p>
          <h1>{greetingForDate()},<br />{currentUser?.username || 'User'}.</h1>
          <p>
            Your room at a glance, with the context behind every reading.
          </p>
        </StaggerItem>

        <StaggerItem
          as="button"
          className="refresh-button"
          onClick={refreshDashboard}
          disabled={refreshing}
          aria-busy={refreshing}
          direction="right"
          distance={18}
        >
          <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
          <i aria-hidden="true">↻</i>
        </StaggerItem>
      </StaggerGroup>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={refreshDashboard} disabled={refreshing}>
            {refreshing ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}
      {!loading && !error && !latest && (
        <div className="error-banner" role="status">
          No sensor readings yet. Complete the guided monitor setup to connect it.
        </div>
      )}
      {selectedDevice.is_enabled === false && (
        <div className="error-banner">
          This device is disabled. Historical readings remain available, but new ingestion is blocked.
        </div>
      )}

      <Reveal as="section" className="dashboard-hero" direction="scale" distance={20} blur={7} trigger="mount" delay={0.08}>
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
      </Reveal>

      <AnimatePresence initial={false}>
      {alert && (
        <motion.section
          className={`condition-banner ${alert.type}`}
          key={alert.type}
          initial={reducedMotion ? false : { opacity: 0, y: -10, height: 0 }}
          animate={{ opacity: 1, y: 0, height: 'auto' }}
          exit={reducedMotion ? undefined : { opacity: 0, y: -8, height: 0 }}
          transition={{ duration: reducedMotion ? 0 : MOTION.duration.route, ease: MOTION.ease }}
        >
          <div>
            <span className="condition-icon">{alert.icon}</span>

            <div>
              <strong>{alert.title}</strong>
              <p>{alert.message}</p>
            </div>
          </div>

          <span>Latest room assessment</span>
        </motion.section>
      )}
      </AnimatePresence>

      <StaggerGroup as="section" className="metric-grid" trigger="mount" delay={0.12} stagger={0.075}>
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
      </StaggerGroup>

      <StaggerGroup as="section" className="dashboard-story" trigger="mount" delay={0.14} stagger={0.1}>
        <Suspense fallback={<ChartLoadingCard title="Room temperature" />}>
          <SensorChart
            title="Room temperature"
            subtitle="The latest movement across your recorded history"
            data={history}
            dataKey="temperature"
            stroke="#8eabff"
            unit="°F"
            featured
          />
        </Suspense>
        <RecommendationsCard recommendations={recommendations} />
      </StaggerGroup>

      <StaggerGroup as="section" className="detail-grid dashboard-detail-rail" trigger="view" stagger={0.07}>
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
      </StaggerGroup>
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
        <Reveal as="section" className="empty-device" direction="scale" trigger="mount">
          <h1>No device selected</h1>
        </Reveal>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <StaggerGroup as="section" className="analytics-heading" trigger="mount" stagger={0.09}>
        <StaggerItem direction="left" distance={22}>
          <p className="eyebrow">24-HOUR HISTORY</p>
          <h1>Read the room<br />over time.</h1>
        </StaggerItem>
        <StaggerItem as="p" direction="right" distance={20}>
          Explore one signal at a time to see how {selectedDevice.name} changes
          throughout the day.
        </StaggerItem>
      </StaggerGroup>

      <StaggerGroup as="nav" className="metric-filter" aria-label="Select a sensor metric" trigger="mount" delay={0.1} stagger={0.055}>
        {Object.entries(metricConfig).map(([key, item], index) => (
          <StaggerItem
            as="button"
            type="button"
            className={metric === key ? 'active' : ''}
            onClick={() => setMetric(key)}
            key={key}
            aria-pressed={metric === key}
            direction="up"
            distance={12}
            blur={3}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            {item.label}
          </StaggerItem>
        ))}
      </StaggerGroup>

      <Reveal as="section" className="analytics-focus" direction="scale" distance={18} blur={6} trigger="mount" delay={0.16}>
        <Suspense fallback={<ChartLoadingCard title={config.label} />}>
          <SensorChart
            title={config.label}
            subtitle={`Recorded by ${selectedDevice.name}`}
            data={history}
            dataKey={metric}
            stroke={config.stroke}
            unit={config.unit}
            featured
          />
        </Suspense>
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
      </Reveal>

      <StaggerGroup as="section" className="reading-stream" stagger={0.055}>
        <StaggerItem as="header" direction="left" distance={14}><span>RECENT READING STREAM</span><span>Newest first</span></StaggerItem>
        {history.slice(-5).reverse().map((item, index) => (
          <StaggerItem key={item.id ?? index} direction="up" distance={12} blur={3}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <strong>{formatValue(item[metric], config.unit)}</strong>
            <small>{item.timestamp ? new Date(item.timestamp).toLocaleString() : `Reading ${item.id ?? '—'}`}</small>
          </StaggerItem>
        ))}
        {history.length === 0 && (
          <StaggerItem as="p" className="reading-stream-empty" role="status" direction="fade">
            No readings have arrived in this 24-hour window.
          </StaggerItem>
        )}
      </StaggerGroup>
    </PageContainer>
  )
}

function DevicesPage({
  devices,
  selectedDeviceId,
  setSelectedDeviceId,
  statusNow,
  onAddDevice,
  onResumeDevice,
  onEditDevice,
  onDeviceAction,
  onDeleteDevice,
  onShareDevice,
  onLeaveDevice,
  firmwareUpdates,
  sharingInvitations,
  onAcceptInvitation,
  acceptingInvitationId
}) {
  return (
    <PageContainer>
      <Reveal direction="down" distance={16} trigger="mount">
        <PendingSharingInvitations
          invitations={sharingInvitations}
          onAccept={onAcceptInvitation}
          acceptingId={acceptingInvitationId}
        />
      </Reveal>
      <StaggerGroup as="section" className="devices-heading" trigger="mount" stagger={0.09}>
        <StaggerItem direction="left" distance={22}>
          <p className="eyebrow">HARDWARE LIBRARY</p>
          <h1>Your physical<br />connection.</h1>
          <p>Choose the monitor that supplies live readings to this workspace.</p>
        </StaggerItem>
        <StaggerItem as="button" className="devices-add-button" type="button" onClick={onAddDevice} direction="right" distance={18}>
          <span aria-hidden="true">+</span>
          Add Device
        </StaggerItem>
      </StaggerGroup>

      <StaggerGroup as="section" className="devices-workbench" trigger="mount" delay={0.1} stagger={0.085}>
        <AnimatePresence initial={false}>
        {devices.map((device, index) => {
          const deviceStatus = getDeviceStatus(device, statusNow)
          const selected = String(device.id) === String(selectedDeviceId)
          const accessRole = device.access_role || 'owner'

          return (
            <StaggerItem
              as="article"
              className={`device-card ${
                selected ? 'selected' : ''
              }`}
              key={device.id}
              direction={index % 2 === 0 ? 'left' : 'right'}
              distance={24}
              blur={6}
              layout="position"
              exit={{ opacity: 0, scale: 0.98, transition: { duration: MOTION.duration.fast } }}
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
                {accessRole !== 'owner' && (
                  <span className="device-shared-role">
                    Shared · {accessRole}
                  </span>
                )}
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
                {accessRole === 'owner' && (
                  <FirmwareControls
                    device={device}
                    liveUpdate={firmwareUpdates[String(device.id)]}
                  />
                )}
              </div>

              <div className="device-card-actions">
                <button
                  className={selected ? 'device-button selected' : 'device-button'}
                  onClick={() => setSelectedDeviceId(String(device.id))}
                >
                  {selected ? <><i />Currently selected</> : <>Use this monitor <span>→</span></>}
                </button>
                <div className="device-management-actions">
                  {accessRole === 'owner' && !device.last_seen && (
                    <button type="button" onClick={() => onResumeDevice(device.id)}>
                      Finish setup
                    </button>
                  )}
                  {['owner', 'manager'].includes(accessRole) && (
                    <button type="button" onClick={() => onEditDevice(device)}>Edit</button>
                  )}
                  {accessRole === 'owner' ? (
                    <>
                      <button type="button" onClick={() => onShareDevice(device)}>Share</button>
                      <button type="button" onClick={() => onDeviceAction(device, 'rotate')}>Reconfigure securely</button>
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
                    </>
                  ) : (
                    <button className="danger" type="button" onClick={() => onLeaveDevice(device.id)}>
                      Leave shared monitor
                    </button>
                  )}
                </div>
              </div>
            </StaggerItem>
          )
        })}
        </AnimatePresence>
      </StaggerGroup>

      {devices.length === 0 && (
        <Reveal as="section" className="device-empty-state" direction="scale" trigger="mount">
          <span>SD</span>
          <div>
            <h2>No monitors connected.</h2>
            <p>Create your first Smart Dorm monitor.</p>
            <button className="devices-add-button" type="button" onClick={onAddDevice}>
              <span aria-hidden="true">+</span>
              Add Device
            </button>
          </div>
        </Reveal>
      )}

      <Reveal as="aside" className="device-enrollment-note" direction="up" distance={18}>
        <span>CONNECTING NEW HARDWARE</span>
        <p>Use the guided Wi-Fi or USB setup. Permanent device credentials never enter your browser.</p>
        <strong>Private one-time provisioning <i>✓</i></strong>
      </Reveal>
    </PageContainer>
  )
}

function SettingsPage({
  currentUser,
  selectedDevice,
  deviceStatus,
  backendStatus,
  connectionStatus,
  lastSuccessfulFetch
}) {
  const backendReady = backendStatus === 'connected'
  const backendUnavailable = backendStatus === 'unavailable'
  const deviceReady = deviceStatus.state === 'online'
  const hasDevice = Boolean(selectedDevice)
  const liveTransport = connectionStatus === 'live'
  const workspaceState = backendUnavailable
    ? { className: 'degraded', label: 'Service connection interrupted' }
    : !backendReady
      ? { className: 'pending', label: 'Checking workspace services' }
    : hasDevice && !deviceReady
      ? { className: 'attention', label: 'Monitor needs attention' }
      : { className: 'operational', label: 'Workspace operational' }

  const pipeline = [
    {
      title: 'ESP32 monitor',
      copy: hasDevice ? deviceStatus.label : 'No monitor selected',
      state: deviceReady ? 'healthy' : hasDevice ? 'attention' : 'idle',
      label: deviceReady ? 'Ready' : hasDevice ? deviceStatus.label : 'Idle'
    },
    {
      title: 'FastAPI service',
      copy: backendReady
        ? 'Authenticated API connected'
        : backendUnavailable
          ? 'Connection unavailable'
          : 'Checking connection',
      state: backendReady ? 'healthy' : backendUnavailable ? 'error' : 'idle',
      label: backendReady ? 'Ready' : backendUnavailable ? 'Offline' : 'Checking'
    },
    {
      title: 'PostgreSQL history',
      copy: backendReady && lastSuccessfulFetch
        ? `Last verified ${formatTime(lastSuccessfulFetch)}`
        : 'Awaiting a verified query',
      state: backendReady && lastSuccessfulFetch ? 'healthy' : 'idle',
      label: backendReady && lastSuccessfulFetch ? 'Ready' : 'Pending'
    },
    {
      title: 'Live transport',
      copy: liveTransport
        ? 'WebSocket live'
        : backendReady
          ? 'HTTP polling fallback'
          : 'Waiting for backend',
      state: liveTransport
        ? 'healthy'
        : backendReady
          ? 'attention'
          : backendUnavailable
            ? 'error'
            : 'idle',
      label: liveTransport
        ? 'Live'
        : backendReady
          ? 'Fallback'
          : backendUnavailable
            ? 'Offline'
            : 'Checking'
    }
  ]

  return (
    <PageContainer>
      <StaggerGroup as="section" className="settings-heading" trigger="mount" stagger={0.09}>
        <StaggerItem direction="left" distance={22}>
          <p className="eyebrow">WORKSPACE SETTINGS</p>
          <h1>Account and<br />system health.</h1>
        </StaggerItem>
        <StaggerItem as="span" className={`settings-health ${workspaceState.className}`} direction="right" distance={18}>
          <i />{workspaceState.label}
        </StaggerItem>
      </StaggerGroup>

      <StaggerGroup as="section" className="settings-layout" trigger="mount" delay={0.1} stagger={0.1}>
        <StaggerItem as="article" className="settings-account" direction="left" distance={24} blur={6}>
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
        </StaggerItem>

        <StaggerItem className="settings-pipeline" direction="right" distance={24} blur={6}>
          <header><span>SYSTEM PATH</span><span>Live diagnostics</span></header>
          <StaggerGroup className="settings-pipeline__stages" stagger={0.065}>
            {pipeline.map((item, index) => (
            <StaggerItem as="article" key={item.title} direction="right" distance={12} blur={3}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <i className={item.state} />
              <div><strong>{item.title}</strong><small>{item.copy}</small></div>
              <em>{item.label}</em>
            </StaggerItem>
            ))}
          </StaggerGroup>
        </StaggerItem>
      </StaggerGroup>

      <StaggerGroup as="section" className="settings-security" stagger={0.075}>
        <StaggerItem direction="up" distance={14}><span>AUTHENTICATION</span><strong>Hashed passwords + JWT</strong></StaggerItem>
        <StaggerItem direction="up" distance={14}><span>DEVICE ACCESS</span><strong>Per-device API key</strong></StaggerItem>
        <StaggerItem direction="up" distance={14}>
          <span>TRANSPORT</span>
          <strong>
            {window.location.protocol === 'https:'
              ? 'HTTPS + secure WebSocket'
              : 'Local HTTP development transport'}
          </strong>
        </StaggerItem>
      </StaggerGroup>
    </PageContainer>
  )
}

function PageContainer({ children }) {
  return <div className="page-container">{children}</div>
}

function MetricCard({ label, value, detail, icon, tone }) {
  const pending = value === '—'

  return (
    <StaggerItem as="article" className={`metric-card ${pending ? 'is-loading' : ''}`} aria-busy={pending} direction="scale" blur={5}>
      <div className={`metric-icon ${tone}`}>{icon}</div>

      <div>
        <span>{label}</span>
        <strong>{pending ? <i className="skeleton-line" /> : value}</strong>
        <p>{detail}</p>
      </div>
    </StaggerItem>
  )
}

function RecommendationsCard({ recommendations }) {
  return (
    <StaggerItem as="article" className="panel-card" direction="right" distance={20}>
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SMART INSIGHTS</p>
          <h3>Recommendations</h3>
        </div>
      </div>

      <StaggerGroup className="recommendation-list" stagger={0.065}>
        {recommendations.map(recommendation => (
          <StaggerItem className="recommendation-item" key={recommendation.title} direction="right" distance={12} blur={3}>
            <span>{recommendation.icon}</span>

            <div>
              <strong>{recommendation.title}</strong>
              <p>{recommendation.message}</p>
            </div>
          </StaggerItem>
        ))}
      </StaggerGroup>
    </StaggerItem>
  )
}

function ChartLoadingCard({ title }) {
  return (
    <StaggerItem as="article" className="chart-card is-featured" aria-busy="true" direction="left" distance={20}>
      <div className="chart-heading">
        <div>
          <h3>{title}</h3>
          <p>Loading chart module…</p>
        </div>
      </div>
      <div className="chart-loading" aria-hidden="true"><i /></div>
    </StaggerItem>
  )
}

function DetailCard({ label, value }) {
  return (
    <StaggerItem as="article" className="detail-card" direction="up" distance={14} blur={4}>
      <span>{label}</span>
      <strong>{value}</strong>
    </StaggerItem>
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
