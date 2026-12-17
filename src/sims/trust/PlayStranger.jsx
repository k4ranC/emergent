import { useEffect, useState } from 'react'
import { payoff, playMatch, rng } from './game.js'
import { pick } from './strategies.js'
import { SimFrame, Button } from '../../components/ui.jsx'
import './trust.css'

// The opening hook: ten rounds against a stranger whose strategy is hidden
// until the end.

const ROUNDS = 10
const POOL = pick('tft', 'alld', 'allc', 'grim', 'pavlov', 'prober', 'random', 'tf2t')
const [ALLC, ALLD] = pick('allc', 'alld')

// what you would have scored against this stranger with a fixed plan
function baseline(you, opp) {
  return playMatch(you, opp, { rounds: ROUNDS, random: rng(7) }).scoreA
}

function Tape({ moves, length }) {
  return (
    <div className="pd-tape-row">
      {Array.from({ length }, (_, i) => (
        <i key={i} className={moves[i] ?? ''} />
      ))}
    </div>
  )
}

export default function PlayStranger() {
  const [opp, setOpp] = useState(() => POOL[0])
  const [mine, setMine] = useState([])
  const [theirs, setTheirs] = useState([])
  const [state, setState] = useState({})
  const done = mine.length >= ROUNDS
  // pick the first stranger after hydration so the server-rendered page and the browser agree
  useEffect(() => setOpp(POOL[Math.floor(Math.random() * POOL.length)]), [])

  const play = (m) => {
    if (done) return
    // the stranger decides from the history before this round, like you
    const t = opp.move(theirs, mine, Math.random, state)
    setMine([...mine, m])
    setTheirs([...theirs, t])
    setState({ ...state })
  }
  const restart = () => {
    setOpp(POOL[Math.floor(Math.random() * POOL.length)])
    setMine([])
    setTheirs([])
    setState({})
  }
  const you = mine.reduce((s, m, i) => s + payoff(m, theirs[i]), 0)
  const them = theirs.reduce((s, m, i) => s + payoff(m, mine[i]), 0)
  const last = mine.length ? `Last round: you ${mine.at(-1) === 'C' ? 'cooperated' : 'defected'}, they ${theirs.at(-1) === 'C' ? 'cooperated' : 'defected'}.` : 'Nobody has moved yet.'

  return (
    <SimFrame
      title="Ten rounds with a stranger"
      caption="Each round you both choose at the same time. Both cooperate: 3 points each. Both defect: 1 each. One defects while the other cooperates: 5 to the defector, 0 to the other. Play again and you'll meet a different stranger."
    >
      <div className="pd-pad pd-play">
        <div className="pd-tape">
          <span className="who">You <b>{you}</b></span>
          <Tape moves={mine} length={ROUNDS} />
          <span className="who">Stranger <b>{them}</b></span>
          <Tape moves={theirs} length={ROUNDS} />
        </div>
        <p className="pd-big">
          Round <b>{Math.min(mine.length + 1, ROUNDS)}</b> of {ROUNDS} · {last}
        </p>
        {!done ? (
          <div className="pd-choice">
            <button type="button" className="btn coop" onClick={() => play('C')}>Cooperate</button>
            <button type="button" className="btn defect" onClick={() => play('D')}>Defect</button>
          </div>
        ) : (
          <>
            <p className="pd-reveal">
              The stranger was <strong>{opp.name}</strong>. {opp.blurb} You scored {you}, it scored {them}.
              {' '}Against it, always cooperating would have scored {baseline(ALLC, opp)} and always defecting {baseline(ALLD, opp)}.
            </p>
            <div className="pd-choice">
              <Button onClick={restart}>Play a new stranger</Button>
            </div>
          </>
        )}
      </div>
    </SimFrame>
  )
}
