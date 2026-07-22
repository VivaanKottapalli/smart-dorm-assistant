import { useEffect, useMemo, useState } from 'react'
import './App.css'

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts'

const API_BASE_URL = 'http://127.0.0.1:8000'

const DEVICES = [
  {
    id: 'dorm-main',
    name: "Dorm Environment Monitor",
    location: 'Demo Location',
    type: 'ESP32 Environment Monitor',
    real: true
  },
  {
    id: 'desk-demo',
    name: 'Study Desk Sensor',
    location: 'Demo Device',
    type: 'ESP32 Focus Monitor',
    real: false
  }
]

function App() {
  const [authenticated, setAuthenticated] = useState(
    localStorage.getItem('smartDormAuthenticated') === 'true'
  )

  const [activePage, setActivePage] = useState('dashboard')
  const [selectedDeviceId, setSelectedDeviceId] = useState('dorm-main')

  const [stats, setStats] = useState(null)
  const [latest, setLatest] = useState(null)
  const [average, setAverage] = useState(null)
  const [highest, setHighest] = useState(null)
  const [history, setHistory] = useState([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastSuccessfulFetch, setLastSuccessfulFetch] = useState(null)

  const selectedDevice = DEVICES.find(
    device => device.id === selectedDeviceId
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

  const deviceOnline = useMemo(() => {
    if (!selectedDevice?.real || !lastSuccessfulFetch) return false

    return Date.now() - lastSuccessfulFetch.getTime() < 15000
  }, [lastSuccessfulFetch, selectedDevice])

  async function fetchJson(endpoint) {
    const response = await fetch(`${API_BASE_URL}${endpoint}`)

    if (!response.ok) {
      throw new Error(`${endpoint} returned ${response.status}`)
    }

    return response.json()
  }

  async function fetchData() {
    if (!selectedDevice?.real) {
      setLoading(false)
      return
    }

    try {
      const [
        statsData,
        latestData,
        averageData,
        highestData,
        historyData
      ] = await Promise.all([
        fetchJson('/stats'),
        fetchJson('/latest'),
        fetchJson('/average'),
        fetchJson('/highest-temperature'),
        fetchJson('/history')
      ])

      setStats(statsData)
      setLatest(latestData)
      setAverage(averageData)
      setHighest(highestData)
      setHistory(Array.isArray(historyData) ? historyData : [])

      setLastSuccessfulFetch(new Date())
      setError('')
    } catch (fetchError) {
      console.error(fetchError)
      setError(
        'Unable to reach the backend. Make sure FastAPI and PostgreSQL are running.'
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setLoading(true)
    fetchData()

    const interval = setInterval(fetchData, 5000)

    return () => clearInterval(interval)
  }, [selectedDeviceId])

  function handleLogin() {
    localStorage.setItem('smartDormAuthenticated', 'true')
    setAuthenticated(true)
  }

  function logout() {
    localStorage.removeItem('smartDormAuthenticated')
    setAuthenticated(false)
  }

  if (!authenticated) {
    return <LoginScreen onLogin={handleLogin} />
  }

  return (
    <div className="application-background">
      <div className="app-shell">
        <Sidebar
          activePage={activePage}
          setActivePage={setActivePage}
          logout={logout}
        />

        <main className="main-content">
          <Topbar
            selectedDeviceId={selectedDeviceId}
            setSelectedDeviceId={setSelectedDeviceId}
            deviceOnline={deviceOnline}
          />

          <div key={activePage} className="page-transition">
            {activePage === 'dashboard' && (
              <DashboardPage
                selectedDevice={selectedDevice}
                deviceOnline={deviceOnline}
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
                lastSuccessfulFetch={lastSuccessfulFetch}
                refresh={fetchData}
              />
            )}

            {activePage === 'analytics' && (
              <AnalyticsPage
                selectedDevice={selectedDevice}
                history={selectedDevice?.real ? history : []}
              />
            )}

            {activePage === 'devices' && (
              <DevicesPage
                selectedDeviceId={selectedDeviceId}
                setSelectedDeviceId={setSelectedDeviceId}
                deviceOnline={deviceOnline}
              />
            )}

            {activePage === 'system' && <SystemPage />}
          </div>
        </main>
      </div>
    </div>
  )
}

function LoginScreen({ onLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [formError, setFormError] = useState('')

  function handleSubmit(event) {
    event.preventDefault()

    if (!email.trim()) {
      setFormError('Enter your email address.')
      return
    }

    if (password.length < 6) {
      setFormError('Password must contain at least 6 characters.')
      return
    }

    setFormError('')
    onLogin()
  }

  return (
    <div className="login-page">
      <div className="login-background-grid" />
      <div className="login-glow login-glow-one" />
      <div className="login-glow login-glow-two" />

      <main className="login-shell">
        <section className="login-hero">
          <header className="login-brand login-swipe delay-one">
            <div className="brand-icon">SD</div>

            <div>
              <strong>Smart Dorm</strong>
              <span>Environmental intelligence</span>
            </div>
          </header>

          <div className="login-hero-content">
            <p className="login-eyebrow login-swipe delay-two">
              FULL-STACK IOT PLATFORM
            </p>

            <h1 className="login-swipe delay-three">
              Your room,
              <span> intelligently monitored.</span>
            </h1>

            <p className="login-hero-description login-swipe delay-four">
              A connected monitoring system combining ESP32 hardware,
              FastAPI, PostgreSQL, and a responsive React dashboard.
            </p>

            <div className="login-capabilities">
              <LoginCapability
                icon="01"
                title="Monitor"
                description="Live environmental readings"
                delay="delay-five"
              />

              <LoginCapability
                icon="02"
                title="Analyze"
                description="Historical sensor trends"
                delay="delay-six"
              />

              <LoginCapability
                icon="03"
                title="Improve"
                description="Actionable room insights"
                delay="delay-seven"
              />
            </div>
          </div>

          <div className="login-flow login-swipe delay-eight">
            <div>
              <span>ESP32</span>
              <small>Hardware</small>
            </div>

            <strong>→</strong>

            <div>
              <span>FastAPI</span>
              <small>Backend</small>
            </div>

            <strong>→</strong>

            <div>
              <span>PostgreSQL</span>
              <small>Storage</small>
            </div>

            <strong>→</strong>

            <div>
              <span>React</span>
              <small>Dashboard</small>
            </div>
          </div>
        </section>

        <section className="login-access">
          <div className="login-access-decoration" />

          <div className="login-form-card">
            <div className="login-card-icon">SD</div>

            <div className="login-card-heading">
              <p className="login-eyebrow">DASHBOARD ACCESS</p>
              <h2>Welcome back.</h2>
              <p>
                Sign in to manage your connected monitors and view room data.
              </p>
            </div>

            <form onSubmit={handleSubmit}>
              <label>
                Email address

                <div className="login-input-group">
                  <span>@</span>

                  <input
                    type="email"
                    placeholder="user@example.com"
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                  />
                </div>
              </label>

              <label>
                Password

                <div className="login-input-group">
                  <span>●</span>

                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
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

              <button type="submit" className="login-submit">
                <span>Open dashboard</span>
                <span className="login-submit-arrow">→</span>
              </button>
            </form>

            <div className="login-demo-message">
              <span>✓</span>

              <div>
                <strong>Demo authentication enabled</strong>
                <p>Real FastAPI authentication will be connected next.</p>
              </div>
            </div>
          </div>

          <p className="login-project-label">
            Computer Engineering · Embedded Systems · Full-Stack Development
          </p>
        </section>
      </main>
    </div>
  )
}

function LoginCapability({ icon, title, description, delay }) {
  return (
    <article className={`login-capability login-swipe ${delay}`}>
      <span>{icon}</span>

      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </article>
  )
}

function Sidebar({ activePage, setActivePage, logout }) {
  const links = [
    { id: 'dashboard', label: 'Dashboard', icon: '⌂' },
    { id: 'analytics', label: 'Analytics', icon: '⌁' },
    { id: 'devices', label: 'Devices', icon: '▣' },
    { id: 'system', label: 'System', icon: '⚙' }
  ]

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-icon">SD</div>

        <div>
          <strong>Smart Dorm</strong>
          <span>Assistant</span>
        </div>
      </div>

      <nav className="sidebar-navigation">
        <p className="sidebar-label">WORKSPACE</p>

        {links.map(link => (
          <button
            key={link.id}
            className={activePage === link.id ? 'nav-item active' : 'nav-item'}
            onClick={() => setActivePage(link.id)}
          >
            <span className="nav-icon">{link.icon}</span>
            <span>{link.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="user-card">
          <div className="user-avatar">VK</div>

          <div>
            <strong>User</strong>
            <span>User</span>
          </div>
        </div>

        <button className="logout-button" onClick={logout}>
          Log out
        </button>
      </div>
    </aside>
  )
}

function Topbar({
  selectedDeviceId,
  setSelectedDeviceId,
  deviceOnline
}) {
  return (
    <header className="topbar">
      <div>
        <p>SMART DORM ASSISTANT</p>
        <h2>Environmental Control Center</h2>
      </div>

      <div className="topbar-actions">
        <div className={deviceOnline ? 'status online' : 'status offline'}>
          <span />
          {deviceOnline ? 'Device online' : 'Device offline'}
        </div>

        <select
          value={selectedDeviceId}
          onChange={event => setSelectedDeviceId(event.target.value)}
        >
          {DEVICES.map(device => (
            <option value={device.id} key={device.id}>
              {device.name}
            </option>
          ))}
        </select>
      </div>
    </header>
  )
}

function DashboardPage({
  selectedDevice,
  deviceOnline,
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
  lastSuccessfulFetch,
  refresh
}) {
  if (!selectedDevice.real) {
    return (
      <PageContainer>
        <EmptyDeviceState device={selectedDevice} />
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <section className="page-heading dashboard-heading">
        <div>
          <p className="eyebrow">LIVE DASHBOARD</p>
          <h1>Good afternoon, Vivaan</h1>
          <p>
            Latest environmental information from {selectedDevice.name}.
          </p>
        </div>

        <button className="refresh-button" onClick={refresh}>
          Refresh data
        </button>
      </section>

      {error && <div className="error-banner">{error}</div>}

      <section className="device-summary stagger-card">
        <div className="device-summary-name">
          <div className="device-icon">⌁</div>

          <div>
            <h3>{selectedDevice.name}</h3>
            <p>
              {selectedDevice.location} · {selectedDevice.type}
            </p>
          </div>
        </div>

        <div className="summary-values">
          <SummaryValue
            label="Status"
            value={deviceOnline ? 'Online' : 'Offline'}
            className={deviceOnline ? 'green-text' : 'red-text'}
          />

          <SummaryValue
            label="Last synchronized"
            value={formatTime(lastSuccessfulFetch)}
          />

          <SummaryValue
            label="Total readings"
            value={formatNumber(stats?.total_readings)}
          />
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

          <span>{studyScore}/100 focus score</span>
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
          icon="T"
          tone="blue"
        />

        <MetricCard
          label="Humidity"
          value={loading ? '—' : formatValue(latest?.humidity, '%')}
          detail={`Average ${formatValue(average?.average_humidity, '%')}`}
          icon="H"
          tone="cyan"
        />

        <MetricCard
          label="Light level"
          value={loading ? '—' : formatNumber(latest?.light)}
          detail={`Average ${formatNumber(average?.average_light)}`}
          icon="L"
          tone="yellow"
        />

        <MetricCard
          label="Noise level"
          value={loading ? '—' : formatNumber(latest?.noise)}
          detail={`Average ${formatNumber(average?.average_noise)}`}
          icon="N"
          tone="pink"
        />
      </section>

      <section className="two-column-layout">
        <FocusScoreCard score={studyScore} />
        <RecommendationsCard recommendations={recommendations} />
      </section>

      <section className="two-column-layout">
        <Chart
          title="Temperature trend"
          subtitle="Recent temperature readings"
          data={history}
          dataKey="temperature"
          stroke="#60a5fa"
          unit="°F"
        />

        <Chart
          title="Humidity trend"
          subtitle="Recent humidity readings"
          data={history}
          dataKey="humidity"
          stroke="#22d3ee"
          unit="%"
        />
      </section>

      <section className="detail-grid">
        <DetailCard
          label="Highest recorded temperature"
          value={formatValue(highest?.highest_temperature, '°F')}
        />

        <DetailCard label="Refresh interval" value="5 seconds" />
        <DetailCard label="Data persistence" value="PostgreSQL" />
      </section>
    </PageContainer>
  )
}

function AnalyticsPage({ selectedDevice, history }) {
  if (!selectedDevice.real) {
    return (
      <PageContainer>
        <EmptyDeviceState device={selectedDevice} />
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      <CenteredPageHeading
        eyebrow="ANALYTICS"
        title="Historical sensor data"
        description="Review environmental changes recorded by your ESP32."
      />

      <section className="analytics-grid">
        <Chart
          title="Temperature"
          subtitle="Degrees Fahrenheit"
          data={history}
          dataKey="temperature"
          stroke="#60a5fa"
          unit="°F"
        />

        <Chart
          title="Humidity"
          subtitle="Relative humidity"
          data={history}
          dataKey="humidity"
          stroke="#22d3ee"
          unit="%"
        />

        <Chart
          title="Light"
          subtitle="Relative light reading"
          data={history}
          dataKey="light"
          stroke="#facc15"
          unit=""
        />

        <Chart
          title="Noise"
          subtitle="Relative noise reading"
          data={history}
          dataKey="noise"
          stroke="#fb7185"
          unit=""
        />
      </section>
    </PageContainer>
  )
}

function DevicesPage({
  selectedDeviceId,
  setSelectedDeviceId,
  deviceOnline
}) {
  return (
    <PageContainer>
      <CenteredPageHeading
        eyebrow="DEVICES"
        title="Connected monitors"
        description="View and select the environmental devices connected to your account."
      />

      <section className="devices-grid">
        {DEVICES.map((device, index) => {
          const online = device.real && deviceOnline
          const selected = device.id === selectedDeviceId

          return (
            <article
              className={`device-card stagger-card ${
                selected ? 'selected' : ''
              }`}
              style={{ animationDelay: `${index * 100}ms` }}
              key={device.id}
            >
              <div className="device-card-header">
                <div className="device-icon large">⌁</div>

                <div className={online ? 'status online' : 'status offline'}>
                  <span />
                  {online ? 'Online' : 'Offline'}
                </div>
              </div>

              <div className="device-card-content">
                <h3>{device.name}</h3>
                <p>{device.location}</p>

                <div className="device-hardware">
                  <span>Hardware</span>
                  <strong>{device.type}</strong>
                </div>
              </div>

              <button
                className={selected ? 'device-button selected' : 'device-button'}
                onClick={() => setSelectedDeviceId(device.id)}
              >
                {selected ? 'Currently selected' : 'Select device'}
              </button>
            </article>
          )
        })}
      </section>

      <p className="page-note">
        The Study Desk Sensor is an offline demonstration device. Backend
        device IDs will enable real multi-device support.
      </p>
    </PageContainer>
  )
}

function SystemPage() {
  const technologies = [
    ['Frontend', 'React + Recharts'],
    ['Backend', 'FastAPI REST API'],
    ['Database', 'PostgreSQL + SQLAlchemy'],
    ['Embedded hardware', 'ESP32 + OLED'],
    ['Communication', 'Wi-Fi + HTTP + JSON'],
    ['Sensors', 'Temperature, humidity, light, and noise']
  ]

  return (
    <PageContainer>
      <CenteredPageHeading
        eyebrow="SYSTEM"
        title="Architecture and technology"
        description="The connected components powering Smart Dorm Assistant."
      />

      <section className="system-flow">
        <SystemNode title="Sensors" subtitle="Physical environment" />
        <span className="flow-arrow">→</span>
        <SystemNode title="ESP32" subtitle="Embedded firmware" />
        <span className="flow-arrow">→</span>
        <SystemNode title="FastAPI" subtitle="REST backend" />
        <span className="flow-arrow">→</span>
        <SystemNode title="PostgreSQL" subtitle="Persistent storage" />
        <span className="flow-arrow">→</span>
        <SystemNode title="React" subtitle="Live dashboard" />
      </section>

      <section className="system-grid">
        {technologies.map(([title, value], index) => (
          <article
            className="system-card stagger-card"
            style={{ animationDelay: `${index * 70}ms` }}
            key={title}
          >
            <span>{title}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>
    </PageContainer>
  )
}

function PageContainer({ children }) {
  return <div className="page-container">{children}</div>
}

function CenteredPageHeading({ eyebrow, title, description }) {
  return (
    <section className="centered-page-heading">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p>{description}</p>
    </section>
  )
}

function SummaryValue({ label, value, className = '' }) {
  return (
    <div>
      <span>{label}</span>
      <strong className={className}>{value}</strong>
    </div>
  )
}

function MetricCard({ label, value, detail, icon, tone }) {
  return (
    <article className="metric-card stagger-card">
      <div className={`metric-icon ${tone}`}>{icon}</div>

      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <p>{detail}</p>
      </div>
    </article>
  )
}

function FocusScoreCard({ score }) {
  const label =
    score >= 80 ? 'Excellent' : score >= 60 ? 'Fair' : 'Needs attention'

  return (
    <article className="panel-card stagger-card">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">STUDY ENVIRONMENT</p>
          <h3>Focus Score</h3>
        </div>

        <span className="score-label">{label}</span>
      </div>

      <div className="score-content">
        <div
          className="score-ring"
          style={{
            background: `conic-gradient(#38bdf8 ${
              score * 3.6
            }deg, #243047 0deg)`
          }}
        >
          <div>
            <strong>{score}</strong>
            <span>/100</span>
          </div>
        </div>

        <div>
          <h4>
            {score >= 80
              ? 'Your room is ready for focused work.'
              : 'A few adjustments may improve focus.'}
          </h4>

          <p>
            The score combines temperature, humidity, lighting, and noise.
          </p>
        </div>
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

function Chart({ title, subtitle, data, dataKey, stroke, unit }) {
  const recentData = Array.isArray(data) ? data.slice(-30) : []

  return (
    <article className="chart-card stagger-card">
      <div className="chart-heading">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>

        <span>Last {recentData.length} readings</span>
      </div>

      <div className="chart-container">
        <ResponsiveContainer width="100%" height="100%">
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
                background: '#101827',
                border: '1px solid #334155',
                borderRadius: '12px',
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

function SystemNode({ title, subtitle }) {
  return (
    <article className="system-node">
      <strong>{title}</strong>
      <span>{subtitle}</span>
    </article>
  )
}

function EmptyDeviceState({ device }) {
  return (
    <section className="empty-device">
      <div>⌁</div>
      <p className="eyebrow">DEVICE OFFLINE</p>
      <h1>{device.name}</h1>
      <p>
        Connect another ESP32 and register its device ID to begin receiving
        data.
      </p>
    </section>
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

function formatValue(value, suffix = '') {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${number.toFixed(1)}${suffix}`
}

function formatNumber(value) {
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