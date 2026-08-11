import { useEffect, useState } from 'react'

const DEFAULT_MARGIN = '0px 0px -12% 0px'

function isInsideRevealZone(element) {
  const bounds = element.getBoundingClientRect()
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth

  return (
    bounds.bottom > Math.min(48, viewportHeight * 0.08) &&
    bounds.top < viewportHeight * 0.9 &&
    bounds.right > 0 &&
    bounds.left < viewportWidth
  )
}

/**
 * A once-only viewport signal with a geometry fallback.
 *
 * Lazy sections and route transitions can mount between IntersectionObserver
 * delivery frames. The explicit geometry checks keep important content from
 * remaining in its hidden animation state when that happens.
 */
export function usePersistentInView(
  elementRef,
  { disabled = false, margin = DEFAULT_MARGIN, amount = 0.08 } = {}
) {
  const [observed, setObserved] = useState(false)

  useEffect(() => {
    if (disabled) return undefined

    const element = elementRef.current
    if (!element || typeof window === 'undefined') return undefined

    let observer
    let firstFrame
    let secondFrame
    let stopped = false

    const reveal = () => {
      if (stopped) return
      stopped = true
      setObserved(true)
      observer?.disconnect()
      window.removeEventListener('scroll', checkPosition)
      window.removeEventListener('resize', checkPosition)
      window.removeEventListener('pageshow', checkPosition)
    }

    const checkPosition = () => {
      if (isInsideRevealZone(element)) reveal()
    }

    if (!('IntersectionObserver' in window)) {
      firstFrame = window.requestAnimationFrame(reveal)
      return () => {
        stopped = true
        window.cancelAnimationFrame(firstFrame)
      }
    }

    observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) reveal()
      },
      {
        rootMargin: margin,
        threshold: Math.min(Math.max(amount, 0.01), 0.25)
      }
    )
    observer.observe(element)

    window.addEventListener('scroll', checkPosition, { passive: true })
    window.addEventListener('resize', checkPosition, { passive: true })
    window.addEventListener('pageshow', checkPosition)

    firstFrame = window.requestAnimationFrame(() => {
      checkPosition()
      secondFrame = window.requestAnimationFrame(checkPosition)
    })

    document.fonts?.ready.then(checkPosition).catch(() => {})

    return () => {
      stopped = true
      observer?.disconnect()
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
      window.removeEventListener('scroll', checkPosition)
      window.removeEventListener('resize', checkPosition)
      window.removeEventListener('pageshow', checkPosition)
    }
  }, [amount, disabled, elementRef, margin])

  return disabled || observed
}
