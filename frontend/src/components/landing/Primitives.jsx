import { AppLink } from '../../navigation'
import {
  MaskedText,
  Reveal as MotionReveal,
  StaggerGroup,
  StaggerItem
} from '../../motion/MotionPrimitives'

export function Container({ as: Tag = 'div', className = '', children }) {
  return <Tag className={`sd-container ${className}`}>{children}</Tag>
}

export function SectionHeading({
  eyebrow,
  title,
  copy,
  align = 'left',
  headingAs: Heading = 'h2'
}) {
  return (
    <StaggerGroup
      className={`sd-section-heading sd-section-heading--${align}`}
      amount={0.45}
      stagger={0.1}
    >
      <StaggerItem
        as="p"
        className="sd-eyebrow"
        direction="right"
        distance={18}
      >
        {eyebrow}
      </StaggerItem>
      <MaskedText as={Heading} lines={[title]} amount={0.45} />
      {copy && (
        <StaggerItem
          as="p"
          className="sd-section-copy"
          direction="fade"
          blur={8}
        >
          {copy}
        </StaggerItem>
      )}
    </StaggerGroup>
  )
}

export function CTAButton({
  to,
  children,
  variant = 'primary',
  className = '',
  onClick
}) {
  const classes = `sd-button sd-button--${variant} ${className}`
  return (
    <AppLink className={classes} to={to} onClick={onClick}>
      <span>{children}</span>
      <span aria-hidden="true">↗</span>
    </AppLink>
  )
}

export { MotionReveal as Reveal }

export function ScrollProgress({ labels }) {
  return (
    <ol className="sd-scroll-progress" aria-label="Scroll story chapters">
      {labels.map((label, index) => (
        <li key={label}>
          <span>{String(index + 1).padStart(2, '0')}</span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  )
}
