// CPU version of the galaxy solver. The GPU version (gpu.js) runs the same
// four stages as compute shaders; this one is the fallback for browsers
// without WebGPU, and the version the tests run.
//
// 1. Deposit: spread each star's mass over the 4 nearest grid cells (cloud-in-cell).
// 2. Mesh force: every cell pulls on every other cell (softened by one cell size).
// 3. Interpolate: each star reads the force back from its 4 nearest cells.
// 4. Kick and drift: leapfrog update of velocity, then position.
//
// The cost of stage 2 depends on the grid size, not on the number of stars,
// which is what lets the GPU version run a million stars.

import { G } from './model.js'
import { cic, } from './model.js'
import { externalAccel, stepPotentials } from './scene.js'

export function createCpuSolver(scene) {
  const Gg = scene.grid
  const nCell = Gg * Gg
  return {
    scene,
    mass: new Float64Array(nCell),
    accX: new Float64Array(nCell),
    accY: new Float64Array(nCell),
    occupied: new Int32Array(nCell),
    tmp: [0, 0],
    started: false,
  }
}

function meshForces(s) {
  const { scene, mass, accX, accY, occupied } = s
  const Gg = scene.grid
  const h = scene.boxL / Gg
  const eps2 = scene.eps * scene.eps
  const nCell = Gg * Gg
  let nOcc = 0
  for (let k = 0; k < nCell; k++) if (mass[k] > 0) occupied[nOcc++] = k
  for (let i = 0; i < nCell; i++) {
    const xi = i % Gg
    const yi = (i / Gg) | 0
    let ax = 0
    let ay = 0
    for (let q = 0; q < nOcc; q++) {
      const j = occupied[q]
      const dx = (j % Gg - xi) * h
      const dy = (((j / Gg) | 0) - yi) * h
      const r2 = dx * dx + dy * dy + eps2
      const f = mass[j] / (r2 * Math.sqrt(r2))
      ax += f * dx
      ay += f * dy
    }
    accX[i] = G * ax
    accY[i] = G * ay
  }
}

function starAccel(s, x, y, out) {
  const { scene, accX, accY } = s
  const Gg = scene.grid
  const h = scene.boxL / Gg
  const gx = (x - (scene.center[0] - scene.boxL / 2)) / h - 0.5
  const gy = (y - (scene.center[1] - scene.boxL / 2)) / h - 0.5
  const ix = Math.floor(gx)
  const iy = Math.floor(gy)
  let ax
  let ay
  if (ix < 0 || iy < 0 || ix + 1 >= Gg || iy + 1 >= Gg) {
    // Outside the grid: treat all the stars as one point at the centre.
    const dx = x - scene.center[0]
    const dy = y - scene.center[1]
    const r2 = dx * dx + dy * dy + scene.eps * scene.eps
    const f = (-G * scene.mStar * scene.n) / (r2 * Math.sqrt(r2))
    ax = f * dx
    ay = f * dy
  } else {
    const fx = gx - ix
    const fy = gy - iy
    const k = iy * Gg + ix
    const w00 = (1 - fx) * (1 - fy)
    const w10 = fx * (1 - fy)
    const w01 = (1 - fx) * fy
    const w11 = fx * fy
    ax = w00 * accX[k] + w10 * accX[k + 1] + w01 * accX[k + Gg] + w11 * accX[k + Gg + 1]
    ay = w00 * accY[k] + w10 * accY[k + 1] + w01 * accY[k + Gg] + w11 * accY[k + Gg + 1]
  }
  externalAccel(scene, x, y, out)
  out[0] += ax
  out[1] += ay
}

function computeAccel(s) {
  const { scene, mass } = s
  const Gg = scene.grid
  const h = scene.boxL / Gg
  const x0 = scene.center[0] - scene.boxL / 2
  const y0 = scene.center[1] - scene.boxL / 2
  mass.fill(0)
  const { pos, n, mStar } = scene
  for (let i = 0; i < n; i++) cic(mass, Gg, (pos[2 * i] - x0) / h - 0.5, (pos[2 * i + 1] - y0) / h - 0.5, mStar)
  meshForces(s)
}

// Leapfrog with the kicks merged: v_{n+1/2} = v_{n-1/2} + a(x_n) dt,
// x_{n+1} = x_n + v_{n+1/2} dt. One force calculation per step; the very
// first step starts with a half kick backwards to set v_{-1/2}.
export function cpuStep(s, steps = 1) {
  const { scene, tmp } = s
  const { pos, vel, n, dt } = scene
  for (let k = 0; k < steps; k++) {
    if (!s.started) {
      computeAccel(s)
      for (let i = 0; i < n; i++) {
        starAccel(s, pos[2 * i], pos[2 * i + 1], tmp)
        vel[2 * i] -= 0.5 * dt * tmp[0]
        vel[2 * i + 1] -= 0.5 * dt * tmp[1]
      }
      s.started = true
    }
    computeAccel(s)
    for (let i = 0; i < n; i++) {
      starAccel(s, pos[2 * i], pos[2 * i + 1], tmp)
      vel[2 * i] += dt * tmp[0]
      vel[2 * i + 1] += dt * tmp[1]
      pos[2 * i] += dt * vel[2 * i]
      pos[2 * i + 1] += dt * vel[2 * i + 1]
    }
    stepPotentials(scene, dt)
    scene.time += dt
  }
}
