import { useMemo, useState } from 'react'
import { playMatch, rng } from './game.js'
import { STRATEGIES, BY_ID } from './strategies.js'
import LineChart from '../../components/LineChart.jsx'
import { SimFrame, Slider, Button, Select, Readout, fmt } from '../../components/ui.jsx'
import './trust.css'

// Two strategies, one match. The tapes show every move; a white outline
// marks a move that came out differently from what the player meant
// (noise). The chart shows each player's average score so far.

const OPTIONS = STRATEGIES.map((s) => [s.id, s.name])

export default function MatchViewer({ a: a0 = 'tft', b: b0 = 'alld', noise: n0 = 0, rounds = 60, title = 'One match, move by move', caption }) {
  const [a, setA] = useState(a0)
  const [b, setB] = useState(b0)
  const [noise, setNoise] = useState(n0)
  const [seed, setSeed] = useState(1)
  const m = useMemo(() => playMatch(BY_ID[a], BY_ID[b], { rounds, noise, random: rng(seed) }), [a, b, noise, seed, rounds])

  const avg = (moves, other) => {
    let s = 0
    return moves.map((x, i) => {
      s += x === 'C' ? (other[i] === 'C' ? 3 : 0) : other[i] === 'C' ? 5 : 1
      return [i + 1, s / (i + 1)]
    })
  }
  const slips = m.slipsA.filter(Boolean).length + m.slipsB.filter(Boolean).length
  const series = [
    { name: BY_ID[a].name, color: BY_ID[a].color, points: avg(m.movesA, m.movesB) },
    { name: BY_ID[b].name + (a === b ? ' (copy)' : ''), color: BY_ID[b].color, points: avg(m.movesB, m.movesA), dashed: a === b },
  ]
  return (
    <SimFrame
      title={title}
      controls={
        <>
          <Select label="Player one" value={a} options={OPTIONS} onChange={setA} />
          <Select label="Player two" value={b} options={OPTIONS} onChange={setB} />
          <Slider label="Mistakes" value={noise} min={0} max={0.2} step={0.01} format={(v) => `${Math.round(v * 100)}% of moves`} onChange={setNoise} />
          <Button onClick={() => setSeed(seed + 1)}>Replay</Button>
          <Readout
            items={[
              ['player one', `${m.scoreA} pts (${fmt(m.scoreA / rounds, 2)} a round)`],
              ['player two', `${m.scoreB} pts (${fmt(m.scoreB / rounds, 2)} a round)`],
              ['mistakes', slips],
            ]}
          />
        </>
      }
      caption={caption ?? 'Green is cooperate, red is defect. Pick any two strategies; Replay reruns the match with fresh luck for the strategies that use chance.'}
    >
      <div className="pd-pad">
        <div className="pd-tape small">
          <span className="who" style={{ color: BY_ID[a].color }}>{BY_ID[a].name}</span>
          <div className="pd-tape-row">
            {m.movesA.map((x, i) => <i key={i} className={`${x}${m.slipsA[i] ? ' slip' : ''}`} />)}
          </div>
          <span className="who" style={{ color: BY_ID[b].color }}>{BY_ID[b].name}</span>
          <div className="pd-tape-row">
            {m.movesB.map((x, i) => <i key={i} className={`${x}${m.slipsB[i] ? ' slip' : ''}`} />)}
          </div>
        </div>
      </div>
      <LineChart series={series} xLabel="round" yLabel="average points" yDomain={[0, 5]} height={170} />
    </SimFrame>
  )
}
