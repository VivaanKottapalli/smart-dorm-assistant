import { lazy, Suspense, useRef } from 'react'
import Footer from '../components/landing/Footer'
import HeroSection from '../components/landing/HeroSection'
import ImpactSection from '../components/landing/ImpactSection'
import Navbar from '../components/landing/Navbar'
import { useLandingMotionSystem } from '../hooks/useLandingMotionSystem'
import { useSmoothScroll } from '../hooks/useSmoothScroll'
import { useViewportReveals } from '../hooks/useViewportReveals'
import '../styles/landing.css'

const ScrollStory = lazy(() => import('../components/landing/ScrollStory'))
const DashboardPreview = lazy(() => import('../components/landing/DashboardPreview'))
const InsideDeviceSection = lazy(() => import('../components/landing/InsideDeviceSection'))
const ArchitectureSection = lazy(() => import('../components/landing/ArchitectureSection'))
const AnalyticsStorySection = lazy(() => import('../components/landing/AnalyticsStorySection'))
const FinalCTA = lazy(() => import('../components/landing/FinalCTA'))

export default function LandingPage({ authenticated = false }) {
  const root = useRef(null)
  useSmoothScroll()
  useViewportReveals(root)
  useLandingMotionSystem(root)

  return (
      <div className="landing-page" ref={root}>
        <a className="sd-skip-link" href="#landing-main">
          Skip to main content
        </a>
        <Navbar authenticated={authenticated} />
        <main id="landing-main" tabIndex="-1">
          <HeroSection authenticated={authenticated} />
          <ImpactSection />
          <Suspense fallback={<SectionLoader />}>
            <ScrollStory />
          </Suspense>
          <Suspense fallback={<SectionLoader />}>
            <DashboardPreview />
          </Suspense>
          <Suspense fallback={<SectionLoader />}>
            <InsideDeviceSection />
          </Suspense>
          <Suspense fallback={<SectionLoader />}>
            <ArchitectureSection />
          </Suspense>
          <Suspense fallback={<SectionLoader />}>
            <AnalyticsStorySection />
          </Suspense>
          <Suspense fallback={<SectionLoader compact />}>
            <FinalCTA authenticated={authenticated} />
          </Suspense>
        </main>
        <Footer />
      </div>
  )
}

function SectionLoader({ compact = false }) {
  return <div className={`sd-section-loader ${compact ? 'is-compact' : ''}`} aria-hidden="true"><i /></div>
}
