// CPU fallback: runs the solver in pmCpu.js and draws with a 2D canvas.
// Same interface as the GPU back end, so the article code doesn't care which
// one it got.

import { createCpuSolver, cpuStep } from './pmCpu.js'

export function createCpuBackend(scene, canvas) {
  const solver = createCpuSolver(scene)
  const ctx = canvas.getContext('2d')
  let img = null
  let acc = null

  function render(view) {
    const w = canvas.width
    const h = canvas.height
    if (!img || img.width !== w || img.height !== h) {
      img = ctx.createImageData(w, h)
      acc = new Float32Array(w * h * 3)
    }
    acc.fill(0)
    const { pos, color, n } = scene
    const sx = view.zoom
    const ct = Math.cos(view.tilt)
    const bright = view.bright * 6
    for (let i = 0; i < n; i++) {
      const px = Math.floor(w / 2 + (pos[2 * i] - view.cx) * sx)
      const py = Math.floor(h / 2 - (pos[2 * i + 1] - view.cy) * ct * sx)
      if (px < 0 || py < 0 || px >= w || py >= h) continue
      const k = 3 * (py * w + px)
      if (view.paint) {
        const c = color[i]
        acc[k] += (c & 255) * bright
        acc[k + 1] += ((c >> 8) & 255) * bright
        acc[k + 2] += ((c >> 16) & 255) * bright
      } else {
        acc[k] += 255 * bright
        acc[k + 1] += 255 * bright
        acc[k + 2] += 255 * bright
      }
    }
    const d = img.data
    const e = (view.exposure ?? 1) / 255
    for (let p = 0, q = 0; p < w * h; p++, q += 3) {
      if (view.paint) {
        d[4 * p] = 255 * (1 - Math.exp(-e * acc[q]))
        d[4 * p + 1] = 255 * (1 - Math.exp(-e * acc[q + 1]))
        d[4 * p + 2] = 255 * (1 - Math.exp(-e * acc[q + 2]))
      } else {
        d[4 * p] = Math.min(255, acc[q] * e * 128)
        d[4 * p + 1] = Math.min(255, acc[q + 1] * e * 128)
        d[4 * p + 2] = Math.min(255, acc[q + 2] * e * 128)
      }
      d[4 * p + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }

  return {
    kind: 'cpu',
    scene,
    step: (k) => cpuStep(solver, k),
    render,
    readback: async (count = scene.n) => ({ pos: scene.pos, vel: scene.vel, count: Math.min(count, scene.n) }),
    setColors: (c) => scene.color.set(c),
    finish: async () => {},
    destroy: () => {},
  }
}
