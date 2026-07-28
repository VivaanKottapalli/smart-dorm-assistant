import { motion } from 'framer-motion'
import { Container } from './Primitives'

const observations = [
  ['07:00', 'Light begins rising', 'Morning'],
  ['14:20', 'Warmest part of the day', '72.8°F'],
  ['22:10', 'Noise settles', '28 dB']
]

export default function AnalyticsStorySection() {
  return (
    <section className="sd-analytics-story" id="intelligence">
      <Container>
        <header className="sd-analytics-story__heading">
          <div>
            <motion.p
              className="sd-eyebrow"
              initial={{ opacity: 0, x: -20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.7 }}
              transition={{ duration: 0.65 }}
            >
              HISTORY, WITH CONTEXT
            </motion.p>
            <motion.h2
              initial={{ clipPath: 'inset(0 100% 0 0)' }}
              whileInView={{ clipPath: 'inset(0 0% 0 0)' }}
              viewport={{ once: true, amount: 0.5 }}
              transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
            >
              See the day take shape.
            </motion.h2>
          </div>
          <motion.p
            initial={{ opacity: 0, filter: 'blur(8px)' }}
            whileInView={{ opacity: 1, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.7 }}
            transition={{ duration: 0.8, delay: 0.18 }}
          >
            Live readings explain the room now. History reveals the routines,
            changes, and recurring conditions behind it.
          </motion.p>
        </header>

        <div className="sd-analytics-story__canvas">
          <div className="sd-analytics-story__scale" aria-hidden="true">
            {['76°', '72°', '68°', '64°'].map((value, index) => (
              <motion.span
                initial={{ opacity: 0, x: -8 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.5 }}
                transition={{ duration: 0.45, delay: index * 0.06 }}
                key={value}
              >
                {value}
              </motion.span>
            ))}
          </div>
          <div className="sd-analytics-story__chart">
            <div className="sd-analytics-story__average">
              <span>DAY AVERAGE</span>
              <strong>70.8°F</strong>
            </div>
            <svg viewBox="0 0 1000 430" preserveAspectRatio="none" aria-label="Example temperature history across one day">
              <defs>
                <linearGradient id="historyArea" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#7c9fff" stopOpacity=".26" />
                  <stop offset="100%" stopColor="#7c9fff" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path className="sd-history-area" d="M0 333 C110 338 139 292 225 281 S365 246 430 265 S564 198 641 171 S764 143 821 186 S936 142 1000 113 L1000 430 L0 430 Z" />
              <motion.path
                className="sd-history-line"
                d="M0 333 C110 338 139 292 225 281 S365 246 430 265 S564 198 641 171 S764 143 821 186 S936 142 1000 113"
                initial={{ pathLength: 0 }}
                whileInView={{ pathLength: 1 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 1.8, ease: [0.16, 1, 0.3, 1] }}
              />
            </svg>
            <div className="sd-analytics-story__axis">
              <span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>NOW</span>
            </div>
          </div>

          <div className="sd-analytics-story__observations">
            <small>PATTERN NOTES</small>
            {observations.map(([time, title, value], index) => (
              <motion.article
                key={time}
                initial={{ opacity: 0, x: 28 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.7 }}
                transition={{ duration: 0.6, delay: 0.45 + index * 0.1 }}
              >
                <span>{time}</span>
                <strong>{title}</strong>
                <em>{value}</em>
              </motion.article>
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}
