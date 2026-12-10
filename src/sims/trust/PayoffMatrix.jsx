import { useState } from 'react'
import { payoff } from './game.js'
import { SimFrame, Slider, Button } from '../../components/ui.jsx'
import './trust.css'

// One round, as a table. Sliders change the four payoffs; the table marks
// your best reply to each of their moves and the Nash equilibrium (the cell
// where neither player gains by changing only their own move).

const MOVES = ['C', 'D']
const NAMES = { C: 'Cooperate', D: 'Defect' }
const LABEL = { CC: 'R · reward', CD: 'S · sucker', DC: 'T · temptation', DD: 'P · punishment' }

export default function PayoffMatrix() {
  const [p, setP] = useState({ T: 5, R: 3, P: 1, S: 0 })
  const set = (k) => (v) => setP({ ...p, [k]: v })
  // your best reply to each of their moves (ties count for both)
  const best = (them) => {
    const c = payoff('C', them, p)
    const d = payoff('D', them, p)
    return MOVES.filter((m) => payoff(m, them, p) === Math.max(c, d))
  }
  const isBest = (me, them) => best(them).includes(me)
  // symmetric game: a cell is an equilibrium if each move is a best reply to the other
  const nash = (a, b) => isBest(a, b) && isBest(b, a)
  const total = (a, b) => payoff(a, b, p) + payoff(b, a, p)
  const bestTotal = Math.max(...MOVES.flatMap((a) => MOVES.map((b) => total(a, b))))

  const dominant = p.T > p.R && p.P > p.S
  const ordered = p.T > p.R && p.R > p.P && p.P > p.S
  const noTakingTurns = 2 * p.R > p.T + p.S
  const nashCells = MOVES.flatMap((a) => MOVES.filter((b) => nash(a, b)).map((b) => a + b))
  const nashText = nashCells.map((c) => `${NAMES[c[0]].toLowerCase()} / ${NAMES[c[1]].toLowerCase()}`).join(' and ')

  return (
    <SimFrame
      title="One round, as a table"
      controls={
        <>
          <Slider label="T, temptation" value={p.T} min={0} max={8} step={0.5} onChange={set('T')} />
          <Slider label="R, reward" value={p.R} min={0} max={8} step={0.5} onChange={set('R')} />
          <Slider label="P, punishment" value={p.P} min={0} max={8} step={0.5} onChange={set('P')} />
          <Slider label="S, sucker's payoff" value={p.S} min={0} max={8} step={0.5} onChange={set('S')} />
          <Button onClick={() => setP({ T: 5, R: 3, P: 1, S: 0 })}>Axelrod's numbers</Button>
        </>
      }
      caption="Big number: your points. Small number: theirs. A yellow number is your best reply to the column you're in. The outlined cell is the Nash equilibrium, where neither of you can do better by changing only your own move. The green edge marks the cell with the most points in total. Push T below R and the dilemma disappears."
    >
      <div className="pd-pad">
        <div className="pd-matrix">
          <span />
          <span className="hd">They cooperate</span>
          <span className="hd">They defect</span>
          {MOVES.map((a) => (
            <Row key={a} a={a} p={p} isBest={isBest} nash={nash} optimum={(a, b) => total(a, b) === bestTotal} />
          ))}
        </div>
        <ul className="pd-checks">
          <li className={dominant ? 'ok' : 'no'}>Defecting pays more whatever they do (T &gt; R and P &gt; S)</li>
          <li className={ordered ? 'ok' : 'no'}>T &gt; R &gt; P &gt; S</li>
          <li className={noTakingTurns ? 'ok' : 'no'}>Both cooperating beats taking turns exploiting each other (2R &gt; T + S)</li>
          <li className={ordered && noTakingTurns ? 'ok' : 'no'}>{ordered && noTakingTurns ? 'This is a Prisoner’s Dilemma' : 'This is not a Prisoner’s Dilemma'}</li>
          <li className="ok">Equilibrium: {nashText || 'none in pure moves'}</li>
        </ul>
      </div>
    </SimFrame>
  )
}

function Row({ a, p, isBest, nash, optimum }) {
  return (
    <>
      <span className="rh">You {NAMES[a].toLowerCase()}</span>
      {MOVES.map((b) => (
        <div key={b} className={`pd-cell${isBest(a, b) ? ' best-you' : ''}${nash(a, b) ? ' nash' : ''}${optimum(a, b) ? ' optimum' : ''}`}>
          <span className="you">{payoff(a, b, p)}</span> <span className="them">/ {payoff(b, a, p)}</span>
          <span className="lbl">{LABEL[a + b]}</span>
        </div>
      ))}
    </>
  )
}
