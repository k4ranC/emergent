// A small dependency-free SVG line chart used inside the simulators
// (energy drift, rotation curves, timings).
//
// series: [{ name, color, points: [[x, y], ...], dashed?, dots? }]

export default function LineChart({ series, xLabel, yLabel, xDomain, yDomain, logX, logY, height = 200, xTicks, yTicks, note }) {
  const W = 640
  const H = height
  const m = { l: 52, r: 14, t: 12, b: 36 }
  const all = series.flatMap((s) => s.points)
  const tx = logX ? Math.log10 : (v) => v
  const ty = logY ? Math.log10 : (v) => v
  const xs = all.map((p) => tx(p[0])).filter(Number.isFinite)
  const ys = all.map((p) => ty(p[1])).filter(Number.isFinite)
  const [x0, x1] = xDomain ? xDomain.map(tx) : [Math.min(...xs), Math.max(...xs)]
  let [y0, y1] = yDomain ? yDomain.map(ty) : [Math.min(...ys), Math.max(...ys)]
  if (!Number.isFinite(y0) || !Number.isFinite(y1)) [y0, y1] = [0, 1]
  if (y0 === y1) [y0, y1] = [y0 - 1, y1 + 1]
  const sx = (v) => m.l + ((tx(v) - x0) / (x1 - x0 || 1)) * (W - m.l - m.r)
  const sy = (v) => H - m.b - ((ty(v) - y0) / (y1 - y0 || 1)) * (H - m.t - m.b)
  const ticks = (a, b, count, log) => {
    if (log) {
      const out = []
      for (let e = Math.ceil(a); e <= Math.floor(b); e++) out.push(10 ** e)
      return out
    }
    const step = niceStep((b - a) / count)
    const out = []
    for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(+v.toPrecision(6))
    return out
  }
  const xt = xTicks ?? ticks(x0, x1, 5, logX)
  const yt = yTicks ?? ticks(y0, y1, 4, logY)
  const tickFmt = (v) => (Math.abs(v) >= 1000 ? `${v / 1000}k` : Math.abs(v) < 0.01 && v !== 0 ? v.toExponential(0) : `${v}`)
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} against ${xLabel}`}>
        {yt.map((v) => (
          <g key={`y${v}`}>
            <line x1={m.l} x2={W - m.r} y1={sy(v)} y2={sy(v)} className="grid" />
            <text x={m.l - 6} y={sy(v) + 4} textAnchor="end" className="tick">
              {tickFmt(v)}
            </text>
          </g>
        ))}
        {xt.map((v) => (
          <text key={`x${v}`} x={sx(v)} y={H - m.b + 16} textAnchor="middle" className="tick">
            {tickFmt(v)}
          </text>
        ))}
        <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" className="axis">
          {xLabel}
        </text>
        <text x={12} y={(m.t + H - m.b) / 2} textAnchor="middle" className="axis" transform={`rotate(-90 12 ${(m.t + H - m.b) / 2})`}>
          {yLabel}
        </text>
        {series.map((s) => {
          const pts = s.points.filter((p) => Number.isFinite(tx(p[0])) && Number.isFinite(ty(p[1])))
          if (!pts.length) return null
          const d = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${Math.max(m.t, Math.min(H - m.b, sy(p[1]))).toFixed(1)}`).join('')
          return (
            <g key={s.name}>
              {!s.dotsOnly && <path d={d} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dashed ? '5 4' : undefined} />}
              {(s.dots || s.dotsOnly) && pts.map((p, i) => <circle key={i} cx={sx(p[0])} cy={sy(p[1])} r={3} fill={s.color} />)}
            </g>
          )
        })}
      </svg>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
        {note && <span className="legend-note">{note}</span>}
      </div>
    </figure>
  )
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw || 1))
  const f = raw / p
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p
}
