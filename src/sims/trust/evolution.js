import { tournament } from './tournament.js'

// Evolution by imitation of success: a large population where each
// strategy's share grows in proportion to how well it scores against the
// current mix. This is the discrete replicator equation:
//
//   f_i = sum_j x_j A_ij          (fitness: expected score per round)
//   x_i' = x_i f_i / sum_k x_k f_k
//
// A is the payoff table from a tournament, so it already includes noise.
// `mutation` keeps every strategy alive at a tiny share, so a strategy that
// died out can come back if the world changes in its favour.

export function payoffMatrix(strategies, opts) {
  return tournament(strategies, opts).table
}

export function step(shares, A, mutation = 0) {
  const n = shares.length
  const f = new Float64Array(n)
  let mean = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) f[i] += shares[j] * A[i][j]
    mean += shares[i] * f[i]
  }
  const next = new Float64Array(n)
  for (let i = 0; i < n; i++) next[i] = (1 - mutation) * ((shares[i] * f[i]) / mean) + mutation / n
  return { shares: next, fitness: f, mean }
}

export function evolve(shares, A, { generations = 200, mutation = 0 } = {}) {
  const history = [Float64Array.from(shares)]
  const meanScore = []
  let x = Float64Array.from(shares)
  for (let g = 0; g < generations; g++) {
    const s = step(x, A, mutation)
    meanScore.push(s.mean)
    x = s.shares
    history.push(x)
  }
  return { history, meanScore }
}
