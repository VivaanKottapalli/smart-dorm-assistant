export default function Footer() {
  return (
    <footer className="sd-footer" id="privacy">
      <div data-reveal="footer" style={{ '--reveal-order': 0 }}>
        <a className="sd-brand" href="#overview" aria-label="Smart Dorm home">
          <span className="sd-brand__mark"><i /></span>
          <span>Smart Dorm</span>
        </a>
        <p>Environmental awareness, built for the room you live in.</p>
      </div>
      <div data-reveal="footer" style={{ '--reveal-order': 1 }}>
        <strong>System</strong>
        <span>ESP32</span>
        <span>FastAPI</span>
        <span>PostgreSQL</span>
        <span>React</span>
      </div>
      <div data-reveal="footer" style={{ '--reveal-order': 2 }}>
        <strong>Project</strong>
        <a href="https://github.com/VivaanKottapalli/smart-dorm-assistant" target="_blank" rel="noreferrer">GitHub</a>
        <a href="mailto:hello@smartdorm.local">Contact</a>
        <a href="#privacy">Privacy</a>
      </div>
      <p
        className="sd-footer__legal"
        data-reveal="footer"
        style={{ '--reveal-order': 3 }}
      >
        © 2026 Smart Dorm. Built for environmental understanding.
      </p>
    </footer>
  )
}
