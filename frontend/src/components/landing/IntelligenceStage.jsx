const lines = [
  'M0 86 C70 82 92 62 140 67 S222 95 282 65 S380 48 440 54',
  'M0 98 C70 108 112 79 166 86 S250 115 312 81 S390 92 440 73',
  'M0 62 C54 45 110 58 152 48 S240 31 298 50 S382 38 440 29'
]

export default function IntelligenceStage() {
  return (
    <div className="sd-story__intelligence" aria-hidden="true">
      <div className="sd-intelligence-graphs">
        {lines.map((line, index) => (
          <svg viewBox="0 0 440 130" preserveAspectRatio="none" key={line}>
            <path className={`sd-intelligence-line line-${index + 1}`} d={line} />
          </svg>
        ))}
      </div>
      <div className="sd-intelligence-score">
        <span>ENVIRONMENT</span>
        <strong>86</strong>
        <small>COMFORT SCORE</small>
      </div>
    </div>
  )
}
