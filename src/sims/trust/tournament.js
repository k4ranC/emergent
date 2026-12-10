import { playMatch, rng } from './game.js'

// Round robin in the style of Axelrod (1980): every strategy plays every
// other strategy and a copy of itself. Scores are average points per round,
// so they read on the payoff scale (0 to 5).
export function tournament(strategies, { rounds = 200, noise = 0, repeats = 5, seed = 1 } = {}) {
  const n = strategies.length
  const random = rng(seed)
  const table = Array.from({ length: n }, () => new Float64Array(n))
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let si = 0
      let sj = 0
      for (let k = 0; k < repeats; k++) {
        const m = playMatch(strategies[i], strategies[j], { rounds, noise, random })
        si += m.scoreA
        sj += m.scoreB
      }
      // self-play: a strategy's score against its own copy is the mean of both sides
      if (i === j) table[i][i] = (si + sj) / (2 * repeats * rounds)
      else {
        table[i][j] = si / (repeats * rounds)
        table[j][i] = sj / (repeats * rounds)
      }
    }
  }
  const totals = table.map((row) => row.reduce((a, b) => a + b, 0) / n)
  const ranking = totals.map((score, i) => ({ strategy: strategies[i], score, index: i })).sort((a, b) => b.score - a.score)
  return { table, totals, ranking }
}
