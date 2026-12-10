import test from 'node:test'
import assert from 'node:assert/strict'
import { makeGalaxy, eilersCurve } from '../src/sims/milky-way/galaxy/model.js'
import { buildScene, measureCurve } from '../src/sims/milky-way/galaxy/scene.js'
import { createCpuSolver, cpuStep } from '../src/sims/milky-way/galaxy/pmCpu.js'

test('model rotation curve matches Eilers et al. 2019: rms under 6 km/s, worst point under 20, from 5 to 22 kpc', () => {
  const g = makeGalaxy({ n: 30000, cellSize: 70 / 96 })
  let sq = 0, k = 0
  for (const c of g.curve) if (c.r >= 5 && c.r <= 22) {
    assert.ok(Math.abs(c.total - eilersCurve(c.r)) < 20, `${c.r} kpc: ${c.total} vs ${eilersCurve(c.r)}`)
    sq += (c.total - eilersCurve(c.r)) ** 2; k++
  }
  assert.ok(Math.sqrt(sq / k) < 6)
})

function outerRadius(scene) {
  const r = []
  for (let i = 0; i < scene.n; i++) r.push(Math.hypot(scene.pos[2 * i], scene.pos[2 * i + 1]))
  r.sort((a, b) => a - b)
  return r[Math.floor(0.9 * r.length)]
}

test('with measured speeds, the disk flies apart without a halo and holds with one', () => {
  const results = {}
  for (const halo of [0, 1]) {
    const sc = buildScene('hook', { n: 4000, cpu: true, haloFraction: halo })
    const r0 = outerRadius(sc)
    cpuStep(createCpuSolver(sc), 200) // 200 Myr
    results[halo] = outerRadius(sc) / r0
  }
  assert.ok(results[0] > 1.5, `no halo: grew x${results[0]}`)
  assert.ok(results[1] < 1.15, `halo: grew x${results[1]}`)
})

test('the stars in a halo galaxy keep the measured rotation speed', () => {
  const sc = buildScene('darkmatter', { n: 6000, cpu: true, haloFraction: 1 })
  cpuStep(createCpuSolver(sc), 100)
  const curve = measureCurve(sc.pos, sc.vel, sc.n).filter((p) => p.r > 7 && p.r < 15)
  for (const p of curve) assert.ok(Math.abs(p.v - eilersCurve(p.r)) < 30, `${p.r}: ${p.v}`)
})
