import { useLayoutEffect, useRef } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import ProductVisual from './ProductVisual'
import SensorStage from './SensorStage'
import DataFlowStage from './DataFlowStage'
import IntelligenceStage from './IntelligenceStage'
import { ScrollProgress } from './Primitives'
import { useReducedMotion } from '../../hooks/useReducedMotion'

gsap.registerPlugin(ScrollTrigger)

const stages = [
  {
    eyebrow: '01 / THE DEVICE',
    title: 'One device. Every signal that shapes your space.',
    copy: 'A compact ESP32 monitor watches the conditions that influence comfort, focus, and rest.'
  },
  {
    eyebrow: '02 / THE SENSORS',
    title: 'Four readings. Collected in one quiet place.',
    copy: 'Temperature, humidity, light, and noise are measured together, so every reading keeps its environmental context.'
  },
  {
    eyebrow: '03 / THE FLOW',
    title: 'A secure path from the room to the record.',
    copy: 'The device authenticates, sends a bounded reading, and adds it to the history owned by your account.'
  },
  {
    eyebrow: '04 / INTELLIGENCE',
    title: 'From readings to decisions.',
    copy: 'Smart Dorm identifies patterns, surfaces unhealthy conditions, and helps you understand how your environment changes throughout the day.'
  }
]

export default function ScrollStory() {
  const root = useRef(null)
  const pin = useRef(null)
  const reducedMotion = useReducedMotion()

  useLayoutEffect(() => {
    const element = root.current
    if (!element || reducedMotion || window.innerWidth < 900) return undefined

    const context = gsap.context(() => {
      const copies = gsap.utils.toArray('.sd-story__copy')
      const progressItems = gsap.utils.toArray('.sd-scroll-progress li')
      const sensorNodes = gsap.utils.toArray('.sd-sensor-node, .sd-sensor-line')
      const flowNodes = gsap.utils.toArray('.sd-flow-node')
      gsap.set(copies.slice(1), { autoAlpha: 0, y: 26 })
      gsap.set(progressItems.slice(1), { opacity: 0.3 })
      gsap.set(sensorNodes, { autoAlpha: 0, scale: 0.82 })
      gsap.set('.sd-story__flow, .sd-story__intelligence', { autoAlpha: 0 })
      gsap.set(flowNodes, {
        autoAlpha: 0,
        clipPath: index => index % 2
          ? 'inset(0 100% 0 0 round 11px)'
          : 'inset(0 0 0 100% round 11px)'
      })
      gsap.set('.sd-flow-path--draw', {
        strokeDasharray: 1000,
        strokeDashoffset: 1000
      })
      gsap.set('.sd-flow-dot', { autoAlpha: 0 })

      const timeline = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: element,
          start: 'top top',
          end: '+=3600',
          scrub: 0.8,
          pin: pin.current,
          anticipatePin: 1,
          invalidateOnRefresh: true
        }
      })

      const swapCopy = (from, to, at) => {
        timeline
          .to(copies[from], { autoAlpha: 0, y: -20, duration: 0.18 }, at)
          .to(copies[to], { autoAlpha: 1, y: 0, duration: 0.22 }, at + 0.08)
          .to(progressItems[from], { opacity: 0.3, duration: 0.12 }, at)
          .to(progressItems[to], { opacity: 1, duration: 0.12 }, at + 0.06)
      }

      timeline
        .to('.sd-story__product', { scale: 1.2, y: 10, duration: 0.7 }, 0)
        .to('.sd-story__product .sd-product__top', { y: -34, duration: 0.65 }, 0.82)
        .to('.sd-story__product .sd-product__edge', { y: 12, duration: 0.65 }, 0.82)
        .to('.sd-story__product .sd-product__base', { y: 42, duration: 0.65 }, 0.82)
        .to(sensorNodes, { autoAlpha: 1, scale: 1, stagger: 0.04, duration: 0.35 }, 0.9)

      swapCopy(0, 1, 0.72)

      timeline
        .to(sensorNodes, { autoAlpha: 0, scale: 0.82, stagger: 0.025, duration: 0.25 }, 1.72)
        .to('.sd-story__product', { scale: 0.76, x: '-27%', duration: 0.5 }, 1.7)
        .to('.sd-story__product .sd-product__top, .sd-story__product .sd-product__edge, .sd-story__product .sd-product__base', { y: 0, duration: 0.35 }, 1.72)
        .to('.sd-story__flow', { autoAlpha: 1, duration: 0.3 }, 1.85)
        .to('.sd-flow-path--draw', {
          strokeDashoffset: 0,
          duration: 0.72,
          ease: 'power2.inOut'
        }, 1.86)
        .to(flowNodes, {
          autoAlpha: 1,
          clipPath: 'inset(0 0% 0 0 round 11px)',
          stagger: 0.13,
          duration: 0.34,
          ease: 'power3.out'
        }, 1.9)
        .to('.sd-flow-dot', {
          autoAlpha: 1,
          stagger: 0.08,
          duration: 0.2
        }, 2.22)

      swapCopy(1, 2, 1.55)

      timeline
        .to('.sd-story__flow', { autoAlpha: 0, duration: 0.24 }, 2.7)
        .to('.sd-story__product', { autoAlpha: 0.12, scale: 0.55, x: 0, duration: 0.42 }, 2.68)
        .to('.sd-story__intelligence', { autoAlpha: 1, duration: 0.36 }, 2.78)
        .fromTo('.sd-intelligence-line', { strokeDashoffset: 740 }, { strokeDashoffset: 0, stagger: 0.06, duration: 0.48 }, 2.82)

      swapCopy(2, 3, 2.58)
    }, element)

    return () => context.revert()
  }, [reducedMotion])

  return (
    <section className={`sd-story ${reducedMotion ? 'sd-story--static' : ''}`} id="hardware" ref={root}>
      <div className="sd-story__pin" ref={pin}>
        <div className="sd-story__backdrop" aria-hidden="true" />
        <div className="sd-story__visual">
          <div className="sd-story__product"><ProductVisual /></div>
          <SensorStage />
          <DataFlowStage />
          <IntelligenceStage />
        </div>

        <div className="sd-story__copy-stack">
          {stages.map(stage => (
            <div className="sd-story__copy" key={stage.eyebrow}>
              <p className="sd-eyebrow">{stage.eyebrow}</p>
              <h2>{stage.title}</h2>
              <p>{stage.copy}</p>
            </div>
          ))}
        </div>
        <ScrollProgress labels={['Device', 'Sensors', 'Data flow', 'Intelligence']} />
      </div>

      <div className="sd-story__mobile">
        {stages.map((stage, index) => (
          <article key={stage.eyebrow}>
            <div
              className={`sd-story__mobile-visual stage-${index + 1}`}
              data-reveal={index % 2 ? 'swipe-right' : 'swipe-left'}
              style={{ '--reveal-order': 0 }}
              aria-hidden="true"
            >
              {index === 0 && <ProductVisual compact />}
              {index === 1 && <><ProductVisual compact /><SensorStage /></>}
              {index === 2 && <DataFlowStage />}
              {index === 3 && <IntelligenceStage />}
            </div>
            <p className="sd-eyebrow" data-reveal="swipe-left" style={{ '--reveal-order': 1 }}>
              {stage.eyebrow}
            </p>
            <h2 data-reveal="swipe-up" style={{ '--reveal-order': 2 }}>{stage.title}</h2>
            <p data-reveal="fade" style={{ '--reveal-order': 3 }}>{stage.copy}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
