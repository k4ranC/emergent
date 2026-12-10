import test from 'node:test'
import assert from 'node:assert/strict'
import { createGrid, step, place, parseRule, population, bounds, transform, parseRLE } from '../src/sims/life/life.js'
import { PATTERNS, NOT_GATE } from '../src/sims/life/patterns.js'
import { createFlock, stepFlock, polarisation, DEFAULTS } from '../src/sims/life/boids.js'
import { createMould, stepMould, totalTrail, PRESETS, rng } from '../src/sims/life/physarum.js'

const CONWAY = parseRule('B3/S23')

function board(p, w = 60, h = 60, x = 20, y = 20) {
  const g = createGrid(w, h)
  place(g, p, x, y)
  return g
}
const same = (a, b) => a.every((v, i) => v === b[i])

// --- Life -----------------------------------------------------------------

test('rule strings parse both ways round', () => {
  assert.equal(parseRule('B3/S23').name, 'B3/S23')
  assert.equal(parseRule('23/3').name, 'B3/S23')
  assert.equal(parseRule('s23b36').name, 'B36/S23')
  assert.equal(parseRule('B2/S').name, 'B2/S')
  assert.equal(parseRule('nonsense'), null)
  assert.equal(parseRule('B0/S8'), null) // B0 not supported
})

test('RLE parser reads the Gosper gun', () => {
  const p = parseRLE(`x = 36, y = 9, rule = B3/S23\n${'24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!'}`)
  assert.equal(p.w, 36)
  assert.equal(p.h, 9)
  assert.equal(p.cells.length, 36)
})

test('oscillators repeat with their known periods', () => {
  for (const [name, period] of [['blinker', 2], ['toad', 2], ['pulsar', 3], ['pentadecathlon', 15], ['block', 1], ['beehive', 1], ['eater', 1]]) {
    const g = board(PATTERNS[name])
    const s0 = g.cells.slice()
    let found = 0
    for (let t = 1; t <= 30 && !found; t++) {
      step(g, CONWAY)
      if (same(g.cells, s0)) found = t
    }
    assert.equal(found, period, name)
  }
})

test('a glider moves one cell diagonally every 4 generations', () => {
  const g = board(PATTERNS.glider)
  const b0 = bounds(g)
  for (let t = 0; t < 40; t++) step(g, CONWAY)
  const b1 = bounds(g)
  assert.deepEqual([b1.x0 - b0.x0, b1.y0 - b0.y0, b1.n], [10, 10, 5])
})

test('a lightweight spaceship moves at c/2', () => {
  const g = board(PATTERNS.lwss, 80, 30, 60, 10)
  const b0 = bounds(g)
  for (let t = 0; t < 40; t++) step(g, CONWAY)
  assert.equal(bounds(g).x0 - b0.x0, -20)
})

test('methuselahs: diehard vanishes at 130, R-pentomino settles at 116 cells', () => {
  const d = board(PATTERNS.diehard, 200, 200, 100, 100)
  let t = 0
  while (population(d) > 0 && t < 200) {
    step(d, CONWAY)
    t++
  }
  assert.equal(t, 130)
  // big enough that the six escaping gliders don't wrap round by gen 1103
  const r = board(PATTERNS.rpentomino, 640, 640, 320, 320)
  for (let i = 0; i < 1103; i++) step(r, CONWAY)
  assert.equal(population(r), 116)
})

test('the Gosper gun fires a glider every 30 generations', () => {
  const g = board(PATTERNS.gosper, 120, 120, 2, 2)
  for (let t = 0; t < 120; t++) step(g, CONWAY)
  const p120 = population(g)
  for (let t = 0; t < 30; t++) step(g, CONWAY)
  assert.equal(population(g) - p120, 5) // one more glider, same gun phase
})

test('updating in place (the bug) breaks a glider and a blinker', () => {
  for (const name of ['glider', 'blinker']) {
    const good = board(PATTERNS[name])
    const bad = board(PATTERNS[name])
    for (let t = 0; t < 8; t++) {
      step(good, CONWAY)
      step(bad, CONWAY, true)
    }
    assert.notDeepEqual(Array.from(bad.cells), Array.from(good.cells), name)
  }
})

test('glider NOT gate: output is the opposite of the input', () => {
  for (const input of [true, false]) {
    const g = createGrid(NOT_GATE.w, NOT_GATE.h)
    for (const p of NOT_GATE.parts) place(g, transform(PATTERNS[p.pattern], p), p.x, p.y)
    if (!input) {
      const e = NOT_GATE.inputEater
      place(g, transform(PATTERNS[e.pattern], e), e.x, e.y)
    }
    for (let t = 0; t < 400; t++) step(g, CONWAY)
    const k = g.cells.slice()
    let out = 0
    const o = NOT_GATE.output
    for (let t = 0; t < 30; t++) {
      step(g, CONWAY)
      for (let y = o.y0; y <= o.y1; y++) for (let x = o.x0; x <= o.x1; x++) out += g.cells[y * g.w + x]
    }
    assert.ok(same(g.cells, k), `period 30, no debris (input ${input})`)
    assert.equal(out > 0, !input, `output for input ${input}`)
  }
})

// --- Boids ----------------------------------------------------------------

test('boids: the spatial grid gives exactly the same flock as checking every pair', () => {
  const a = createFlock(600, 900, 500, rng(7))
  const b = createFlock(600, 900, 500, rng(7))
  for (let t = 0; t < 30; t++) {
    stepFlock(a, DEFAULTS, 1 / 60, { useGrid: false })
    stepFlock(b, DEFAULTS, 1 / 60, { useGrid: true })
  }
  let d = 0
  for (let i = 0; i < a.n; i++) d = Math.max(d, Math.abs(a.x[i] - b.x[i]), Math.abs(a.y[i] - b.y[i]))
  assert.ok(d < 1e-3, `max difference ${d}`)
  assert.ok(b.checks < a.checks / 10, `grid ${b.checks} vs all pairs ${a.checks}`)
})

test('boids: alignment is what lines the flock up', () => {
  const run = (p) => {
    const f = createFlock(400, 800, 450, rng(3))
    for (let t = 0; t < 600; t++) stepFlock(f, p, 1 / 60)
    return polarisation(f)
  }
  assert.ok(run(DEFAULTS) > 0.6)
  assert.ok(run({ ...DEFAULTS, alignment: 0 }) < 0.3)
})

// --- Slime mould ----------------------------------------------------------

test('slime mould: trail follows the mass balance exactly', () => {
  const p = PRESETS.network
  const m = createMould({ w: 128, h: 72, n: 3000, seed: 1 })
  const keep = 1 - p.decay
  for (let k = 1; k <= 40; k++) {
    stepMould(m, p)
    const expected = (3000 * p.deposit * keep * (1 - keep ** k)) / (1 - keep)
    assert.ok(Math.abs(totalTrail(m) - expected) / expected < 1e-4, `step ${k}`)
  }
})

test('slime mould: agents gather onto trails (the map gets patchier)', () => {
  const m = createMould({ w: 160, h: 90, n: 6000, seed: 2 })
  const cv = () => {
    const t = m.trail
    let s = 0, s2 = 0
    for (const v of t) { s += v; s2 += v * v }
    const mean = s / t.length
    return Math.sqrt(s2 / t.length - mean * mean) / mean
  }
  stepMould(m, PRESETS.network)
  const early = cv()
  for (let i = 0; i < 300; i++) stepMould(m, PRESETS.network)
  assert.ok(cv() > 2 * early, `${early} -> ${cv()}`)
})
