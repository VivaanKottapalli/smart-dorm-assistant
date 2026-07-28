import { useEffect } from 'react'
import Lenis from 'lenis'
import { useReducedMotion } from './useReducedMotion'

export function useSmoothScroll() {
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (reducedMotion) return undefined

    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      touchMultiplier: 1.15,
      wheelMultiplier: 0.9
    })
    let frame

    const raf = time => {
      lenis.raf(time)
      frame = requestAnimationFrame(raf)
    }

    const scrollToSection = event => {
      const target = document.querySelector(event.detail)
      if (target) lenis.scrollTo(target, { offset: -72 })
    }

    frame = requestAnimationFrame(raf)
    window.addEventListener('smart-dorm-scroll', scrollToSection)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('smart-dorm-scroll', scrollToSection)
      lenis.destroy()
    }
  }, [reducedMotion])
}
