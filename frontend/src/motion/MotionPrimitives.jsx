import { useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'

import { useReducedMotion } from '../hooks/useReducedMotion'
import { usePersistentInView } from '../hooks/usePersistentInView'
import { MOTION, revealMotion, routeMotion } from './tokens'

export function Reveal({
  as = 'div',
  children,
  className = '',
  direction = 'up',
  distance = MOTION.distance.medium,
  blur = 8,
  scale = 1,
  delay = 0,
  duration = MOTION.duration.standard,
  amount = MOTION.viewport.amount,
  margin = MOTION.viewport.margin,
  trigger = 'view',
  style,
  ...props
}) {
  const Component = motion[as] || motion.div
  const reducedMotion = useReducedMotion()
  const elementRef = useRef(null)
  const variants = revealMotion({ direction, distance, blur, scale })
  const visible = usePersistentInView(elementRef, {
    disabled: reducedMotion || trigger !== 'view',
    amount,
    margin
  })

  return (
    <Component
      ref={elementRef}
      className={className}
      style={style}
      initial={reducedMotion ? false : 'hidden'}
      animate={visible ? 'visible' : 'hidden'}
      variants={variants}
      transition={{
        duration: reducedMotion ? 0 : duration,
        delay: reducedMotion ? 0 : delay,
        ease: MOTION.ease
      }}
      {...props}
    >
      {children}
    </Component>
  )
}

export function StaggerGroup({
  as = 'div',
  children,
  className = '',
  stagger = MOTION.stagger.standard,
  delay = 0,
  amount = MOTION.viewport.amount,
  margin = MOTION.viewport.margin,
  trigger = 'view',
  style,
  ...props
}) {
  const Component = motion[as] || motion.div
  const reducedMotion = useReducedMotion()
  const elementRef = useRef(null)
  const visible = usePersistentInView(elementRef, {
    disabled: reducedMotion || trigger !== 'view',
    amount,
    margin
  })

  return (
    <Component
      ref={elementRef}
      className={className}
      style={style}
      initial={reducedMotion ? false : 'hidden'}
      animate={visible ? 'visible' : 'hidden'}
      variants={{
        hidden: {},
        visible: {
          transition: {
            delayChildren: reducedMotion ? 0 : delay,
            staggerChildren: reducedMotion ? 0 : stagger
          }
        }
      }}
      {...props}
    >
      {children}
    </Component>
  )
}

export function StaggerItem({
  as = 'div',
  children,
  className = '',
  direction = 'up',
  distance = MOTION.distance.small,
  blur = 6,
  scale = 1,
  duration = MOTION.duration.standard,
  style,
  ...props
}) {
  const Component = motion[as] || motion.div
  const reducedMotion = useReducedMotion()

  return (
    <Component
      className={className}
      style={style}
      variants={reducedMotion
        ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
        : revealMotion({ direction, distance, blur, scale })}
      transition={{ duration: reducedMotion ? 0 : duration, ease: MOTION.ease }}
      {...props}
    >
      {children}
    </Component>
  )
}

export function MaskedText({
  as = 'h2',
  lines,
  className = '',
  delay = 0,
  stagger = MOTION.stagger.relaxed,
  trigger = 'view',
  amount = 0.45,
  margin = MOTION.viewport.margin,
  ariaLabel,
  lineClassName = ''
}) {
  const Component = motion[as] || motion.div
  const reducedMotion = useReducedMotion()
  const elementRef = useRef(null)
  const textLines = Array.isArray(lines) ? lines : [lines]
  const visible = usePersistentInView(elementRef, {
    disabled: reducedMotion || trigger !== 'view',
    amount,
    margin
  })

  return (
    <Component
      ref={elementRef}
      className={`motion-masked-text ${className}`.trim()}
      aria-label={ariaLabel || textLines.join(' ')}
      initial={reducedMotion ? false : 'hidden'}
      animate={visible ? 'visible' : 'hidden'}
      variants={{
        hidden: {},
        visible: {
          transition: {
            delayChildren: reducedMotion ? 0 : delay,
            staggerChildren: reducedMotion ? 0 : stagger
          }
        }
      }}
    >
      {textLines.map((line, index) => (
        <span
          className={`motion-masked-text__line ${lineClassName}`.trim()}
          aria-hidden="true"
          key={`${line}-${index}`}
        >
          <motion.span
            variants={reducedMotion
              ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
              : {
                  hidden: { opacity: 0, y: '105%', filter: 'blur(5px)' },
                  visible: { opacity: 1, y: 0, filter: 'blur(0px)' }
                }}
            transition={{
              duration: reducedMotion ? 0 : MOTION.duration.slow,
              ease: MOTION.easeEmphasized
            }}
          >
            {line}
          </motion.span>
        </span>
      ))}
    </Component>
  )
}

export function DrawLine({ className = '', delay = 0, vertical = false }) {
  const reducedMotion = useReducedMotion()
  const elementRef = useRef(null)
  const visible = usePersistentInView(elementRef, {
    disabled: reducedMotion,
    amount: 0.08,
    margin: MOTION.viewport.margin
  })
  return (
    <motion.span
      ref={elementRef}
      className={`motion-draw-line ${vertical ? 'is-vertical' : ''} ${className}`.trim()}
      aria-hidden="true"
      initial={reducedMotion ? false : { scaleX: vertical ? 1 : 0, scaleY: vertical ? 0 : 1 }}
      animate={visible ? { scaleX: 1, scaleY: 1 } : undefined}
      transition={{
        duration: reducedMotion ? 0 : MOTION.duration.slow,
        delay: reducedMotion ? 0 : delay,
        ease: MOTION.easeEmphasized
      }}
    />
  )
}

export function PageTransition({ routeKey, children, className = 'route-frame' }) {
  const reducedMotion = useReducedMotion()
  return (
    <AnimatePresence mode="wait">
      <motion.div
        className={className}
        key={routeKey}
        initial={reducedMotion ? false : 'hidden'}
        animate="visible"
        exit={reducedMotion ? undefined : 'exit'}
        variants={reducedMotion
          ? { visible: { opacity: 1 } }
          : routeMotion}
        transition={{
          duration: reducedMotion ? 0 : MOTION.duration.route,
          ease: MOTION.ease
        }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
