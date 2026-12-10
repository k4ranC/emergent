import test from 'node:test'
import assert from 'node:assert/strict'
import { AXELROD, payoff, playMatch, rng } from '../src/sims/trust/game.js'
import { STRATEGIES, BY_ID, pick } from '../src/sims/trust/strategies.js'
import { tournament } from '../src/sims/trust/tournament.js'
import { payoffMatrix, evolve } from '../src/sims/trust/evolution.js'
import { createGrid, stepGrid, cooperatorShare } from '../src/sims/trust/spatial.js'

const selfScore = (id, noise, matches = 50) => {
  const random = rng(3)
  let s = 0
  for (let k = 0; k < matches; k++) s += playMatch(BY_ID[id], BY_ID[id], { noise, random }).scoreA
  return s / (matches * 200)
}

test("Axelrod's payoffs make a Prisoner's Dilemma", () => {
  const { T, R, P, S } = AXELROD
  assert.ok(T > R && R > P && P > S)
  assert.ok(2 * R > T + S)
  assert.equal(payoff('D', 'C'), 5)
  assert.equal(payoff('C', 'D'), 0)
})

test('Tit for Tat loses only the first round to Always Defect', () => {
  const m = playMatch(BY_ID.tft, BY_ID.alld, { rounds: 200 })
  assert.equal(m.scoreA, 199) // 0 + 199 x 1
  assert.equal(m.scoreB, 204) // 5 + 199 x 1
  assert.deepEqual(m.movesA.slice(0, 3), ['C', 'D', 'D'])
})

test('Pavlov alternates against Always Defect and exploits Always Cooperate only after a slip', () => {
  const m = playMatch(BY_ID.pavlov, BY_ID.alld, { rounds: 6 })
  assert.deepEqual(m.movesA, ['C', 'D', 'C', 'D', 'C', 'D'])
  const n = playMatch(BY_ID.pavlov, BY_ID.allc, { rounds: 6 })
  assert.deepEqual(n.movesA, ['C', 'C', 'C', 'C', 'C', 'C'])
})

test('Prober exploits a player that never retaliates', () => {
  const m = playMatch(BY_ID.prober, BY_ID.allc, { rounds: 200 })
  assert.ok(m.scoreA / 200 > 4.9)
  const t = playMatch(BY_ID.prober, BY_ID.tft, { rounds: 200 })
  assert.ok(t.scoreA / 200 < 3)
})

test('mistakes break Tit for Tat against itself, but not the forgiving strategies', () => {
  assert.equal(selfScore('tft', 0), 3)
  assert.ok(selfScore('tft', 0.01) < 2.6)
  assert.ok(selfScore('tft', 0.05) < 2.35)
  assert.ok(selfScore('gtft', 0.05) > 2.8)
  assert.ok(selfScore('pavlov', 0.05) > 2.7)
  assert.ok(selfScore('grim', 0.05) < 1.5)
})

test('without mistakes the top of the tournament is all nice strategies, and Always Defect comes last', () => {
  const r = tournament(STRATEGIES, { noise: 0, repeats: 10 })
  const nice = ['tft', 'gtft', 'tf2t', 'pavlov', 'allc', 'grim']
  for (const x of r.ranking.slice(0, 4)) assert.ok(nice.includes(x.strategy.id), x.strategy.id)
  assert.equal(r.ranking.at(-1).strategy.id, 'alld')
})

test('with 5% mistakes a forgiving strategy wins and Tit for Tat drops', () => {
  const r = tournament(STRATEGIES, { noise: 0.05, repeats: 10 })
  assert.ok(['gtft', 'pavlov'].includes(r.ranking[0].strategy.id))
  const rank = r.ranking.findIndex((x) => x.strategy.id === 'tft')
  assert.ok(rank >= 3)
})

test('evolution: a few Tit for Tats take over without mistakes, and lose with them', () => {
  const strat = pick('tft', 'alld', 'allc')
  const x0 = [0.05, 0.45, 0.5]
  const clean = evolve(x0, payoffMatrix(strat, { noise: 0, repeats: 10 }), { generations: 300 })
  assert.ok(clean.history.at(-1)[0] > 0.99)
  const noisy = evolve(x0, payoffMatrix(strat, { noise: 0.05, repeats: 10 }), { generations: 300 })
  assert.ok(noisy.history.at(-1)[1] > 0.99)
  for (const x of noisy.history) assert.ok(Math.abs(x.reduce((a, b) => a + b, 0) - 1) < 1e-9)
})

test("spatial game: one defector among cooperators settles near Nowak and May's 31.8% cooperators", () => {
  const g = createGrid(99, 99)
  g.cells.fill(1)
  g.cells[49 * 99 + 49] = 0
  for (let t = 0; t < 200; t++) stepGrid(g, 1.85)
  const c = cooperatorShare(g)
  assert.ok(c > 0.29 && c < 0.34, String(c))
  // and with a small temptation, it never spreads
  const h = createGrid(99, 99)
  h.cells.fill(1)
  h.cells[49 * 99 + 49] = 0
  for (let t = 0; t < 50; t++) stepGrid(h, 1.5)
  assert.ok(cooperatorShare(h) > 0.998)
})
