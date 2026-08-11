import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import { RouterProvider } from './navigation'

describe('application routes', () => {
  beforeEach(() => {
    class ObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', ObserverStub)
    vi.stubGlobal('ResizeObserver', ObserverStub)
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    cleanup()
  })

  it('renders the animated landing route without hiding its primary content', () => {
    render(
      <RouterProvider>
        <App />
      </RouterProvider>
    )

    expect(screen.getByRole('heading', {
      name: 'Your room is always telling you something.'
    })).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Start Monitoring' }).length).toBeGreaterThan(0)
  })
})
