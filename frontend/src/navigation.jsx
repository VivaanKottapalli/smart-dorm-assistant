import { useCallback, useEffect, useMemo, useState } from 'react'
import { NavigationContext, useRouter } from './navigation-context'

export function RouterProvider({ children }) {
  const [pathname, setPathname] = useState(() => window.location.pathname)

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = useCallback((to, { replace = false } = {}) => {
    const nextUrl = new URL(to, window.location.origin)
    window.history[replace ? 'replaceState' : 'pushState']({}, '', nextUrl)
    setPathname(nextUrl.pathname)
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [])

  const value = useMemo(() => ({ pathname, navigate }), [pathname, navigate])
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>
}

export function AppLink({ to, onClick, target, children, ...props }) {
  const { navigate } = useRouter()

  const handleClick = event => {
    onClick?.(event)
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      target === '_blank'
    ) return

    const destination = new URL(to, window.location.origin)
    if (destination.origin !== window.location.origin) return

    event.preventDefault()
    navigate(`${destination.pathname}${destination.search}${destination.hash}`)
  }

  return (
    <a href={to} target={target} onClick={handleClick} {...props}>
      {children}
    </a>
  )
}

export function Redirect({ to }) {
  const { navigate } = useRouter()

  useEffect(() => {
    navigate(to, { replace: true })
  }, [navigate, to])

  return null
}
