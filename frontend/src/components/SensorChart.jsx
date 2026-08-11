import { useId } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'

import {
  formatChartTick,
  formatChartTimestamp,
  summarizeChartData
} from '../dashboardUtils'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { StaggerItem } from '../motion/MotionPrimitives'

export default function SensorChart({
  title,
  subtitle,
  data,
  dataKey,
  stroke,
  unit,
  featured = false
}) {
  const titleId = useId()
  const reducedMotion = useReducedMotion()
  const recentData = Array.isArray(data) ? data.slice(-30) : []
  const summary = summarizeChartData(recentData, dataKey)

  return (
    <StaggerItem
      as="article"
      className={`chart-card ${featured ? 'is-featured' : ''}`}
      aria-labelledby={titleId}
      direction="left"
      distance={20}
    >
      <div className="chart-heading">
        <div>
          <h3 id={titleId}>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <span>
          {summary ? `Last ${summary.count} readings` : 'Awaiting readings'}
        </span>
      </div>

      {summary ? (
        <>
          <p className="sr-only">
            {`${title}: latest ${summary.latest}${unit}, minimum ${
              summary.minimum
            }${unit}, maximum ${summary.maximum}${unit}.`}
          </p>
          <div
            className="chart-container"
            role="img"
            aria-label={`${title} history across ${summary.count} readings`}
          >
            <ResponsiveContainer
              width="100%"
              height="100%"
              minWidth={1}
              minHeight={1}
              initialDimension={{ width: 800, height: featured ? 390 : 320 }}
            >
              <LineChart data={recentData} accessibilityLayer>
                <CartesianGrid
                  strokeDasharray="4 4"
                  vertical={false}
                  stroke="rgba(148, 163, 184, 0.14)"
                />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={formatChartTick}
                  tick={{ fill: '#7c899c', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  tick={{ fill: '#7c899c', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  domain={['auto', 'auto']}
                />
                <Tooltip
                  contentStyle={{
                    background: '#11151b',
                    border: '1px solid rgba(255,255,255,.14)',
                    borderRadius: '10px',
                    color: '#f8fafc'
                  }}
                  labelFormatter={formatChartTimestamp}
                  formatter={value => [
                    `${Number(value).toLocaleString(undefined, {
                      maximumFractionDigits: 1
                    })}${unit}`,
                    title
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey={dataKey}
                  stroke={stroke}
                  strokeWidth={3}
                  dot={false}
                  activeDot={{ r: 5 }}
                  isAnimationActive={!reducedMotion}
                  animationDuration={reducedMotion ? 0 : 700}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <div className="chart-empty" role="status">
          <span aria-hidden="true">—</span>
          <strong>No readings in this window</strong>
          <p>The chart will populate after the monitor uploads telemetry.</p>
        </div>
      )}
    </StaggerItem>
  )
}
