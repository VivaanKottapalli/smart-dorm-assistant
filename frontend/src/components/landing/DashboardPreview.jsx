import { useEffect, useRef, useState } from 'react'
import { motion, useInView } from 'framer-motion'
import { Container, SectionHeading } from './Primitives'
import { useReducedMotion } from '../../hooks/useReducedMotion'

const metrics = [
  ['Temperature', 72.4, '°F', 'Ideal range', 'temperature'],
  ['Humidity', 43, '%', 'Balanced', 'humidity'],
  ['Noise', 31, ' dB', 'Quiet', 'noise'],
  ['Light', 468, ' lx', 'Well lit', 'light']
]

export default function DashboardPreview() {
  return (
    <section className="sd-dashboard-section" id="dashboard-preview">
      <Container>
        <SectionHeading
          eyebrow="THE DASHBOARD"
          title="Every signal. One clear view."
          copy="Monitor your space in real time, review environmental patterns, and catch uncomfortable conditions before they disrupt your day."
          align="center"
        />
        <motion.div
          className="sd-dashboard"
          initial={{ opacity: 0, scale: 0.94, y: 44 }}
          whileInView={{ opacity: 1, scale: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        >
          <DashboardShell />
        </motion.div>
      </Container>
    </section>
  )
}

export function DashboardShell({ compact = false }) {
  return (
    <div className={`sd-dashboard__shell ${compact ? 'is-compact' : ''}`}>
      <aside className="sd-dashboard__sidebar" aria-hidden="true">
        <span className="sd-dashboard__logo">SD</span>
        <i className="is-active" /><i /><i /><i />
        <span className="sd-dashboard__avatar">V</span>
      </aside>
      <div className="sd-dashboard__main">
        <header data-reveal="swipe-up" style={{ '--reveal-order': 0 }}>
          <div>
            <small>SMART DORM / ROOM 214</small>
            <strong>Environmental overview</strong>
          </div>
          <span className="sd-live"><i /> Live device</span>
        </header>
        <div className="sd-dashboard__body">
          <div className="sd-dashboard__intro" data-reveal="swipe-up" style={{ '--reveal-order': 1 }}>
            <div>
              <small>GOOD AFTERNOON, VIVAAN</small>
              <h3>Your room feels ready for focus.</h3>
            </div>
            <div className="sd-dashboard__score">
              <span>ENVIRONMENT SCORE</span>
              <strong>86<small>/100</small></strong>
            </div>
          </div>
          <div className="sd-dashboard__metrics">
            {metrics.map(([label, value, unit, detail, tone], index) => (
              <motion.article
                key={label}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: index * 0.07 }}
              >
                <span className={`sd-metric-dot ${tone}`} />
                <small>{label}</small>
                <strong><AnimatedNumber value={value} />{unit}</strong>
                <span>{detail}</span>
              </motion.article>
            ))}
          </div>
          <div className="sd-dashboard__lower">
            <article
              className="sd-dashboard__chart"
              data-reveal="swipe-left"
              style={{ '--reveal-order': 1 }}
            >
              <div><strong>Room history</strong><span>Last 24 hours</span></div>
              <svg viewBox="0 0 720 190" preserveAspectRatio="none" aria-label="Sample environmental history chart">
                <defs>
                  <linearGradient id="sdChartFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#7198ff" stopOpacity=".24" />
                    <stop offset="100%" stopColor="#7198ff" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path className="sd-chart-area" d="M0,153 C80,145 105,113 170,121 S280,146 352,100 S470,62 530,86 S636,53 720,42 L720,190 L0,190 Z" />
                <motion.path
                  className="sd-chart-line"
                  d="M0,153 C80,145 105,113 170,121 S280,146 352,100 S470,62 530,86 S636,53 720,42"
                  initial={{ pathLength: 0 }}
                  whileInView={{ pathLength: 1 }}
                  viewport={{ once: true, amount: 0.5 }}
                  transition={{ duration: 1.35, delay: 0.35, ease: 'easeOut' }}
                />
              </svg>
              <div className="sd-chart-axis"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>NOW</span></div>
            </article>
            <article
              className="sd-dashboard__conditions"
              data-reveal="swipe-right"
              style={{ '--reveal-order': 2 }}
            >
              <small>CURRENT CONDITION</small>
              <span className="sd-condition-orb"><i /></span>
              <strong>Comfortable</strong>
              <p>Temperature and humidity have stayed within your preferred range.</p>
            </article>
          </div>
        </div>
      </div>
    </div>
  )
}

function AnimatedNumber({ value }) {
  const ref = useRef(null)
  const visible = useInView(ref, { once: true, amount: 0.8 })
  const reducedMotion = useReducedMotion()
  const [display, setDisplay] = useState(reducedMotion ? value : 0)

  useEffect(() => {
    if (!visible || reducedMotion) return undefined

    const started = performance.now()
    const duration = 900
    let frame
    const update = time => {
      const progress = Math.min((time - started) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(value * eased)
      if (progress < 1) frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [visible, value, reducedMotion])

  const shownValue = reducedMotion ? value : display
  const formatted = Number.isInteger(value)
    ? Math.round(shownValue)
    : shownValue.toFixed(1)

  return <span ref={ref}>{formatted}</span>
}
