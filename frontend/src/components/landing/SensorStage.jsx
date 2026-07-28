const sensors = [
  ['Temperature', '72.4°F', 'sensor-temperature'],
  ['Humidity', '43%', 'sensor-humidity'],
  ['Light', '468 lx', 'sensor-light'],
  ['Noise', '31 dB', 'sensor-noise']
]

export default function SensorStage() {
  return (
    <div className="sd-story__sensors" aria-hidden="true">
      {sensors.map(([label, value, className]) => (
        <div className={`sd-sensor-node ${className}`} key={label}>
          <span><i /></span>
          <div>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        </div>
      ))}
      <span className="sd-sensor-line sd-sensor-line--one" />
      <span className="sd-sensor-line sd-sensor-line--two" />
      <span className="sd-sensor-line sd-sensor-line--three" />
      <span className="sd-sensor-line sd-sensor-line--four" />
    </div>
  )
}
