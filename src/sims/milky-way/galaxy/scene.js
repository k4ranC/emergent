// A "scene" is everything a galaxy simulation needs: the stars, the grid
// used for their self-gravity, and the fixed parts of each galaxy (bulge and
// dark-matter halo) as smooth potentials. The CPU and GPU back ends both run
// a scene with exactly the same algorithm.

import { G, MYR, MILKY_WAY, makeGalaxy, galaxyState, bulgeAccel, haloAccel } from './model.js'

export const ANDROMEDA = {
  ...MILKY_WAY,
  diskMass: 7,
  diskScale: 4.5,
  diskMax: 30,
  bulgeMass: 2,
  bulgeScale: 1,
  haloScale: 20,
}

// Colour ("paint"): warm yellow in the old crowded centre, blue-white outside.
// Purely cosmetic; see the last section of the article.
function starColor(r, scale, tint = 0) {
  const t = Math.min(1, r / (3.2 * scale))
  let R = 1.0 - 0.35 * t
  let Gc = 0.82 - 0.05 * t
  let B = 0.55 + 0.45 * t
  if (tint === 1) { R *= 1.05; Gc *= 0.85; B *= 0.8 }
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255)))
  return (c(R)) | (c(Gc) << 8) | (c(B) << 16) | (255 << 24)
}

export const TAG_COLOR = (255) | (70 << 8) | (60 << 16) | (255 << 24)

export function buildScene(preset, opts = {}) {
  const n = opts.n
  const cpu = !!opts.cpu
  if (preset === 'andromeda') return buildAndromeda(n, opts)

  const grid = opts.grid ?? (cpu ? 48 : 96)
  const boxL = 70
  const h = boxL / grid
  const gal = makeGalaxy({ n, seed: opts.seed ?? 7, cellSize: h, diskFraction: opts.diskFraction ?? 1 })
  const speeds = preset === 'hook' || preset === 'darkmatter' ? 'observed' : 'equilibrium'
  const { pos, vel } = galaxyState(gal, { speeds, haloFraction: 1, Q: opts.Q })
  const color = new Uint32Array(n)
  for (let i = 0; i < n; i++) color[i] = starColor(gal.R[i], gal.model.diskScale)
  const m = gal.model
  return {
    preset,
    n,
    pos,
    vel,
    color,
    mStar: gal.mStar,
    grid,
    boxL,
    center: [0, 0],
    eps: h,
    dt: (opts.dtMyr ?? 1) * MYR,
    time: 0,
    curve: gal.curve,
    potentials: [
      { x: 0, y: 0, vx: 0, vy: 0, bulgeM: m.bulgeMass, bulgeA: m.bulgeScale, haloM: m.haloMass, haloA: m.haloScale, haloFrac: opts.haloFraction ?? 1, diskM: m.diskMass },
    ],
    moving: false,
  }
}

function buildAndromeda(n, opts) {
  const grid = opts.grid ?? (opts.cpu ? 48 : 96)
  const boxL = 360
  const nMW = Math.round(n * 0.42)
  const nM31 = n - nMW
  // starting speeds use the same (coarse) grid the simulation will use
  const mw = makeGalaxy({ n: nMW, seed: 11, cellSize: boxL / grid })
  const m31 = makeGalaxy({ n: nM31, model: ANDROMEDA, seed: 12, cellSize: boxL / grid })
  const Mmw = mw.model.diskMass + mw.model.bulgeMass + mw.model.haloMass
  const Mm31 = m31.model.diskMass + m31.model.bulgeMass + m31.model.haloMass
  const Mt = Mmw + Mm31
  // Start 260 kpc apart, closing at 110 km/s (the measured approach speed),
  // with a sideways speed the reader controls.
  const sep = 260
  const vRad = -110
  const vTan = opts.vTan ?? 30
  const rel = { x: sep, y: 0, vx: vRad, vy: vTan } // M31 relative to the Milky Way
  const fMW = Mm31 / Mt
  const fM31 = Mmw / Mt
  const pMW = { x: -rel.x * fMW, y: -rel.y * fMW, vx: -rel.vx * fMW, vy: -rel.vy * fMW }
  const pM31 = { x: rel.x * fM31, y: rel.y * fM31, vx: rel.vx * fM31, vy: rel.vy * fM31 }
  const spin31 = opts.spin === 'retrograde' ? -1 : 1
  const a = galaxyState(mw, { cx: pMW.x, cy: pMW.y, vx0: pMW.vx, vy0: pMW.vy, spin: 1 })
  const b = galaxyState(m31, { cx: pM31.x, cy: pM31.y, vx0: pM31.vx, vy0: pM31.vy, spin: spin31 })
  const pos = new Float32Array(2 * n)
  const vel = new Float32Array(2 * n)
  pos.set(a.pos, 0)
  pos.set(b.pos, 2 * nMW)
  vel.set(a.vel, 0)
  vel.set(b.vel, 2 * nMW)
  const color = new Uint32Array(n)
  for (let i = 0; i < nMW; i++) color[i] = starColor(mw.R[i], mw.model.diskScale)
  for (let i = 0; i < nM31; i++) color[nMW + i] = starColor(m31.R[i], m31.model.diskScale, 1)
  // Disk stars have different masses in the two galaxies; the grid stores
  // mass per star, so give each galaxy its own mass by weighting counts.
  // Simplest: use one star mass for both (the average) and accept a small
  // error in disk self-gravity; halos dominate this encounter.
  const mStar = (mw.model.diskMass + m31.model.diskMass) / n
  const pot = (p, g) => ({ ...p, bulgeM: g.model.bulgeMass, bulgeA: g.model.bulgeScale, haloM: g.model.haloMass, haloA: g.model.haloScale, haloFrac: 1, diskM: g.model.diskMass })
  return {
    preset: 'andromeda',
    n,
    pos,
    vel,
    color,
    mStar,
    grid,
    boxL,
    center: [0, 0],
    eps: boxL / grid,
    dt: (opts.dtMyr ?? 2) * MYR,
    time: 0,
    potentials: [pot(pMW, mw), pot(pM31, m31)],
    moving: true,
    friction: opts.friction ?? 2.5,
  }
}

// The two halo centres move as two big softened bodies. Real dark-matter
// halos lose orbital energy to each other through dynamical friction;
// our halos are smooth, so we add that drag by hand while they overlap.
export function stepPotentials(scene, dt) {
  if (!scene.moving) return
  const [A, B] = scene.potentials
  const mass = (p) => p.bulgeM + p.haloM * p.haloFrac + p.diskM
  const accel = () => {
    const dx = B.x - A.x
    const dy = B.y - A.y
    const r2 = dx * dx + dy * dy + A.haloA * A.haloA + B.haloA * B.haloA
    const inv = G / (r2 * Math.sqrt(r2))
    const r = Math.sqrt(dx * dx + dy * dy)
    const overlap = Math.exp(-((r / (A.haloA + B.haloA)) ** 2))
    const dvx = B.vx - A.vx
    const dvy = B.vy - A.vy
    const k = scene.friction * overlap
    const mA = mass(A)
    const mB = mass(B)
    const Mt = mA + mB
    return [
      inv * mB * dx + k * dvx * (mB / Mt),
      inv * mB * dy + k * dvy * (mB / Mt),
      -inv * mA * dx - k * dvx * (mA / Mt),
      -inv * mA * dy - k * dvy * (mA / Mt),
    ]
  }
  let a = accel()
  A.vx += a[0] * dt * 0.5; A.vy += a[1] * dt * 0.5; B.vx += a[2] * dt * 0.5; B.vy += a[3] * dt * 0.5
  A.x += A.vx * dt; A.y += A.vy * dt; B.x += B.vx * dt; B.y += B.vy * dt
  a = accel()
  A.vx += a[0] * dt * 0.5; A.vy += a[1] * dt * 0.5; B.vx += a[2] * dt * 0.5; B.vy += a[3] * dt * 0.5
}

// Pull from the smooth parts (bulge + halo) of every galaxy on a point.
export function externalAccel(scene, x, y, out) {
  let ax = 0
  let ay = 0
  for (const p of scene.potentials) {
    const dx = x - p.x
    const dy = y - p.y
    const r = Math.sqrt(dx * dx + dy * dy) + 1e-6
    const a = bulgeAccel(p.bulgeM, p.bulgeA, r) + haloAccel(p.haloM * p.haloFrac, p.haloA, r)
    ax -= (a * dx) / r
    ay -= (a * dy) / r
  }
  out[0] = ax
  out[1] = ay
}

// Rotation curve measured from the stars themselves: average sideways speed
// in rings around the centre of the first galaxy.
export function measureCurve(pos, vel, count, cx = 0, cy = 0, rMax = 22, bins = 22) {
  const sum = new Float64Array(bins)
  const num = new Float64Array(bins)
  for (let i = 0; i < count; i++) {
    const x = pos[2 * i] - cx
    const y = pos[2 * i + 1] - cy
    const r = Math.hypot(x, y)
    if (r >= rMax || r < 0.01) continue
    const k = Math.floor((r / rMax) * bins)
    sum[k] += (x * vel[2 * i + 1] - y * vel[2 * i]) / r
    num[k]++
  }
  const out = []
  for (let k = 0; k < bins; k++) if (num[k] >= 8) out.push({ r: ((k + 0.5) * rMax) / bins, v: sum[k] / num[k], count: num[k] })
  return out
}
