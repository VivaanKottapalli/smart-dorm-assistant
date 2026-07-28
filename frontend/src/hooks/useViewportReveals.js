import { useLayoutEffect } from 'react'
import { useReducedMotion } from './useReducedMotion'

const revealGroups = [
  { selector: '.sd-impact__index', kind: 'swipe-left' },
  { selector: '.sd-impact__statement > .sd-eyebrow', kind: 'swipe-left' },
  { selector: '.sd-impact__statement > h2', kind: 'swipe-up', start: 1 },
  { selector: '.sd-impact__statement > p:last-child', kind: 'fade', start: 2 },
  { selector: '.sd-impact__signals article', kind: 'pop' },

  { selector: '.sd-dashboard__sidebar', kind: 'swipe-left' },
  { selector: '.sd-dashboard__main > header', kind: 'swipe-up' },
  { selector: '.sd-dashboard__intro > *', kind: 'swipe-up' },
  { selector: '.sd-dashboard__metrics article', kind: 'pop' },
  { selector: '.sd-dashboard__lower > article', kind: 'pop', start: 1 },

  { selector: '.sd-inside__copy > .sd-eyebrow', kind: 'swipe-left' },
  { selector: '.sd-inside__copy > h2', kind: 'swipe-up', start: 1 },
  { selector: '.sd-inside__copy > p:not(.sd-eyebrow)', kind: 'fade', start: 2 },
  { selector: '.sd-inside__parts li', kind: 'swipe-left', start: 1 },
  { selector: '.sd-inside__lab', kind: 'pop', start: 2 },

  { selector: '.sd-architecture__heading > .sd-eyebrow', kind: 'swipe-left' },
  { selector: '.sd-architecture__heading > h2', kind: 'swipe-up', start: 1 },
  { selector: '.sd-architecture__heading > p:last-child', kind: 'fade', start: 2 },
  { selector: '.sd-architecture__node', kind: 'pop' },
  { selector: '.sd-architecture__capabilities span', kind: 'swipe-up' },

  { selector: '.sd-analytics-story__heading .sd-eyebrow', kind: 'swipe-left' },
  { selector: '.sd-analytics-story__heading h2', kind: 'swipe-up', start: 1 },
  { selector: '.sd-analytics-story__heading > p', kind: 'fade', start: 2 },
  { selector: '.sd-analytics-story__scale span', kind: 'swipe-left' },
  { selector: '.sd-analytics-story__average', kind: 'fade' },
  { selector: '.sd-analytics-story__axis span', kind: 'swipe-up' },
  { selector: '.sd-analytics-story__observations > small', kind: 'fade' },
  { selector: '.sd-analytics-story__observations article', kind: 'swipe-right' },

  { selector: '.sd-final-cta__copy > *', kind: 'swipe-up' }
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
