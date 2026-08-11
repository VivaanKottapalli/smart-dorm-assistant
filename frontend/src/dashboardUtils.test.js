import { describe, expect, it } from 'vitest'

import {
  formatChartTick,
  getDeviceStatus,
  greetingForDate,
  summarizeChartData
} from './dashboardUtils'

describe('dashboard utilities', () => {
  it('uses the reporting-aware online grace period', () => {
    const now = Date.parse('2026-07-28T12:00:00Z')
    const device = {
      is_enabled: true,
      last_seen: '2026-07-28T11:58:30Z',
      expected_reporting_interval_seconds: 60,
      online_threshold_seconds: 180
    }

    expect(getDeviceStatus(device, now)).toEqual({
      state: 'online',
      label: 'Online'
    })
    expect(getDeviceStatus({
      ...device,
      last_seen: '2026-07-28T11:56:59Z'
    }, now).state).toBe('offline')
  })

  it('handles disabled, missing, and malformed device timestamps', () => {
    expect(getDeviceStatus(null).state).toBe('neutral')
    expect(getDeviceStatus({ is_enabled: false }).state).toBe('disabled')
    expect(getDeviceStatus({ is_enabled: true }).state).toBe('never')
    expect(getDeviceStatus({
      is_enabled: true,
      last_seen: 'not-a-date'
    }).state).toBe('never')
  })

  it('creates truthful greetings and chart summaries', () => {
    expect(greetingForDate(new Date(2026, 6, 28, 8))).toBe('Good morning')
    expect(greetingForDate(new Date(2026, 6, 28, 14))).toBe('Good afternoon')
    expect(greetingForDate(new Date(2026, 6, 28, 20))).toBe('Good evening')
    expect(summarizeChartData([
      { temperature: 71 },
      { temperature: 73 },
      { temperature: 'invalid' }
    ], 'temperature')).toEqual({
      count: 2,
      latest: 73,
      minimum: 71,
      maximum: 73
    })
    expect(formatChartTick('invalid')).toBe('')
  })
})
