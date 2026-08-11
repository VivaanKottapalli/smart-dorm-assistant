import { useRef } from 'react'
import { motion } from 'framer-motion'
import ProductVisual from './ProductVisual'
import { Container, CTAButton } from './Primitives'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { MaskedText } from '../../motion/MotionPrimitives'

export default function HeroSection({ authenticated }) {
  const authTarget = authenticated ? '/dashboard' : '/register'
  const productShell = useRef(null)
  const reducedMotion = useReducedMotion()

  const scrollToStory = event => {
    event.preventDefault()
    window.dispatchEvent(new CustomEvent('smart-dorm-scroll', { detail: '#hardware' }))
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelector('#hardware')?.scrollIntoView()
    }
  }

  const updateParallax = event => {
    if (reducedMotion || window.innerWidth < 900 || !productShell.current) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / bounds.width - 0.5
    const y = (event.clientY - bounds.top) / bounds.height - 0.5
    productShell.current.style.setProperty('--hero-rotate-x', `${(-y * 2.2).toFixed(2)}deg`)
    productShell.current.style.setProperty('--hero-rotate-y', `${(x * 2.6).toFixed(2)}deg`)
    productShell.current.style.setProperty('--hero-shift-x', `${(x * 5).toFixed(2)}px`)
    productShell.current.style.setProperty('--hero-shift-y', `${(y * 4).toFixed(2)}px`)
  }

  const resetParallax = () => {
    if (!productShell.current) return
    productShell.current.style.removeProperty('--hero-rotate-x')
    productShell.current.style.removeProperty('--hero-rotate-y')
    productShell.current.style.removeProperty('--hero-shift-x')
    productShell.current.style.removeProperty('--hero-shift-y')
  }

  return (
    <section
      className="sd-hero"
      id="overview"
      onPointerMove={updateParallax}
      onPointerLeave={resetParallax}
    >
      <div className="sd-hero__grain" aria-hidden="true" />
      <div className="sd-hero__ambient" aria-hidden="true" />
      <Container className="sd-hero__inner">
        <div className="sd-hero__copy">
          <motion.p
            className="sd-eyebrow"
            initial={{ opacity: 0, letterSpacing: '0.34em' }}
            animate={{ opacity: 1, letterSpacing: '0.18em' }}
            transition={{ duration: 0.8, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            THE ENVIRONMENT, UNDERSTOOD.
          </motion.p>
          <MaskedText
            as="h1"
            lines={['Your room is always', 'telling you something.']}
            ariaLabel="Your room is always telling you something."
            trigger="mount"
            delay={0.28}
          />
          <motion.p
            className="sd-hero__lede"
            initial={{ opacity: 0, y: 12, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.8, delay: 0.62, ease: [0.22, 1, 0.36, 1] }}
          >
            Smart Dorm transforms real-time temperature, humidity, light, and
            noise data into a healthier, more productive living space.
          </motion.p>
          <motion.div
            className="sd-hero__actions"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.78, ease: [0.22, 1, 0.36, 1] }}
          >
            <CTAButton to={authTarget}>Start Monitoring</CTAButton>
            <a className="sd-text-link" href="#hardware" onClick={scrollToStory}>
              Explore the system <span aria-hidden="true">↓</span>
            </a>
          </motion.div>
          <motion.p
            className="sd-hero__support"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.7, delay: 0.94 }}
          >
            <span />
            ESP32-powered environmental intelligence.
          </motion.p>
        </div>

        <div className="sd-hero__product-shell" ref={productShell}>
          <motion.div
            className="sd-hero__product"
            initial={{ opacity: 0, scale: 0.9, y: 34, filter: 'brightness(.25)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'brightness(1)' }}
            transition={{ duration: 1.45, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
          >
            <ProductVisual />
            <div className="sd-hero__measure sd-hero__measure--left">
              <span>72.4°</span><small>TEMP</small>
            </div>
            <div className="sd-hero__measure sd-hero__measure--right">
              <span>43%</span><small>HUMIDITY</small>
            </div>
          </motion.div>
        </div>
      </Container>
      <div className="sd-hero__scroll" aria-hidden="true">
        <span>SCROLL TO UNDERSTAND</span><i />
      </div>
    </section>
  )
}
