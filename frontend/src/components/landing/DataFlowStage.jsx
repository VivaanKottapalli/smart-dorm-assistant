export default function DataFlowStage() {
  const flowPath = 'M100 170 C210 170 220 80 330 80 S470 170 540 170 S650 260 730 272'

  return (
    <div className="sd-story__flow" aria-hidden="true">
      <svg viewBox="0 0 860 340" preserveAspectRatio="none">
        <path className="sd-flow-path sd-flow-path--track" d={flowPath} />
        <path className="sd-flow-path sd-flow-path--draw" d={flowPath} />
        <circle className="sd-flow-dot sd-flow-dot--one" r="5">
          <animateMotion dur="3.2s" repeatCount="indefinite" path={flowPath} />
        </circle>
        <circle className="sd-flow-dot sd-flow-dot--two" r="3">
          <animateMotion begin="-1.4s" dur="3.2s" repeatCount="indefinite" path={flowPath} />
        </circle>
      </svg>
      <div className="sd-flow-node sd-flow-node--device"><span>01</span><strong>Signals</strong></div>
      <div className="sd-flow-node sd-flow-node--esp"><span>02</span><strong>ESP32</strong></div>
      <div className="sd-flow-node sd-flow-node--api"><span>03</span><strong>Secure API</strong></div>
      <div className="sd-flow-node sd-flow-node--data"><span>04</span><strong>History</strong></div>
    </div>
  )
}
