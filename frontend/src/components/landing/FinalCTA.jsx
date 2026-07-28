import { motion } from 'framer-motion'
import ProductVisual from './ProductVisual'
import { CTAButton } from './Primitives'

export default function FinalCTA({ authenticated }) {
  const startTarget = authenticated ? '/dashboard' : '/register'
  const signInTarget = authenticated ? '/dashboard' : '/login'

  return (
    <section className="sd-final-cta">
      <div className="sd-final-cta__scene" aria-hidden="true">
        <div className="sd-final-cta__dashboard">
          <span /><span /><span /><span />
          <svg viewBox="0 0 500 130" preserveAspectRatio="none">
            <path d="M0 105 C80 106 96 65 160 76 S270 104 322 55 S420 58 500 25" />
          </svg>
        </div>
        <div className="sd-final-cta__desk" />
        <ProductVisual compact className="sd-final-cta__product" />
      </div>
      <motion.div
        className="sd-final-cta__copy"
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.45 }}
        variants={{
          hidden: {},
          visible: { transition: { staggerChildren: 0.1, delayChildren: 0.08 } }
        }}
      >
        <motion.p
          className="sd-eyebrow"
          variants={{
            hidden: { opacity: 0, letterSpacing: '0.3em' },
            visible: { opacity: 1, letterSpacing: '0.18em' }
          }}
          transition={{ duration: 0.7 }}
        >
          YOUR SPACE, UNDERSTOOD
        </motion.p>
        <motion.h2
          variants={{
            hidden: { clipPath: 'inset(0 0 100% 0)', y: 24 },
            visible: { clipPath: 'inset(0 0 0% 0)', y: 0 }
          }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        >
          Build a better space to live and work.
        </motion.h2>
        <motion.p
          variants={{
            hidden: { opacity: 0, filter: 'blur(8px)' },
            visible: { opacity: 1, filter: 'blur(0px)' }
          }}
          transition={{ duration: 0.7 }}
        >
          Connect your device and understand your environment in minutes.
        </motion.p>
        <motion.div
          variants={{
            hidden: { opacity: 0, y: 16 },
            visible: { opacity: 1, y: 0 }
          }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        >
          <CTAButton to={startTarget}>Start Monitoring</CTAButton>
          <CTAButton to={signInTarget} variant="ghost">Sign In</CTAButton>
        </motion.div>
      </motion.div>
    </section>
  )
}
