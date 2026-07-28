import { motion } from 'framer-motion'
import { AppLink } from '../../navigation'

export function Container({ as: Tag = 'div', className = '', children }) {
  return <Tag className={`sd-container ${className}`}>{children}</Tag>
}

export function SectionHeading({
  eyebrow,
  title,
  copy,
  align = 'left',
  headingAs: Heading = 'h2'
}) {
  const MotionHeading = motion[Heading] || motion.h2

  return (
    <motion.div
      className={`sd-section-heading sd-section-heading--${align}`}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.5 }}
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.1 } }
      }}
    >
      <motion.p
        className="sd-eyebrow"
        variants={{
          hidden: { opacity: 0, x: -18 },
          visible: { opacity: 1, x: 0 }
        }}
        transition={{ duration: 0.6 }}
      >
        {eyebrow}
      </motion.p>
      <MotionHeading
        variants={{
          hidden: { clipPath: 'inset(0 0 100% 0)', y: 24 },
          visible: { clipPath: 'inset(0 0 0% 0)', y: 0 }
        }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      >
        {title}
      </MotionHeading>
      {copy && (
        <motion.p
          className="sd-section-copy"
          variants={{
            hidden: { opacity: 0, filter: 'blur(8px)' },
            visible: { opacity: 1, filter: 'blur(0px)' }
          }}
          transition={{ duration: 0.75 }}
        >
          {copy}
        </motion.p>
      )}
    </motion.div>
  )
}

export function CTAButton({
  to,
  children,
  variant = 'primary',
  className = '',
  onClick
}) {
  const classes = `sd-button sd-button--${variant} ${className}`
  return (
    <AppLink className={classes} to={to} onClick={onClick}>
      <span>{children}</span>
      <span aria-hidden="true">↗</span>
    </AppLink>
  )
}

export function Reveal({ children, className = '', delay = 0, as = 'div' }) {
  const Component = motion[as] || motion.div
  return (
    <Component
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.75, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </Component>
  )
}

export function ScrollProgress({ labels }) {
  return (
    <ol className="sd-scroll-progress" aria-label="Scroll story chapters">
      {labels.map((label, index) => (
        <li key={label}>
          <span>{String(index + 1).padStart(2, '0')}</span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  )
}
