import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { AppLink } from '../../navigation'

const links = [
  ['Overview', '#overview'],
  ['How it works', '#hardware'],
  ['Inside the device', '#inside-device'],
  ['Analytics', '#intelligence']
]

export default function Navbar({ authenticated }) {
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [activeSection, setActiveSection] = useState('#overview')
  const authTarget = authenticated ? '/dashboard' : '/register'
  const signInTarget = authenticated ? '/dashboard' : '/login'

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 28)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])

  useEffect(() => {
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        if (visible?.target?.id) setActiveSection(`#${visible.target.id}`)
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: [0, 0.15, 0.35] }
    )
    const observed = new Set()
    const observeAvailableSections = () => {
      links.forEach(([, target]) => {
        const section = document.querySelector(target)
        if (!section || observed.has(section)) return
        observed.add(section)
        observer.observe(section)
      })
    }
    observeAvailableSections()
    const mutationObserver = new MutationObserver(observeAvailableSections)
    mutationObserver.observe(document.querySelector('main'), { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      mutationObserver.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return undefined
    const closeOnEscape = event => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [menuOpen])

  const scrollTo = (event, target) => {
    event.preventDefault()
    setMenuOpen(false)
    window.dispatchEvent(new CustomEvent('smart-dorm-scroll', { detail: target }))
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelector(target)?.scrollIntoView()
    }
  }

  return (
    <motion.header
      className={`sd-nav ${scrolled ? 'sd-nav--scrolled' : ''}`}
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="sd-nav__inner">
        <a
          className="sd-brand"
          href="#overview"
          onClick={event => scrollTo(event, '#overview')}
          aria-label="Smart Dorm home"
        >
          <span className="sd-brand__mark"><i /></span>
          <span>Smart Dorm</span>
        </a>

        <nav
          className={`sd-nav__menu ${menuOpen ? 'is-open' : ''}`}
          id="landing-navigation"
          aria-label="Main navigation"
        >
          {links.map(([label, target]) => (
            <a
              className={activeSection === target ? 'is-active' : ''}
              href={target}
              onClick={event => scrollTo(event, target)}
              key={target}
              aria-current={activeSection === target ? 'location' : undefined}
            >
              {label}
            </a>
          ))}
          <div className="sd-nav__mobile-actions">
            <AppLink to={signInTarget}>Sign In</AppLink>
            <AppLink className="sd-nav__primary" to={authTarget}>Start Monitoring</AppLink>
          </div>
        </nav>

        <div className="sd-nav__actions">
          <AppLink to={signInTarget}>Sign In</AppLink>
          <AppLink className="sd-nav__primary" to={authTarget}>Start Monitoring</AppLink>
        </div>

        <button
          type="button"
          className={`sd-nav__toggle ${menuOpen ? 'is-open' : ''}`}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="landing-navigation"
          onClick={() => setMenuOpen(current => !current)}
        >
          <span />
          <span />
        </button>
      </div>
    </motion.header>
  )
}
