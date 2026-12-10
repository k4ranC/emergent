import test from 'node:test'
import assert from 'node:assert/strict'
import { createBodies, rng } from '../src/sims/milky-way/engine/bodies.js'
import { directAccel, totalEnergy, momentum } from '../src/sims/milky-way/engine/forces.js'
import { eulerStep, leapfrogStep, symplecticEulerStep } from '../src/sims/milky-way/engine/integrators.js'
import { createTree, treeAccel } from '../src/sims/milky-way/engine/barnesHut.js'

function circularPair() {
  // star of mass 1 at origin, planet of mass 1e-6 on a circular orbit at r=1, G=1
  const b = createBodies(2)
  b.m[0] = 1; b.m[1] = 1e-6
  b.x[1] = 1; b.vy[1] = 1
  return b
}
const acc = (b) => directAccel(b, 1, 0)

function drift(stepper, dt, steps) {
  const b = circularPair()
  const e0 = totalEnergy(b, 1)
  for (let i = 0; i < steps; i++) stepper(b, dt, acc)
  return { dE: (totalEnergy(b, 1) - e0) / Math.abs(e0), r: Math.hypot(b.x[1] - b.x[0], b.y[1] - b.y[0]) }
}

test('Euler gains energy and spirals out; leapfrog does not', () => {
  const steps = Math.round((10 * 2 * Math.PI) / 0.05) // ten orbits
  const eu = drift(eulerStep, 0.05, steps)
  const lf = drift(leapfrogStep, 0.05, steps)
  const se = drift(symplecticEulerStep, 0.05, steps)
  assert.ok(eu.dE > 0.1, `euler drift ${eu.dE}`)
  assert.ok(eu.r > 1.2, `euler radius ${eu.r}`)
  assert.ok(Math.abs(lf.dE) < 1e-4, `leapfrog drift ${lf.dE}`)
  assert.ok(Math.abs(se.dE) < 0.01, `symplectic drift ${se.dE}`)
})

test('Kepler third law: period of circular orbit is 2*pi*sqrt(r^3/GM)', () => {
  const b = circularPair()
  b.x[1] = 2; b.vy[1] = Math.sqrt(1 / 2)
  const dt = 0.001
  let t = 0, prevY = 0, crossings = 0, tCross = 0
  while (crossings < 1) {
    leapfrogStep(b, dt, acc); t += dt
    if (prevY < 0 && b.y[1] >= 0) { crossings++; tCross = t }
    prevY = b.y[1]
  }
  const expected = 2 * Math.PI * Math.sqrt(8)
  assert.ok(Math.abs(tCross - expected) / expected < 1e-3, `${tCross} vs ${expected}`)
})

test('direct summation conserves momentum', () => {
  const r = rng(3), b = createBodies(50)
  for (let i = 0; i < 50; i++) { b.x[i] = r(); b.y[i] = r(); b.m[i] = r() + 0.1 }
  for (let i = 0; i < 100; i++) leapfrogStep(b, 1e-3, (s) => directAccel(s, 1, 0.01))
  const [px, py] = momentum(b)
  assert.ok(Math.abs(px) < 1e-10 && Math.abs(py) < 1e-10)
})

test('Barnes-Hut matches direct summation within 1% at theta=0.5', () => {
  const r = rng(7), n = 3000, b = createBodies(n)
  for (let i = 0; i < n; i++) { const R = 10 * Math.sqrt(r()), a = 2 * Math.PI * r(); b.x[i] = R * Math.cos(a); b.y[i] = R * Math.sin(a); b.m[i] = 1 / n }
  directAccel(b, 1, 0.05)
  const ax = b.ax.slice(), ay = b.ay.slice()
  const t = createTree()
  const inter = treeAccel(t, b, 1, 0.05, 0.5)
  // error relative to the typical force size (relative error per star is
  // meaningless near the centre, where the net pull is close to zero)
  let errSum = 0, magSum = 0
  for (let i = 0; i < n; i++) { errSum += Math.hypot(b.ax[i] - ax[i], b.ay[i] - ay[i]); magSum += Math.hypot(ax[i], ay[i]) }
  const mean = errSum / magSum
  assert.ok(mean < 0.01, `mean rel error ${mean}`)
  assert.ok(inter < (n * (n - 1)) / 2 / 3, `interactions ${inter}`)
})

test('Barnes-Hut survives two bodies on the same spot', () => {
  const b = createBodies(3)
  b.m.fill(1); b.x[2] = 1
  const t = createTree()
  treeAccel(t, b, 1, 0.1, 0.5)
  assert.ok(Number.isFinite(b.ax[2]))
})
