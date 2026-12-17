// The Prisoner's Dilemma, repeated.
//
// Two players each choose C (cooperate) or D (defect) at the same time.
// Payoffs follow Axelrod's tournaments:
//
//               they C    they D
//     me C      R = 3     S = 0
//     me D      T = 5     P = 1
//
// It is a dilemma because T > R > P > S (defecting is better whatever the
// other player does) and 2R > T + S (yet both cooperating beats taking turns
// exploiting each other).

export const AXELROD = { T: 5, R: 3, P: 1, S: 0 }

export function payoff(a, b, p = AXELROD) {
  if (a === 'C') return b === 'C' ? p.R : p.S
  return b === 'C' ? p.T : p.P
}

// Small seeded random number generator (mulberry32), so every run of a
// tournament on the page and in the tests gives the same numbers.
export function rng(seed = 1) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const flip = (m) => (m === 'C' ? 'D' : 'C')

// Plays one match. Each strategy sees the moves that were actually made,
// so with noise > 0 a player can be punished for a move it never meant.
export function playMatch(sa, sb, { rounds = 200, noise = 0, random = rng(1), payoffs = AXELROD } = {}) {
  const a = { mine: [], theirs: [], state: {} }
  const b = { mine: [], theirs: [], state: {} }
  let scoreA = 0
  let scoreB = 0
  const slipsA = []
  const slipsB = []
  for (let t = 0; t < rounds; t++) {
    let ma = sa.move(a.mine, a.theirs, random, a.state)
    let mb = sb.move(b.mine, b.theirs, random, b.state)
    const sla = noise > 0 && random() < noise
    const slb = noise > 0 && random() < noise
    if (sla) ma = flip(ma)
    if (slb) mb = flip(mb)
    slipsA.push(sla)
    slipsB.push(slb)
    a.mine.push(ma)
    a.theirs.push(mb)
    b.mine.push(mb)
    b.theirs.push(ma)
    scoreA += payoff(ma, mb, payoffs)
    scoreB += payoff(mb, ma, payoffs)
  }
  return { movesA: a.mine, movesB: b.mine, slipsA, slipsB, scoreA, scoreB, rounds }
}
