# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.



old app.jsx
import { useEffect, useState } from 'react'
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

function App() {
  const [stats, setStats] = useState(null)
  const [latest, setLatest] = useState(null)
  const [average, setAverage] = useState(null)
  const [highest, setHighest] = useState(null)
  const [history, setHistory] = useState([])
  const [alert, setAlert] = useState("")
  const [studyScore, setStudyScore] = useState(0)

  function fetchData() {
    fetch('http://127.0.0.1:8000/stats')
      .then(res => res.json())
      .then(data => setStats(data))

    fetch('http://127.0.0.1:8000/latest')
      .then(res => res.json())
      .then(data => {
        setLatest(data)

        let score = 100
        score -= Math.abs(data.temperature - 72)
        score -= Math.abs(data.humidity - 50) / 2

        if (score < 0) score = 0
        setStudyScore(Math.round(score))

        if (data.temperature > 85) {
          setAlert("🔥 High Temperature Detected")
        } else if (data.humidity > 70) {
          setAlert("💧 High Humidity Detected")
        } else {
          setAlert("✅ Optimal Room Conditions")
        }
      })

    fetch('http://127.0.0.1:8000/average')
      .then(res => res.json())
      .then(data => setAverage(data))

    fetch('http://127.0.0.1:8000/highest-temperature')
      .then(res => res.json())
      .then(data => setHighest(data))

    fetch('http://127.0.0.1:8000/history')
      .then(res => res.json())
      .then(data => setHistory(data))
  }

  useEffect(() => {
    fetchData()
    const interval = setInterval(fetchData, 5000)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="dashboard">
      <h1>Smart Dorm Assistant</h1>
      <p className="subtitle">Live IoT room monitoring dashboard</p>

      <div className="alert-box">
        {alert}
      </div>

      <div className="grid">
        <div className="card"><h2>Temperature</h2><p>{latest?.temperature}°F</p></div>
        <div className="card"><h2>Humidity</h2><p>{latest?.humidity}%</p></div>
        <div className="card"><h2>Total Readings</h2><p>{stats?.total_readings}</p></div>
        <div className="card"><h2>Average Temp</h2><p>{average?.average_temperature}°F</p></div>
        <div className="card"><h2>Average Humidity</h2><p>{average?.average_humidity}%</p></div>
        <div className="card"><h2>Highest Temp</h2><p>{highest?.highest_temperature}°F</p></div>
        <div className="card"><h2>Study Score</h2><p>{studyScore}/100</p></div>
      </div>

      <div className="chart-card">
        <h2>Temperature History</h2>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={history}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="id" />
            <YAxis />
            <Tooltip />
            <Line type="monotone" dataKey="temperature" stroke="#38bdf8" strokeWidth={3} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="chart-card">
        <h2>Humidity History</h2>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={history}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="id" />
            <YAxis />
            <Tooltip />
            <Line type="monotone" dataKey="humidity" stroke="#22c55e" strokeWidth={3} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

export default App