import { useRef, useState, useEffect } from 'react'
import { createBodies, rng, gaussian } from '../sims/engine/bodies.js'
import { directAccel } from '../sims/engine/forces.js'
import { leapfrogStep } from '../sims/engine/integrators.js'
import { SimFrame, Slider, Button, Readout, useVisible, useAnimation, useCanvasSize, fmt } from './ui.jsx'

// Break 2: stars shot out like bullets. 2,000 stars that all pull on each
// other, around a smooth central bulge. Units: G = 1, bulge mass 1.

const N = 2000
const BULGE = 1
const BULGE_A = 0.15
const DISK = 0.1

export function makeDisk(seed = 3) {
  const r = rng(seed)
  const b = createBodies(N)
  for (let i = 0; i < N; i++) {
    const R = 0.15 + 0.85 * Math.sqrt(r())
    const a = 2 * Math.PI * r()
    b.m[i] = DISK / N
    b.x[i] = R * Math.cos(a)
    b.y[i] = R * Math.sin(a)
    // circular speed from the bulge plus the disk mass inside R
    const mIn = (BULGE * R * R * R) / Math.pow(R * R + BULGE_A * BULGE_A, 1.5) + (DISK * (R - 0.15)) / 0.85
    const v = Math.sqrt(Math.max(0, mIn / R)) * (1 + 0.03 * gaussian(r))
    b.vx[i] = -v * Math.sin(a)
    b.vy[i] = v * Math.cos(a)
  }
  return b
}

export function diskAccel(b, eps) {
  directAccel(b, 1, eps)
  for (let i = 0; i < b.n; i++) {
    const r2 = b.x[i] * b.x[i] + b.y[i] * b.y[i] + BULGE_A * BULGE_A
    const f = BULGE / (r2 * Math.sqrt(r2))
    b.ax[i] -= f * b.x[i]
    b.ay[i] -= f * b.y[i]
  }
}

export default function SofteningSim() {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [canvasRef, size] = useCanvasSize(16 / 9)
  const [eps, setEps] = useState(0)
  const [dt, setDt] = useState(0.004)
  const [stats, setStats] = useState({ ejected: 0, vmax: 0, t: 0 })
  const sim = useRef(null)
  const flashes = useRef([])
  const reset = () => {
    sim.current = { b: makeDisk(), t: 0, ejected: new Uint8Array(N) }
    flashes.current = []
  }
  useEffect(reset, [])

  useAnimation(visible, () => {
    const s = sim.current
    const c = canvasRef.current
    if (!s || !c) return
    const b = s.b
    const prevV = new Float64Array(N)
    for (let i = 0; i < N; i++) prevV[i] = Math.hypot(b.vx[i], b.vy[i])
    leapfrogStep(b, dt, (x) => diskAccel(x, eps))
    s.t += dt
    let vmax = 0
    let ej = 0
    for (let i = 0; i < N; i++) {
      const v = Math.hypot(b.vx[i], b.vy[i])
      const r = Math.hypot(b.x[i], b.y[i])
      vmax = Math.max(vmax, v)
      // escape speed from everything inside: sqrt(2 G M / r)
      if (!s.ejected[i] && v * v > (2 * (BULGE + DISK)) / r) {
        s.ejected[i] = 1
        flashes.current.push({ i, life: 40 })
      }
      // a sudden kick of more than 50% in one step is a "bullet"
      if (v > 1.5 * prevV[i] + 0.3) flashes.current.push({ i, life: 25 })
      ej += s.ejected[i]
    }
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, w, h)
    const sc = h / 2.6
    ctx.fillStyle = 'rgba(200,215,255,0.85)'
    for (let i = 0; i < N; i++) ctx.fillRect(w / 2 + b.x[i] * sc, h / 2 - b.y[i] * sc, 1.6, 1.6)
    ctx.strokeStyle = '#ff7a6b'
    flashes.current = flashes.current.filter((f) => {
      f.life--
      ctx.globalAlpha = f.life / 40
      ctx.beginPath()
      ctx.arc(w / 2 + b.x[f.i] * sc, h / 2 - b.y[f.i] * sc, 6 + (40 - f.life) * 0.3, 0, 2 * Math.PI)
      ctx.stroke()
      return f.life > 0
    })
    ctx.globalAlpha = 1
    if (Math.random() < 0.08) setStats({ ejected: ej, vmax, t: s.t })
  })

  return (
    <SimFrame
      frameRef={frameRef}
      title="Break 2: stars shot out like bullets"
      controls={
        <>
          <Slider label="Softening ε" value={eps} min={0} max={0.05} step={0.001} format={(v) => (v === 0 ? 'off' : v.toFixed(3))} onChange={setEps} />
          <Slider label="Time step dt" value={dt} min={0.001} max={0.01} step={0.0005} format={(v) => v.toFixed(4)} onChange={setDt} />
          <Button onClick={reset}>Restart</Button>
          <Readout items={[['stars ejected', stats.ejected], ['fastest star', fmt(stats.vmax, 2)], ['time', fmt(stats.t, 1)]]} />
        </>
      }
      caption="Every one of the 2,000 stars pulls on every other. Red circles mark stars that just got a huge kick from a near miss; they count as ejected once they're faster than escape speed. Turn the softening up to about 0.01 and the bullets stop."
    >
      <canvas ref={canvasRef} className="sim-canvas" />
    </SimFrame>
  )
}
