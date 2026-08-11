import { useRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { usePersistentInView } from './usePersistentInView'

function RevealHarness() {
  const ref = useRef(null)
  const visible = usePersistentInView(ref)
  return <div ref={ref} data-testid="reveal-target" data-visible={visible} />
}

describe('usePersistentInView', () => {
  let observerCallback
  let bounds

  beforeEach(() => {
    bounds = {
      top: 1400,
      bottom: 1500,
      left: 0,
      right: 300,
      width: 300,
      height: 100,
      x: 0,
      y: 1400,
      toJSON: () => ({})
    }

    class ObserverStub {
      constructor(callback) {
        observerCallback = callback
      }

      observe() {}
      disconnect() {}
    }

    vi.stubGlobal('IntersectionObserver', ObserverStub)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => bounds)
  })

  afterEach(() => {
    cleanup()
  })

  it('reveals once when the observer reports an intersection', () => {
    render(<RevealHarness />)
    expect(screen.getByTestId('reveal-target').dataset.visible).toBe('false')

    act(() => observerCallback([{ isIntersecting: true }]))

    expect(screen.getByTestId('reveal-target').dataset.visible).toBe('true')
  })

  it('recovers when a lazy or remounted element is already in the viewport', () => {
    render(<RevealHarness />)
    bounds = { ...bounds, top: 120, bottom: 260, y: 120 }

    fireEvent.scroll(window)

    expect(screen.getByTestId('reveal-target').dataset.visible).toBe('true')
  })
})
