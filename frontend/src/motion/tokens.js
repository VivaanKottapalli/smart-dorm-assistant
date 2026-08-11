export const MOTION = Object.freeze({
  ease: [0.22, 1, 0.36, 1],
  easeEmphasized: [0.16, 1, 0.3, 1],
  duration: Object.freeze({
    fast: 0.24,
    route: 0.34,
    standard: 0.72,
    slow: 0.92
  }),
  distance: Object.freeze({
    small: 16,
    medium: 32,
    large: 44
  }),
  stagger: Object.freeze({
    tight: 0.06,
    standard: 0.085,
    relaxed: 0.11
  }),
  viewport: Object.freeze({
    amount: 0.16,
    margin: '0px 0px -12% 0px'
  })
})

export const routeMotion = {
  hidden: { opacity: 0, y: 12, filter: 'blur(5px)' },
  visible: { opacity: 1, y: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, y: -8, filter: 'blur(3px)' }
}

export function revealMotion({
  direction = 'up',
  distance = MOTION.distance.medium,
  blur = 8,
  scale = 1
} = {}) {
  const offset = {
    up: { y: distance },
    down: { y: -distance },
    left: { x: distance },
    right: { x: -distance },
    fade: {},
    scale: { scale: scale === 1 ? 0.975 : scale }
  }[direction] || { y: distance }

  return {
    hidden: {
      opacity: 0,
      filter: blur ? `blur(${blur}px)` : 'blur(0px)',
      ...offset
    },
    visible: {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      filter: 'blur(0px)'
    },
    exit: {
      opacity: 0,
      y: Math.min(distance, MOTION.distance.small),
      scale: direction === 'scale' ? 0.985 : 1,
      filter: blur ? `blur(${Math.min(blur, 4)}px)` : 'blur(0px)'
    }
  }
}
