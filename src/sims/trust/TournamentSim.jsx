import { useMemo, useState } from 'react'
import { tournament } from './tournament.js'
import { STRATEGIES } from './strategies.js'
import Chips from './Chips.jsx'
import { SimFrame, Slider, Button, fmt } from '../../components/ui.jsx'
import './trust.css'

// Axelrod's round robin. Every strategy plays every other strategy and a
// copy of itself; the table shows the average points per round the row
// strategy scored against the column strategy.

const heat = (v) => {
  // 0 points: red, 3: green, 5: bright yellow
  const t = Math.max(0, Math.min(1, v / 5))
  const hue = 5 + 115 * Math.min(1, t / 0.6) - (t > 0.6 ? 70 * ((t - 0.6) / 0.4) : 0)
  return `hsl(${hue}, 70%, ${38 + 20 * t}%)`
}

export default function TournamentSim({ noise: n0 = 0, title = 'The tournament', caption, entrants }) {
  const [on, setOn] = useState(entrants ?? STRATEGIES.map((s) => s.id))
  const [noise, setNoise] = useState(n0)
  const [rounds, setRounds] = useState(200)
  const [seed, setSeed] = useState(1)
  const list = STRATEGIES.filter((s) => on.includes(s.id))
  const res = useMemo(() => tournament(list, { rounds, noise, repeats: 10, seed }), [on.join(), noise, rounds, seed])
  const max = Math.max(...res.totals)

  return (
    <SimFrame
      title={title}
      controls={
        <>
          <Chips strategies={STRATEGIES} on={on} onToggle={setOn} />
          <Slider label="Mistakes" value={noise} min={0} max={0.2} step={0.01} format={(v) => `${Math.round(v * 100)}% of moves`} onChange={setNoise} />
          <Slider label="Rounds per match" value={rounds} min={5} max={400} step={5} onChange={setRounds} />
          <Button onClick={() => setSeed(seed + 1)} title="Run the whole tournament again with fresh luck">Rerun</Button>
        </>
      }
      caption={caption ?? 'Each pair plays ten matches and the scores are averaged. Tap a strategy above to enter or withdraw it; hover it for how it plays. Scores are points per round: 3 means steady cooperation, 1 means steady defection.'}
    >
      <div className="pd-tourney">
        <div className="pd-rank">
          {res.ranking.map((r, i) => (
            <div className="pd-rank-row" key={r.strategy.id} title={r.strategy.blurb}>
              <span>{i + 1}</span>
              <span style={{ color: r.strategy.color }}>{r.strategy.name}</span>
              <span className="bar" style={{ width: `${(100 * r.score) / max}%`, background: r.strategy.color }} />
              <b>{fmt(r.score, 2)}</b>
            </div>
          ))}
        </div>
        <div className="pd-heat">
          <table>
            <thead>
              <tr>
                <th />
                {res.ranking.map((c) => (
                  <th className="col" key={c.strategy.id}>vs {c.strategy.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {res.ranking.map((r) => (
                <tr key={r.strategy.id}>
                  <th className="row">{r.strategy.name}</th>
                  {res.ranking.map((c) => {
                    const v = res.table[r.index][c.index]
                    return (
                      <td key={c.strategy.id} style={{ background: heat(v) }} title={`${r.strategy.name} scored ${fmt(v, 2)} a round against ${c.strategy.name}`}>
                        {fmt(v, 1)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SimFrame>
  )
}
