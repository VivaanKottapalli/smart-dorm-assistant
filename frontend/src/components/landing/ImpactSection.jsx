import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { useInView } from 'framer-motion'
import { Container } from './Primitives'
import { useReducedMotion } from '../../hooks/useReducedMotion'

const signals = [
  { value: 4, suffix: '', label: 'room signals', note: 'read together' },
  { value: 5, suffix: 's', label: 'live refresh', note: 'when connected' },
  { value: 24, suffix: 'h', label: 'history view', note: 'for context' }
]

export default function ImpactSection() {
  return (
    <section className="sd-impact" id="why-it-matters">
      <Container className="sd-impact__grid">
        <motion.div
          className="sd-impact__index"
          aria-hidden="true"
          initial={{ opacity: 0, x: -18 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, amount: 0.7 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        >
          <span>01</span>
          <i />
          <small>WHY IT MATTERS</small>
        </motion.div>

        <div className="sd-impact__statement">
          <motion.p
            className="sd-eyebrow"
            initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
            whileInView={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
            viewport={{ once: true, amount: 0.7 }}
            transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
          >
            YOUR ROOM SHAPES YOUR DAY
          </motion.p>
          <h2 aria-label="Comfort is not a guess. It is a pattern.">
            {['Comfort is not a guess.', 'It is a pattern.'].map((line, index) => (
              <span className="sd-impact__line" key={line}>
                <motion.span
                  initial={{ y: '110%' }}
                  whileInView={{ y: 0 }}
                  viewport={{ once: true, amount: 0.7 }}
                  transition={{
                    duration: 0.9,
                    delay: index * 0.12,
                    ease: [0.16, 1, 0.3, 1]
                  }}
                >
                  {line}
                </motion.span>
              </span>
            ))}
          </h2>
          <motion.p
            initial={{ opacity: 0, filter: 'blur(9px)' }}
            whileInView={{ opacity: 1, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.65 }}
            transition={{ duration: 0.8, delay: 0.18 }}
          >
            Temperature, humidity, light, and noise rarely act alone. Smart Dorm
            reads them as one environment, so a number becomes useful context.
          </motion.p>
        </div>

        <div className="sd-impact__signals" aria-label="Platform facts">
          {signals.map((signal, index) => (
            <motion.article
              key={signal.label}
              initial={{ opacity: 0, x: 34 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.65 }}
              transition={{ duration: 0.65, delay: index * 0.1 }}
            >
              <strong><FactValue value={signal.value} suffix={signal.suffix} /></strong>
              <div>
                <span>{signal.label}</span>
                <small>{signal.note}</small>
              </div>
            </motion.article>
          ))}
        </div>
      </Container>
      <motion.div
        className="sd-impact__rule"
        initial={{ scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1.3, ease: [0.16, 1, 0.3, 1] }}
      />
    </section>
  )
}

function FactValue({ value, suffix }) {
  const ref = useRef(null)
  const visible = useInView(ref, { once: true, amount: 0.8 })
  const reducedMotion = useReducedMotion()
  const [display, setDisplay] = useState(reducedMotion ? value : 0)

  useEffect(() => {
    if (!visible || reducedMotion) return undefined
    const started = performance.now()
    const duration = 720
    let frame
    const tick = time => {
      const progress = Math.min((time - started) / duration, 1)
      setDisplay(Math.round(value * (1 - Math.pow(1 - progress, 3))))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [reducedMotion, value, visible])

  return <span ref={ref}>{reducedMotion ? value : display}{suffix}</span>
}
