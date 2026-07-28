import { useRef } from 'react'
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion'
import { useReducedMotion } from '../../hooks/useReducedMotion'

export default function ProductVisual({
  className = '',
  compact = false,
  showSignal = true
}) {
  const root = useRef(null)
  const reducedMotion = useReducedMotion()
  const pointerX = useMotionValue(0)
  const pointerY = useMotionValue(0)
  const smoothX = useSpring(pointerX, { stiffness: 90, damping: 18 })
  const smoothY = useSpring(pointerY, { stiffness: 90, damping: 18 })
  const rotateY = useTransform(smoothX, [-0.5, 0.5], [-4, 4])
  const rotateX = useTransform(smoothY, [-0.5, 0.5], [4, -4])

  const handlePointerMove = event => {
    if (reducedMotion || window.matchMedia('(pointer: coarse)').matches) return
    const rect = root.current.getBoundingClientRect()
    pointerX.set((event.clientX - rect.left) / rect.width - 0.5)
    pointerY.set((event.clientY - rect.top) / rect.height - 0.5)
  }

  const resetPointer = () => {
    pointerX.set(0)
    pointerY.set(0)
  }

  return (
    <motion.div
      ref={root}
      className={`sd-product ${compact ? 'sd-product--compact' : ''} ${className}`}
      style={reducedMotion ? undefined : { rotateX, rotateY }}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetPointer}
      aria-hidden="true"
    >
      <div className="sd-product__halo" />
      {showSignal && (
        <div className="sd-product__signal">
          <i />
          <i />
          <i />
        </div>
      )}
      <div className="sd-product__shadow" />
      <div className="sd-product__body">
        <div className="sd-product__top">
          <span className="sd-product__led" />
          <span className="sd-product__wordmark">SMART DORM</span>
          <span className="sd-product__vent sd-product__vent--one" />
          <span className="sd-product__vent sd-product__vent--two" />
        </div>
        <div className="sd-product__edge">
          <span />
        </div>
        <div className="sd-product__base" />
      </div>
    </motion.div>
  )
}
