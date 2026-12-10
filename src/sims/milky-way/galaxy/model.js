// The galaxy model: units, the parts of the Milky Way, and how stars are placed.
//
// Units: length in kpc, speed in km/s, mass in 10^10 solar masses.
// Then G = 4.30091e-6 kpc (km/s)^2 / Msun * 1e10 = 43009.1, and one unit of
// time (1 kpc / 1 km/s) is 977.8 million years.

import { rng, gaussian } from '../engine/bodies.js'

export const G = 43009.1
export const MYR = 1 / 977.8 // one million years in simulation time units
export const R_SUN = 8.122 // kpc, distance of the Sun from the centre (Eilers et al. 2019)

// Measured rotation curve of the Milky Way from 5 to 25 kpc
// (Eilers, Hogg, Rix & Ness 2019, ApJ 871, 120): a straight-line fit,
//   v_c(R) = 229.0 km/s - 1.7 km/s/kpc * (R - R_sun)
export function eilersCurve(R) {
  return 229.0 - 1.7 * (R - R_SUN)
}

// Bulge: a Hernquist sphere.  a(r) = -G M / (r + a)^2  (pointing inwards)
export function bulgeAccel(M, a, r) {
  return (G * M) / ((r + a) * (r + a))
}

// Dark matter halo: a Plummer sphere.  a(r) = -G M r / (r^2 + a^2)^(3/2)
// Simple, finite mass (so two galaxies can fall together) and with a, M set as
// below it gives the flat rotation curve between 5 and 25 kpc.
export function haloAccel(M, a, r) {
  return (G * M * r) / Math.pow(r * r + a * a, 1.5)
}

export const MILKY_WAY = {
  diskMass: 5, // 5e10 Msun of stars in the disk
  diskScale: 2.6, // kpc, exponential scale length
  diskMax: 22, // kpc, where we stop placing stars
  bulgeMass: 1.5, // 1.5e10 Msun
  bulgeScale: 0.6, // kpc
  haloScale: 12, // kpc (fitted: rms 5 km/s against Eilers et al. between 5 and 22 kpc)
  haloMass: null, // fixed by calibrate(): so that v_c(R_sun) = 229 km/s
  Q: 1.3, // Toomre stability parameter of the disk
}

// --- Placing stars -----------------------------------------------------------

// Exponential disk: surface density  Sigma(R) = Sigma_0 exp(-R / R_d).
// The mass inside R follows a Gamma(2) distribution, so R = -R_d ln(u1 u2).
export function sampleDisk(n, model, rand) {
  const R = new Float64Array(n)
  const phi = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let r
    do r = -model.diskScale * Math.log(rand() * rand() + 1e-300)
    while (r > model.diskMax)
    R[i] = r
    phi[i] = 2 * Math.PI * rand()
  }
  return { R, phi }
}

// Disk gravity measured the same way the simulation computes it: stars are
// spread onto a grid, then the pull towards the centre is summed directly
// at a set of radii (averaged over angles). Using the simulation's own force
// for the starting speeds means the disk starts in balance instead of
// "breathing" in and out for the first few hundred million years.
export function diskRadialAccel(R, phi, mStar, cellSize, radii) {
  const L = 2 * (Math.max(...radii) + 2)
  const Gg = Math.ceil(L / cellSize)
  const h = L / Gg
  const grid = new Float64Array(Gg * Gg)
  const x0 = -L / 2
  for (let i = 0; i < R.length; i++) {
    const gx = (R[i] * Math.cos(phi[i]) - x0) / h - 0.5
    const gy = (R[i] * Math.sin(phi[i]) - x0) / h - 0.5
    cic(grid, Gg, gx, gy, mStar)
  }
  const cells = []
  for (let k = 0; k < Gg * Gg; k++) if (grid[k] > 0) cells.push((k % Gg + 0.5) * h + x0, ((k / Gg) | 0) * h + 0.5 * h + x0, grid[k])
  const eps2 = h * h
  const angles = 8
  return radii.map((r) => {
    let sum = 0
    for (let a = 0; a < angles; a++) {
      const th = (2 * Math.PI * (a + 0.5)) / angles
      const px = r * Math.cos(th)
      const py = r * Math.sin(th)
      let ar = 0
      for (let c = 0; c < cells.length; c += 3) {
        const dx = cells[c] - px
        const dy = cells[c + 1] - py
        const d2 = dx * dx + dy * dy + eps2
        // component of the pull towards the centre
        ar += (cells[c + 2] * (-(dx * px + dy * py) / r)) / (d2 * Math.sqrt(d2))
      }
      sum += G * ar
    }
    return Math.max(0, sum / angles)
  })
}

export function cic(grid, Gg, gx, gy, m) {
  const ix = Math.floor(gx)
  const iy = Math.floor(gy)
  const fx = gx - ix
  const fy = gy - iy
  for (let dy = 0; dy < 2; dy++) {
    const cy = iy + dy
    if (cy < 0 || cy >= Gg) continue
    const wy = dy ? fy : 1 - fy
    for (let dx = 0; dx < 2; dx++) {
      const cx = ix + dx
      if (cx < 0 || cx >= Gg) continue
      grid[cy * Gg + cx] += m * wy * (dx ? fx : 1 - fx)
    }
  }
}

const PROFILE_RADII = Array.from({ length: 48 }, (_, i) => 0.25 + i * 0.5)

function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0] * (x / xs[0])
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) {
    const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1])
    return ys[i - 1] + t * (ys[i] - ys[i - 1])
  }
  return ys[ys.length - 1] * (xs[xs.length - 1] / x) ** 2
}

// Build one galaxy's stars.
//   speeds: 'equilibrium' -> circular speed from the galaxy's own gravity
//           'observed'    -> the speeds we actually measure (with dark matter)
//   haloFraction: how much of the calibrated halo this galaxy has
export function makeGalaxy({ n, model = MILKY_WAY, seed = 1, cellSize = 0.7, diskFraction = 1 }) {
  const rand = rng(seed)
  const m = { ...model, diskMass: model.diskMass * diskFraction }
  const { R, phi } = sampleDisk(n, m, rand)
  const mStar = m.diskMass / n
  const aDisk = diskRadialAccel(R, phi, mStar, cellSize, PROFILE_RADII)

  // Calibrate the halo so the total speed at the Sun's radius is 229 km/s.
  const rs = R_SUN
  const aDiskSun = interp(PROFILE_RADII, aDisk, rs)
  const needed = (229 * 229) / rs - aDiskSun - bulgeAccel(m.bulgeMass, m.bulgeScale, rs)
  m.haloMass = Math.max(0, needed / haloAccel(1, m.haloScale, rs))

  const vcAt = (r, haloFrac) =>
    Math.sqrt(Math.max(0, r * (interp(PROFILE_RADII, aDisk, r) + bulgeAccel(m.bulgeMass, m.bulgeScale, r) + haloFrac * haloAccel(m.haloMass, m.haloScale, r))))

  return {
    model: m,
    n,
    mStar,
    R,
    phi,
    rand,
    vcAt,
    curve: PROFILE_RADII.map((r) => ({
      r,
      disk: Math.sqrt(r * interp(PROFILE_RADII, aDisk, r)),
      bulge: Math.sqrt(r * bulgeAccel(m.bulgeMass, m.bulgeScale, r)),
      halo: Math.sqrt(r * haloAccel(m.haloMass, m.haloScale, r)),
      total: vcAt(r, 1),
    })),
  }
}

// Turn a galaxy into positions and velocities.
// Random motions follow the Toomre criterion: sigma_R = Q * 3.36 G Sigma / kappa.
export function galaxyState(gal, { speeds = 'equilibrium', haloFraction = 1, Q, cx = 0, cy = 0, vx0 = 0, vy0 = 0, spin = 1 }) {
  const { n, R, phi, model, rand, vcAt } = gal
  const q = Q ?? model.Q
  const hf = speeds === 'observed' ? 1 : haloFraction
  const pos = new Float32Array(2 * n)
  const vel = new Float32Array(2 * n)
  const sigma0 = model.diskMass / (2 * Math.PI * model.diskScale * model.diskScale)
  for (let i = 0; i < n; i++) {
    const r = R[i]
    const v = vcAt(r, hf)
    // epicyclic frequency kappa^2 = 2 (v/R)^2 (1 + dln v / dln R)
    const dr = 0.05 * r + 0.01
    const slope = (Math.log(vcAt(r + dr, hf) + 1e-9) - Math.log(vcAt(Math.max(r - dr, 1e-3), hf) + 1e-9)) / (Math.log(r + dr) - Math.log(Math.max(r - dr, 1e-3)))
    const omega = v / r
    const kappa = Math.sqrt(Math.max(1e-6, 2 * omega * omega * (1 + slope)))
    const sigma = Math.min(80, (q * 3.36 * G * sigma0 * Math.exp(-r / model.diskScale)) / kappa)
    const sigR = sigma * gaussian(rand)
    const sigT = sigma * (kappa / (2 * omega)) * gaussian(rand)
    const vt = Math.max(0, v - (0.5 * sigma * sigma) / Math.max(v, 1)) + sigT // mild asymmetric drift
    const c = Math.cos(phi[i])
    const s = Math.sin(phi[i])
    pos[2 * i] = cx + r * c
    pos[2 * i + 1] = cy + r * s
    vel[2 * i] = vx0 + spin * (-vt * s) + sigR * c
    vel[2 * i + 1] = vy0 + spin * (vt * c) + sigR * s
  }
  return { pos, vel }
}
