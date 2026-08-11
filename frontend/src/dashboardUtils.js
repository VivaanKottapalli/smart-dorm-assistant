const DEFAULT_ONLINE_THRESHOLD_SECONDS = 30

export function getDeviceStatus(device, now = Date.now()) {
  if (!device) return { state: 'neutral', label: 'No device selected' }
  if (device.is_enabled === false) return { state: 'disabled', label: 'Disabled' }
  if (!device.last_seen) return { state: 'never', label: 'Never connected' }

  const lastSeen = new Date(device.last_seen).getTime()
  if (!Number.isFinite(lastSeen)) {
    return { state: 'never', label: 'Never connected' }
  }

  const reportingThreshold =
    Number(device.expected_reporting_interval_seconds) * 3
  const thresholdSeconds = Number(device.online_threshold_seconds) ||
    Math.max(
      DEFAULT_ONLINE_THRESHOLD_SECONDS,
      Number.isFinite(reportingThreshold) ? reportingThreshold : 0
    )

  return now - lastSeen < thresholdSeconds * 1000
    ? { state: 'online', label: 'Online' }
    : { state: 'offline', label: 'Offline' }
}

export function greetingForDate(value = new Date()) {
  const hour = value.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export function formatChartTick(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit'
  })
}

export function formatChartTimestamp(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown capture time'
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  })
}

export function summarizeChartData(data, dataKey) {
  const values = (Array.isArray(data) ? data : [])
    .map(item => Number(item?.[dataKey]))
    .filter(Number.isFinite)

  if (values.length === 0) return null
  return {
    count: values.length,
    latest: values.at(-1),
    minimum: Math.min(...values),
    maximum: Math.max(...values)
  }
}
