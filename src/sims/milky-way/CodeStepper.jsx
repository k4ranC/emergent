import { useRef, useState, useEffect } from 'react'
import { createBodies } from './engine/bodies.js'
import { directAccel } from './engine/forces.js'
import { SimFrame, Button, useVisible, useAnimation, useCanvasSize } from '../../components/ui.jsx'

// The rule as code. Three equal stars on the "figure-eight" orbit found by
// Chenciner and Montgomery (2000), stepped one phase at a time while the
// matching lines of code light up.

const JS = [
  ['// one time step for every star', null],
  ['for (const a of stars) {', 'force'],
  ['  a.ax = a.ay = 0', 'force'],
  ['  for (const b of stars) {', 'force'],
  ['    if (a === b) continue', 'force'],
  ['    const dx = b.x - a.x, dy = b.y - a.y', 'force'],
  ['    const r = Math.hypot(dx, dy)', 'force'],
  ['    a.ax += G * b.m * dx / r ** 3', 'force'],
  ['    a.ay += G * b.m * dy / r ** 3', 'force'],
  ['  }', 'force'],
  ['}', 'force'],
  ['for (const s of stars) {', null],
  ['  s.x  += s.vx * dt;  s.y  += s.vy * dt', 'drift'],
  ['  s.vx += s.ax * dt;  s.vy += s.ay * dt', 'kick'],
  ['}', null],
]

const PY = [
  ['# one time step, vectorised with numpy', null],
  ['d = pos[None, :, :] - pos[:, None, :]   # all pairs', 'force'],
  ['r2 = (d ** 2).sum(-1)', 'force'],
  ['np.fill_diagonal(r2, np.inf)            # no self-force', 'force'],
  ['acc = G * (m[None, :, None] * d / r2[..., None] ** 1.5).sum(1)', 'force'],
  ['pos += vel * dt', 'drift'],
  ['vel += acc * dt', 'kick'],
]

const PHASES = [
  ['force', 'Gravity: add up the pull of every other star', '#ff7a6b'],
  ['drift', 'Drift: each star moves along its velocity', '#8fc7ff'],
  ['kick', 'Kick: the pull changes each velocity', '#ffd27a'],
]

function figureEight() {
  const b = createBodies(3)
  b.m.fill(1)
  b.x[0] = -0.97000436
  b.y[0] = 0.24308753
  b.x[1] = 0.97000436
  b.y[1] = -0.24308753
  b.vx[2] = -0.93240737
  b.vy[2] = -0.86473146
  b.vx[0] = b.vx[1] = 0.46620368
  b.vy[0] = b.vy[1] = 0.43236573
  return b
}

export default function CodeStepper() {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [canvasRef, size] = useCanvasSize(16 / 9)
  const [lang, setLang] = useState('js')
  const [phase, setPhase] = useState(-1)
  const [playing, setPlaying] = useState(true)
  const sim = useRef(null)
  const trail = useRef([])
  useEffect(() => {
    sim.current = figureEight()
  }, [])
  const restart = () => {
    sim.current = figureEight()
    trail.current = []
    setPhase(-1)
  }

  const dt = 0.004
  const doPhase = (p) => {
    const b = sim.current
    if (p === 0) directAccel(b, 1, 0)
    if (p === 1) {
      for (let i = 0; i < 3; i++) { b.x[i] += b.vx[i] * dt; b.y[i] += b.vy[i] * dt }
      trail.current.push([...b.x, ...b.y])
      if (trail.current.length > 1600) trail.current.shift()
    }
    if (p === 2) for (let i = 0; i < 3; i++) { b.vx[i] += b.ax[i] * dt; b.vy[i] += b.ay[i] * dt }
  }
  const stepOnce = () => {
    setPlaying(false)
    const next = (phase + 1) % 3
    doPhase(next)
    setPhase(next)
  }

  useAnimation(visible, () => {
    const b = sim.current
    const c = canvasRef.current
    if (!b || !c) return
    if (playing) for (let k = 0; k < 4; k++) for (let p = 0; p < 3; p++) doPhase(p)
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, w, h)
    const s = h / 2.6
    const X = (x) => w / 2 + x * s
    const Y = (y) => h / 2 - y * s
    const colors = ['#ffd27a', '#8fc7ff', '#c8a2ff']
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = colors[i] + '66'
      ctx.beginPath()
      trail.current.forEach((t, k) => (k ? ctx.lineTo(X(t[i]), Y(t[3 + i])) : ctx.moveTo(X(t[i]), Y(t[3 + i]))))
      ctx.stroke()
    }
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = colors[i]
      ctx.beginPath()
      ctx.arc(X(b.x[i]), Y(b.y[i]), 7, 0, 2 * Math.PI)
      ctx.fill()
      if (!playing) {
        // show the force (red) and velocity (blue) vectors when stepping by hand
        ctx.lineWidth = 2
        ctx.strokeStyle = '#ff7a6b'
        ctx.beginPath()
        ctx.moveTo(X(b.x[i]), Y(b.y[i]))
        ctx.lineTo(X(b.x[i] + 0.15 * b.ax[i]), Y(b.y[i] + 0.15 * b.ay[i]))
        ctx.stroke()
        ctx.strokeStyle = '#8fc7ff'
        ctx.beginPath()
        ctx.moveTo(X(b.x[i]), Y(b.y[i]))
        ctx.lineTo(X(b.x[i] + 0.4 * b.vx[i]), Y(b.y[i] + 0.4 * b.vy[i]))
        ctx.stroke()
      }
    }
  })

  const lines = lang === 'js' ? JS : PY
  const active = phase >= 0 && !playing ? PHASES[phase][0] : null
  return (
    <SimFrame
      frameRef={frameRef}
      title="The rule as code"
      controls={
        <>
          <Button onClick={stepOnce}>Step one phase</Button>
          <Button active={playing} onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</Button>
          <Button onClick={restart}>Restart</Button>
          <Button active={lang === 'js'} onClick={() => setLang('js')}>JavaScript</Button>
          <Button active={lang === 'py'} onClick={() => setLang('py')}>Python</Button>
          {active && <span className="phase-note" style={{ color: PHASES[phase][2] }}>{PHASES[phase][1]}</span>}
        </>
      }
      caption="Three equal stars chasing each other around a figure eight, a real solution of Newton's equations found in 2000. Press Step to run one phase at a time and see which lines are running; red arrows are forces, blue arrows are velocities. Leave it playing for a while and watch the orbit slowly come apart: that's the first break."
    >
      <div className="split">
        <canvas ref={canvasRef} className="sim-canvas" />
        <pre className="code">
          {lines.map(([text, tag], i) => {
            const ph = PHASES.find((p) => p[0] === tag)
            const on = tag && tag === active
            return (
              <div key={i} className={`code-line${on ? ' on' : ''}`} style={on ? { borderLeftColor: ph[2] } : undefined}>
                {text}
              </div>
            )
          })}
        </pre>
      </div>
    </SimFrame>
  )
}
