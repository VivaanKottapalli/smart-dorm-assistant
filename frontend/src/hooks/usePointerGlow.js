import { useEffect } from 'react'
import { useReducedMotion } from './useReducedMotion'

const GLOW_TARGETS = [
  '.sd-dashboard__metrics article',
  '.sd-dashboard__chart',
  '.sd-dashboard__conditions',
  '.sd-impact__signals article',
  '.sd-architecture__node',
  '.sd-analytics-story__observations article',
  '.metric-card',
  '.chart-card',
  '.panel-card',
  '.device-card',
  '.settings-account',
  '.settings-pipeline'
].join(',')

export function usePointerGlow() {
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (
      reducedMotion ||
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) return undefined

    let frame = 0
    let latestEvent = null

    const updateGlow = event => {
      latestEvent = event
      if (frame) return

      frame = requestAnimationFrame(() => {
        frame = 0
        const target = latestEvent?.target?.closest?.(GLOW_TARGETS)
        if (!target) return

        const bounds = target.getBoundingClientRect()
        target.style.setProperty('--pointer-x', `${latestEvent.clientX - bounds.left}px`)
        target.style.setProperty('--pointer-y', `${latestEvent.clientY - bounds.top}px`)
      })
    }

    document.addEventListener('pointermove', updateGlow, { passive: true })
    return () => {
      document.removeEventListener('pointermove', updateGlow)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [reducedMotion])
}
