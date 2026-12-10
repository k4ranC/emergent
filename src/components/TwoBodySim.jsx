import { useRef, useState, useEffect } from 'react'
import { createBodies } from '../sims/engine/bodies.js'
import { directAccel } from '../sims/engine/forces.js'
import { leapfrogStep } from '../sims/engine/integrators.js'
import { SimFrame, Slider, Button, Readout, useVisible, useAnimation, useCanvasSize, fmt } from './ui.jsx'

// Two bodies, one rule. Units: G = 1, distance 1 = the starting separation.
const G = 1
const VSCALE = 0.35 // world units of drag per unit of speed

function setup(ratio, v) {
  const b = createBodies(2)
  const m1 = 1
  const m2 = ratio
  b.m[0] = m1
  b.m[1] = m2
  // start 1 apart, in the centre-of-mass frame
  b.x[0] = -m2 / (m1 + m2)
  b.x[1] = m1 / (m1 + m2)
  b.vx[0] = (-m2 * v[0]) / (m1 + m2)
  b.vy[0] = (-m2 * v[1]) / (m1 + m2)
  b.vx[1] = (m1 * v[0]) / (m1 + m2)
  b.vy[1] = (m1 * v[1]) / (m1 + m2)
  return b
}

const PRESETS = {
  circle: { label: 'Circle', f: 1 },
  ellipse: { label: 'Ellipse', f: 0.7 },
  escape: { label: 'Escape', f: 1.45 },
  fall: { label: 'Fall in', f: 0.02 },
}

export default function TwoBodySim() {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [canvasRef, size] = useCanvasSize(16 / 9)
  const [ratio, setRatio] = useState(0.05)
  const [rel, setRel] = useState([0, 1]) // relative launch velocity (body 2 w.r.t. body 1)
  const [paused, setPaused] = useState(false)
  const sim = useRef(null)
  const trails = useRef([[], []])
  const drag = useRef(null)
  const [info, setInfo] = useState({})

  const launch = (r, v) => {
    sim.current = setup(r, v)
    trails.current = [[], []]
  }
  useEffect(() => launch(ratio, rel), []) // eslint-disable-line react-hooks/exhaustive-deps

  const preset = (key) => {
    const vc = Math.sqrt(G * (1 + ratio))
    const v = [0, vc * PRESETS[key].f]
    setRel(v)
    launch(ratio, v)
    setPaused(false)
  }

  const world = (px, py) => {
    const s = size.h / 3.2
    return [(px - size.w / 2) / s, -(py - size.h / 2) / s]
  }

  const onDown = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    drag.current = { start: [e.clientX - r.left, e.clientY - r.top], cur: [e.clientX - r.left, e.clientY - r.top] }
    e.currentTarget.setPointerCapture(e.pointerId)
    setPaused(true)
  }
  const onMove = (e) => {
    if (!drag.current) return
    const r = canvasRef.current.getBoundingClientRect()
    drag.current.cur = [e.clientX - r.left, e.clientY - r.top]
  }
  const onUp = () => {
    if (!drag.current) return
    const [ax, ay] = world(...drag.current.start)
    const [bx, by] = world(...drag.current.cur)
    const v = [(bx - ax) / VSCALE, (by - ay) / VSCALE]
    drag.current = null
    setRel(v)
    launch(ratio, v)
    setPaused(false)
  }

  useAnimation(visible, () => {
    const b = sim.current
    const c = canvasRef.current
    if (!b || !c) return
    if (!paused) {
      for (let k = 0; k < 40; k++) leapfrogStep(b, 0.0015, (s) => directAccel(s, G, 0))
      for (let i = 0; i < 2; i++) {
        trails.current[i].push([b.x[i], b.y[i]])
        if (trails.current[i].length > 600) trails.current[i].shift()
      }
    }
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, w, h)
    const s = h / 3.2
    const X = (x) => w / 2 + x * s
    const Y = (y) => h / 2 - y * s
    const colors = ['#ffd27a', '#8fc7ff']
    trails.current.forEach((t, i) => {
      ctx.strokeStyle = colors[i] + '88'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      t.forEach(([x, y], k) => (k ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))))
      ctx.stroke()
    })
    for (let i = 0; i < 2; i++) {
      const r = 4 + 10 * Math.cbrt(b.m[i])
      ctx.fillStyle = colors[i]
      ctx.beginPath()
      ctx.arc(X(b.x[i]), Y(b.y[i]), r, 0, 2 * Math.PI)
      ctx.fill()
    }
    // force arrow on the light body: it always points at the other one
    const dx = b.x[0] - b.x[1]
    const dy = b.y[0] - b.y[1]
    const d = Math.hypot(dx, dy)
    ctx.strokeStyle = '#ff7a6b'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(X(b.x[1]), Y(b.y[1]))
    const L = Math.min(0.5, 0.12 / (d * d))
    ctx.lineTo(X(b.x[1] + (dx / d) * L), Y(b.y[1] + (dy / d) * L))
    ctx.stroke()
    if (drag.current) {
      ctx.strokeStyle = '#fff'
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(...drag.current.start)
      ctx.lineTo(...drag.current.cur)
      ctx.stroke()
      ctx.setLineDash([])
    }
    const vx = b.vx[1] - b.vx[0]
    const vy = b.vy[1] - b.vy[0]
    const v = Math.hypot(vx, vy)
    const M = b.m[0] + b.m[1]
    setInfoThrottled(setInfo, { d, v, vc: Math.sqrt((G * M) / d), ve: Math.sqrt((2 * G * M) / d) })
  })

  const state = info.v === undefined ? '' : info.v > info.ve ? 'escaping' : 'bound (it will come back)'
  return (
    <SimFrame
      frameRef={frameRef}
      title="Two stars, one rule"
      controls={
        <>
          {Object.entries(PRESETS).map(([k, p]) => (
            <Button key={k} onClick={() => preset(k)}>
              {p.label}
            </Button>
          ))}
          <Slider
            label="Mass of the blue star"
            value={ratio}
            min={0.01}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}% of yellow`}
            onChange={(v) => {
              setRatio(v)
              launch(v, rel)
            }}
          />
          <Readout
            items={[
              ['distance', fmt(info.d, 2)],
              ['speed', fmt(info.v, 2)],
              ['circular speed √(GM/r)', fmt(info.vc, 2)],
              ['escape speed √(2GM/r)', fmt(info.ve, 2)],
              ['orbit', state],
            ]}
          />
        </>
      }
      caption="Drag anywhere to throw the blue star: the arrow you draw is its starting velocity. The red arrow is the pull of gravity, always aimed at the other star."
    >
      <canvas ref={canvasRef} className="sim-canvas touch" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} />
    </SimFrame>
  )
}

let lastInfo = 0
function setInfoThrottled(set, v) {
  const t = performance.now()
  if (t - lastInfo > 150) {
    lastInfo = t
    set(v)
  }
}
