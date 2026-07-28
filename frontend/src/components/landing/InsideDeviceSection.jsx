import { motion } from 'framer-motion'
import { Container } from './Primitives'

const parts = [
  ['01', 'DHT11', 'Temperature + humidity'],
  ['02', 'Ambient light', 'Room brightness'],
  ['03', 'Sound sensor', 'Relative noise level'],
  ['04', 'ESP32', 'Wi-Fi + processing']
]

export default function InsideDeviceSection() {
  return (
    <section className="sd-inside" id="inside-device">
      <Container className="sd-inside__layout">
        <div className="sd-inside__copy">
          <motion.p
            className="sd-eyebrow"
            initial={{ opacity: 0, x: -18 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.7 }}
            transition={{ duration: 0.65 }}
          >
            INSIDE THE DEVICE
          </motion.p>
          <motion.h2
            initial={{ clipPath: 'inset(0 0 100% 0)', y: 28 }}
            whileInView={{ clipPath: 'inset(0 0 0% 0)', y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          >
            A small monitor with a complete point of view.
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, filter: 'blur(9px)' }}
            whileInView={{ opacity: 1, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.65 }}
            transition={{ duration: 0.75, delay: 0.16 }}
          >
            Each part has one clear responsibility. Together, they capture the
            physical state of the room and prepare a single authenticated reading.
          </motion.p>

          <ol className="sd-inside__parts">
            {parts.map(([number, title, copy], index) => (
              <motion.li
                key={title}
                initial={{ opacity: 0.28, x: -20 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.8 }}
                transition={{ duration: 0.5, delay: index * 0.09 }}
              >
                <span>{number}</span>
                <div><strong>{title}</strong><small>{copy}</small></div>
              </motion.li>
            ))}
          </ol>
        </div>

        <div
          className="sd-inside__lab"
          aria-label="Exploded view of the Smart Dorm monitor"
        >
          <div className="sd-inside__halo" aria-hidden="true" />
          <div className="sd-inside__label sd-inside__label--one"><i />DHT11</div>
          <div className="sd-inside__label sd-inside__label--two"><i />LIGHT</div>
          <div className="sd-inside__label sd-inside__label--three"><i />SOUND</div>
          <div className="sd-inside__label sd-inside__label--four"><i />ESP32</div>

          <div className="sd-inside__layer sd-inside__layer--lid">
            <span>SMART DORM</span><i />
          </div>
          <div className="sd-inside__layer sd-inside__layer--board">
            <span className="sd-chip sd-chip--main">ESP32</span>
            <span className="sd-chip sd-chip--sensor">DHT</span>
            <span className="sd-chip sd-chip--light" />
            <span className="sd-chip sd-chip--sound" />
            <i /><i /><i /><i /><i /><i />
          </div>
          <div className="sd-inside__layer sd-inside__layer--base" />
          <div className="sd-inside__ground" aria-hidden="true" />
        </div>
      </Container>
    </section>
  )
}
