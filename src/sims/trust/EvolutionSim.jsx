import { useMemo, useRef, useState } from 'react'
import { payoffMatrix, step } from './evolution.js'
import { STRATEGIES, BY_ID } from './strategies.js'
import Chips from './Chips.jsx'
import LineChart from '../../components/LineChart.jsx'
import { SimFrame, Slider, Button, Readout, useVisible, useAnimation, fmt } from '../../components/ui.jsx'
import './trust.css'

// A population that copies whatever is working. Each generation, every
// strategy's share of the population grows or shrinks in proportion to its
// average score against the current mix (the replicator equation).

const GENERATIONS = 600

// starting shares in STRATEGIES order; `shares` is an object like { tft: 0.05, alld: 0.45 }
function on0Shares(entrants, shares) {
  const ids = STRATEGIES.map((s) => s.id).filter((id) => entrants.includes(id))
  if (!shares) return ids.map(() => 1 / ids.length)
  const total = ids.reduce((t, id) => t + (shares[id] ?? 0), 0)
  return ids.map((id) => (shares[id] ?? 0) / total)
}

function StackChart({ history, ids, height = 220 }) {
  const W = 640
  const H = height
  const m = { l: 40, r: 10, t: 8, b: 28 }
  const n = history.length
  const sx = (g) => m.l + (g / GENERATIONS) * (W - m.l - m.r)
  const sy = (v) => H - m.b - v * (H - m.t - m.b)
  // cumulative bands, bottom to top
  const bands = []
  const lower = new Float64Array(n)
  ids.forEach((id, k) => {
    const upper = history.map((x, g) => lower[g] + x[k])
    const top = upper.map((v, g) => `${g ? 'L' : 'M'}${sx(g).toFixed(1)},${sy(v).toFixed(1)}`).join('')
    const bottom = Array.from(lower)
      .map((v, g) => [g, v])
      .reverse()
      .map(([g, v]) => `L${sx(g).toFixed(1)},${sy(v).toFixed(1)}`)
      .join('')
    bands.push(<path key={id} d={`${top}${bottom}Z`} fill={BY_ID[id].color} opacity={0.9} />)
    upper.forEach((v, g) => (lower[g] = v))
  })
  return (
    <figure className="chart pd-stack">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="share of the population for each strategy over generations">
        <rect x={m.l} y={m.t} width={W - m.l - m.r} height={H - m.t - m.b} fill="rgba(255,255,255,0.03)" />
        {bands}
        {[0, 0.5, 1].map((v) => (
          <text key={v} x={m.l - 6} y={sy(v) + 4} textAnchor="end" className="tick">
            {v * 100}%
          </text>
        ))}
        {[0, 200, 400, 600].map((g) => (
          <text key={g} x={sx(g)} y={H - m.b + 16} textAnchor="middle" className="tick">
            {g}
          </text>
        ))}
        <text x={(m.l + W - m.r) / 2} y={H - 2} textAnchor="middle" className="axis">
          generation
        </text>
      </svg>
    </figure>
  )
}

export default function EvolutionSim({
  entrants = ['allc', 'alld', 'tft'],
  shares: shares0,
  noise: n0 = 0,
  mutation: mu0 = 0,
  title = 'Evolution',
  caption,
}) {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [on, setOn] = useState(() => STRATEGIES.map((s) => s.id).filter((id) => entrants.includes(id)))
  const [noise, setNoise] = useState(n0)
  const [mutation, setMutation] = useState(mu0)
  const [start, setStart] = useState(() => on0Shares(entrants, shares0))
  const [running, setRunning] = useState(true)
  const [, setTick] = useState(0)
  // the run lives in refs so several generations can be added per frame
  const run = useRef({ history: [Float64Array.from(start)], mean: [] })
  const ids = STRATEGIES.map((s) => s.id).filter((id) => on.includes(id))
  const A = useMemo(() => payoffMatrix(ids.map((id) => BY_ID[id]), { noise, repeats: 10, rounds: 200 }), [ids.join(), noise])

  const restart = (shares = start) => {
    run.current = { history: [Float64Array.from(shares)], mean: [] }
    setRunning(true)
    setTick((t) => t + 1)
  }
  // a change of entrants starts over with equal shares; a change of noise
  // or newcomers carries on from the current mix
  const toggle = (next) => {
    const ordered = STRATEGIES.map((s) => s.id).filter((id) => next.includes(id))
    const eq = ordered.map(() => 1 / ordered.length)
    setOn(ordered)
    setStart(eq)
    restart(eq)
  }

  useAnimation(visible && running, () => {
    const r = run.current
    if (r.history[0].length !== A.length) return
    for (let k = 0; k < 3 && r.history.length <= GENERATIONS; k++) {
      const s = step(r.history[r.history.length - 1], A, mutation)
      r.mean.push([r.history.length - 1, s.mean])
      r.history.push(s.shares)
    }
    if (r.history.length > GENERATIONS) setRunning(false)
    setTick((t) => t + 1)
  })

  const { history, mean } = run.current
  const now = history[history.length - 1]
  const leader = ids.map((id, i) => [id, now[i] ?? 0]).sort((a, b) => b[1] - a[1])[0]
  return (
    <SimFrame
      frameRef={frameRef}
      title={title}
      controls={
        <>
          <Chips strategies={STRATEGIES} on={on} onToggle={toggle} />
          <Slider label="Mistakes" value={noise} min={0} max={0.15} step={0.01} format={(v) => `${Math.round(v * 100)}% of moves`} onChange={setNoise} />
          <Slider label="Newcomers" value={mutation} min={0} max={0.01} step={0.0005} format={(v) => (v ? `${fmt(v * 100, 2)}% a generation` : 'none')} onChange={setMutation} />
          <Button onClick={() => setRunning(!running)} active={running}>{running ? 'Pause' : 'Play'}</Button>
          <Button onClick={() => restart()}>Restart</Button>
          <Readout
            items={[
              ['generation', history.length - 1],
              ['largest', leader ? `${BY_ID[leader[0]].name} ${Math.round(leader[1] * 100)}%` : '-'],
              ['average score', mean.length ? fmt(mean[mean.length - 1][1], 2) : '-'],
            ]}
          />
        </>
      }
      caption={caption}
    >
      <StackChart history={history} ids={ids} />
      <LineChart
        series={[{ name: 'average points per round across the population', color: '#ffffff', points: mean.length ? mean : [[0, 0]] }]}
        xLabel="generation"
        yLabel="avg points"
        xDomain={[0, GENERATIONS]}
        yDomain={[0, 3.2]}
        height={130}
      />
    </SimFrame>
  )
}
