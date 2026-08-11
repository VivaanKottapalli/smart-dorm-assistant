import { useRef } from 'react'
import { motion, useInView } from 'framer-motion'
import { Container } from './Primitives'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { MaskedText } from '../../motion/MotionPrimitives'

const nodes = [
  ['01', 'ESP32', 'ROOM SIGNALS', 'device'],
  ['02', 'Device API', 'SIGNED REQUEST', 'api'],
  ['03', 'FastAPI', 'VALIDATION', 'backend'],
  ['04', 'PostgreSQL', 'HISTORY', 'database'],
  ['05', 'Dashboard', 'ACCOUNT VIEW', 'dashboard']
]

const capabilities = [
  'Device API keys',
  'JWT user sessions',
  'Account-scoped data',
  '24-hour history',
  '5-second refresh'
]

export default function ArchitectureSection() {
  const mapRef = useRef(null)
  const mapVisible = useInView(mapRef, { amount: 0.12 })
  const reducedMotion = useReducedMotion()

  return (
    <section className="sd-architecture" id="system-architecture">
      <Container>
        <header className="sd-architecture__heading">
          <motion.p
            className="sd-eyebrow"
            initial={{ opacity: 0, x: -24 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.7 }}
            transition={{ duration: 0.7 }}
          >
            THE DATA JOURNEY
          </motion.p>
          <MaskedText
            as="h2"
            lines={['One reading.', 'Five trusted steps.']}
            ariaLabel="One reading. Five trusted steps."
            amount={0.08}
          />
          <motion.p
            initial={{ opacity: 0, filter: 'blur(8px)' }}
            whileInView={{ opacity: 1, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.65 }}
            transition={{ duration: 0.8, delay: 0.14 }}
          >
            The path stays legible from physical sensor to personal dashboard.
            Each handoff has a clear responsibility.
          </motion.p>
        </header>

        <div className="sd-architecture__map" ref={mapRef}>
          <svg className="sd-architecture__paths" viewBox="0 0 1200 460" preserveAspectRatio="none" aria-hidden="true">
            {[
              'M124 238 C215 238 190 88 314 88',
              'M382 88 C492 88 457 350 586 350',
              'M654 350 C763 350 732 151 854 151',
              'M922 151 C1035 151 1011 266 1110 266'
            ].map((path, index) => (
              <g key={path}>
                <motion.path
                  d={path}
                  initial={{ pathLength: 0 }}
                  whileInView={{ pathLength: 1 }}
                  viewport={{ once: true, amount: 0.4 }}
                  transition={{ duration: 0.9, delay: 0.18 + index * 0.16 }}
                />
                {mapVisible && !reducedMotion && (
                  <circle className={`sd-architecture__packet packet-${index + 1}`} r="4">
                    <animateMotion
                      begin={`${0.95 + index * 0.16}s`}
                      dur={`${3.6 + index * 0.35}s`}
                      repeatCount="indefinite"
                      path={path}
                    />
                  </circle>
                )}
              </g>
            ))}
          </svg>

          {nodes.map(([number, title, copy, position], index) => (
            <motion.article
              className={`sd-architecture__node sd-architecture__node--${position}`}
              initial={{ opacity: 0, scale: 0.86 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true, amount: 0.55 }}
              transition={{ duration: 0.6, delay: 0.12 + index * 0.12 }}
              key={title}
            >
              <span>{number}</span>
              <i />
              <strong>{title}</strong>
              <small>{copy}</small>
            </motion.article>
          ))}

          <div className="sd-architecture__pulse" aria-hidden="true">
            <i />
            <span>
              <small>VERIFIED READING</small>
              <strong>72.4°F</strong>
              <em>DEVICE → ACCOUNT</em>
            </span>
          </div>
        </div>

        <div className="sd-architecture__capabilities" aria-label="System capabilities">
          {capabilities.map((item, index) => (
            <span
              data-reveal="capability"
              style={{ '--reveal-order': index }}
              key={item}
            >
              <i>{String(index + 1).padStart(2, '0')}</i>{item}
            </span>
          ))}
        </div>
      </Container>
    </section>
  )
}
