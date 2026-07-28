import { useLayoutEffect } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useReducedMotion } from './useReducedMotion'

gsap.registerPlugin(ScrollTrigger)

export function useLandingMotionSystem(rootRef) {
  const reducedMotion = useReducedMotion()

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root || reducedMotion || window.innerWidth < 820) return undefined

    let context
    let mutationObserver
    let refreshFrame
    const requiredSections = [
      '.sd-impact',
      '.sd-dashboard-section',
      '.sd-inside',
      '.sd-architecture__map',
      '.sd-analytics-story__canvas',
      '.sd-final-cta'
    ]

    const initialize = () => {
      if (context) return true
      if (!requiredSections.every(selector => root.querySelector(selector))) return false

      context = gsap.context(() => {
      gsap.to('.sd-impact', {
        '--sd-arc-turn': '42deg',
        '--sd-impact-light': 1,
        ease: 'none',
        scrollTrigger: {
          trigger: '.sd-impact',
          start: 'top bottom',
          end: 'bottom top',
          scrub: 1
        }
      })

      gsap.to('.sd-dashboard', {
        yPercent: -2.4,
        ease: 'none',
        scrollTrigger: {
          trigger: '.sd-dashboard-section',
          start: 'top bottom',
          end: 'bottom top',
          scrub: 1.1
        }
      })

      const hardwareTimeline = gsap.timeline({
        scrollTrigger: {
          trigger: '.sd-inside',
          start: 'top 72%',
          end: 'bottom 22%',
          scrub: 0.9
        }
      })

      hardwareTimeline
        .fromTo(
          '.sd-inside__lab',
          { autoAlpha: 0, y: 45 },
          { autoAlpha: 1, y: 0, duration: 0.14, ease: 'power3.out' }
        )
        .to('.sd-inside__layer--lid', { y: -56, duration: 0.18, ease: 'power3.out' }, 0.1)
        .to('.sd-inside__layer--board', { y: 4, duration: 0.18, ease: 'power3.out' }, 0.1)
        .to('.sd-inside__layer--base', { y: 68, duration: 0.18, ease: 'power3.out' }, 0.1)
        .fromTo(
          '.sd-inside__label',
          { autoAlpha: 0, scaleX: 0.7 },
          { autoAlpha: 1, scaleX: 1, stagger: 0.025, duration: 0.14 },
          0.18
        )
        .fromTo(
          '.sd-chip',
          { filter: 'brightness(1)' },
          {
            filter: 'brightness(1.8) drop-shadow(0 0 8px rgba(142,171,255,.35))',
            stagger: 0.035,
            duration: 0.16
          },
          0.28
        )
        .to('.sd-chip', { filter: 'brightness(1)', stagger: 0.025, duration: 0.13 }, 0.5)
        .to('.sd-inside__label', { autoAlpha: 0.35, duration: 0.12 }, 0.68)
        .to('.sd-inside__layer--lid', { y: 0, duration: 0.2, ease: 'power4.out' }, 0.72)
        .to('.sd-inside__layer--board', { y: 0, duration: 0.2, ease: 'power4.out' }, 0.72)
        .to('.sd-inside__layer--base', { y: 0, duration: 0.2, ease: 'power4.out' }, 0.72)

      const architectureNodes = gsap.utils.toArray('.sd-architecture__node')
      const architectureTimeline = gsap.timeline({
        scrollTrigger: {
          trigger: '.sd-architecture__map',
          start: 'top 76%',
          end: 'bottom 28%',
          scrub: 0.7
        }
      })

      architectureNodes.forEach((node, index) => {
        architectureTimeline
          .to(node, {
            borderColor: 'rgba(142,171,255,.42)',
            boxShadow: '0 24px 70px rgba(69,94,164,.22)',
            duration: 0.12
          }, index * 0.16)
          .to(node, {
            borderColor: 'rgba(255,255,255,.14)',
            boxShadow: '0 24px 60px rgba(0,0,0,.36)',
            duration: 0.12
          }, index * 0.16 + 0.14)
      })

      gsap.fromTo(
        '.sd-analytics-story__canvas',
        { clipPath: 'inset(0 100% 0 0)' },
        {
          clipPath: 'inset(0 0% 0 0)',
          ease: 'power4.out',
          scrollTrigger: {
            trigger: '.sd-analytics-story__canvas',
            start: 'top 84%',
            end: 'top 38%',
            scrub: 0.65
          }
        }
      )

      gsap.to('.sd-final-cta__scene', {
        scale: 1.035,
        opacity: 0.9,
        ease: 'none',
        scrollTrigger: {
          trigger: '.sd-final-cta',
          start: 'top bottom',
          end: 'bottom top',
          scrub: 1
        }
      })
      }, root)

      refreshFrame = window.requestAnimationFrame(() => ScrollTrigger.refresh())
      return true
    }

    if (!initialize()) {
      mutationObserver = new MutationObserver(() => {
        if (!initialize()) return
        mutationObserver.disconnect()
      })
      mutationObserver.observe(root, { childList: true, subtree: true })
    }

    return () => {
      mutationObserver?.disconnect()
      if (refreshFrame) window.cancelAnimationFrame(refreshFrame)
      context?.revert()
    }
  }, [reducedMotion, rootRef])
}
