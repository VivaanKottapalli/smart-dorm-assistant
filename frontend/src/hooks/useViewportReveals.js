import { useLayoutEffect } from 'react'
import { useReducedMotion } from './useReducedMotion'

const revealGroups = [
  { selector: '.sd-dashboard__sidebar', kind: 'swipe-left' },
  { selector: '.sd-analytics-story__average', kind: 'fade' },
  { selector: '.sd-analytics-story__axis span', kind: 'swipe-up' },
  { selector: '.sd-analytics-story__observations > small', kind: 'fade' }
]

function findMatches(scope, selector) {
  return [
    ...(scope.matches?.(selector) ? [scope] : []),
    ...scope.querySelectorAll(selector)
  ]
}

export function useViewportReveals(rootRef) {
  const reducedMotion = useReducedMotion()

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return undefined

    const revealImmediately = reducedMotion || !('IntersectionObserver' in window)
    const observer = revealImmediately
      ? null
      : new IntersectionObserver(
        entries => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          })
        },
        { rootMargin: '0px 0px -18% 0px', threshold: 0.08 }
      )

    const assignRevealMetadata = scope => {
      revealGroups.forEach(({ selector, kind, start = 0 }) => {
        findMatches(scope, selector).forEach((target, index) => {
          if (!target.dataset.reveal) target.dataset.reveal = kind
          if (!target.style.getPropertyValue('--reveal-order')) {
            target.style.setProperty('--reveal-order', start + index)
          }
        })
      })
    }

    const observeTargets = scope => {
      assignRevealMetadata(scope)
      const targets = [
        ...(scope.matches?.('[data-reveal]') ? [scope] : []),
        ...scope.querySelectorAll('[data-reveal]')
      ]

      targets.forEach(target => {
        if (target.classList.contains('sd-observed') || target.classList.contains('is-visible')) return
        if (revealImmediately) {
          target.classList.add('is-visible')
          return
        }
        target.classList.add('sd-observed')
        observer?.observe(target)
      })
    }

    observeTargets(root)

    const mutationObserver = new MutationObserver(mutations => {
      mutations.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) observeTargets(node)
        })
      })
    })
    mutationObserver.observe(root, { childList: true, subtree: true })

    return () => {
      observer?.disconnect()
      mutationObserver.disconnect()
    }
  }, [reducedMotion, rootRef])
}
