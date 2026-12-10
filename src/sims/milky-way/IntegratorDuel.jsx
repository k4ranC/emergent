import { useRef, useState, useEffect } from 'react'
import { createBodies, rng } from './engine/bodies.js'
import { directAccel, totalEnergy } from './engine/forces.js'
import { INTEGRATORS } from './engine/integrators.js'
import LineChart from '../../components/LineChart.jsx'
import { SimFrame, Slider, Button, useVisible, useAnimation, useCanvasSize } from '../../components/ui.jsx'

// Break 1: the disk leaks outward. The same little disk run three times,
// once per integrator, side by side, with the energy error of each.

const KEYS = ['euler', 'symplectic', 'leapfrog']
const COLORS = { euler: '#ff7a6b', symplectic: '#ffd27a', leapfrog: '#8fc7ff' }

function smallDisk(n = 150) {
  // a heavy central star and light stars on circular orbits (G = 1, M = 1)
  const r = rng(5)
  const b = createBodies(n + 1)
  b.m[0] = 1
  for (let i = 1; i <= n; i++) {
    const R = 0.3 + 0.9 * Math.sqrt(r())
    const a = 2 * Math.PI * r()
    b.m[i] = 1e-7
    b.x[i] = R * Math.cos(a)
    b.y[i] = R * Math.sin(a)
    const v = Math.sqrt(1 / R)
    b.vx[i] = -v * Math.sin(a)
    b.vy[i] = v * Math.cos(a)
  }
  return b
}

const accel = (b) => directAccel(b, 1, 0)

export default function IntegratorDuel() {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [canvasRef, size] = useCanvasSize(3 / 1)
  const [dt, setDt] = useState(0.01)
  const [, force] = useState(0)
  const sims = useRef(null)
  const reset = () => {
    sims.current = KEYS.map((k) => {
      const b = smallDisk()
      return { key: k, b, e0: totalEnergy(b, 1), t: 0, energy: [[0, 0]] }
    })
  }
  useEffect(reset, [])

  useAnimation(visible, () => {
    const c = canvasRef.current
    if (!sims.current || !c) return
    for (const s of sims.current) {
      for (let k = 0; k < 6; k++) INTEGRATORS[s.key].step(s.b, dt, accel)
      s.t += 6 * dt
      const e = totalEnergy(s.b, 1)
      if (s.energy.length < 2000 && (s.energy.length === 0 || s.t - s.energy[s.energy.length - 1][0] > 0.25)) {
        s.energy.push([s.t / (2 * Math.PI), (100 * (e - s.e0)) / Math.abs(s.e0)])
      }
    }
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, w, h)
    const pw = w / 3
    sims.current.forEach((s, j) => {
      const cx = pw * j + pw / 2
      const sc = h / 3.4
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'
      ctx.beginPath()
      ctx.arc(cx, h / 2, 1.2 * sc, 0, 2 * Math.PI)
      ctx.stroke()
      ctx.fillStyle = COLORS[s.key]
      for (let i = 1; i < s.b.n; i++) ctx.fillRect(cx + s.b.x[i] * sc - 1, h / 2 - s.b.y[i] * sc - 1, 2, 2)
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.arc(cx, h / 2, 4, 0, 2 * Math.PI)
      ctx.fill()
      ctx.fillStyle = 'rgba(255,255,255,0.7)'
      ctx.font = '12px ui-monospace, monospace'
      ctx.fillText(INTEGRATORS[s.key].label, pw * j + 10, 18)
    })
    if (Math.random() < 0.1) force((x) => x + 1)
  })

  const series = (sims.current ?? []).map((s) => ({ name: INTEGRATORS[s.key].label, color: COLORS[s.key], points: s.energy }))
  return (
    <SimFrame
      frameRef={frameRef}
      title="Break 1: the disk leaks outward"
      controls={
        <>
          <Slider label="Time step dt" value={dt} min={0.002} max={0.05} step={0.001} format={(v) => v.toFixed(3)} onChange={setDt} />
          <Button onClick={reset}>Restart</Button>
        </>
      }
      caption="The same disk, the same forces, three update rules. The white ring marks where the outermost stars started. Euler's disk swells because every step adds a little energy; leapfrog's energy error stays tiny and doesn't grow."
    >
      <canvas ref={canvasRef} className="sim-canvas" />
      <LineChart series={series} xLabel="time (orbits of a star at radius 1)" yLabel="energy error (%)" height={180} />
    </SimFrame>
  )
}
