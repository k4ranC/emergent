import { useEffect, useRef, useState } from 'react'
import { createFlock, stepFlock, polarisation, neighboursOf, resize, DEFAULTS } from './boids.js'
import { SimFrame, Slider, Button, Readout, useVisible, useAnimation, useCanvasSize } from '../../components/ui.jsx'

// Boids. `preset`:
//   rules  the three weights to play with, one bird's view highlighted
//   scale  bird count and the spatial grid switch, with the cost readout

const PRESETS = {
  rules: { n: 400, maxN: 1500, grid: true },
  scale: { n: 2000, maxN: 8000, grid: false },
}

function drawBird(ctx, x, y, vx, vy, s) {
  const v = Math.hypot(vx, vy) || 1
  const ux = vx / v
  const uy = vy / v
  ctx.moveTo(x + ux * s * 1.6, y + uy * s * 1.6)
  ctx.lineTo(x - ux * s + uy * s * 0.7, y - uy * s - ux * s * 0.7)
  ctx.lineTo(x - ux * s * 0.5, y - uy * s * 0.5)
  ctx.lineTo(x - ux * s - uy * s * 0.7, y - uy * s + ux * s * 0.7)
  ctx.closePath()
}

export default function BoidsSim({ preset = 'rules', title, caption }) {
  const cfg = PRESETS[preset]
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [canvasRef, size] = useCanvasSize(16 / 9)
  const [p, setP] = useState({ ...DEFAULTS })
  const [n, setN] = useState(cfg.n)
  const [useGrid, setUseGrid] = useState(cfg.grid)
  const [showView, setShowView] = useState(preset === 'rules')
  const [stats, setStats] = useState({ order: 0, checks: 0, ms: 0 })
  const flock = useRef(null)
  const predator = useRef(null)
  const ms = useRef(0)
  const set = (k) => (v) => setP((q) => ({ ...q, [k]: v }))

  const reset = () => {
    flock.current = createFlock(n, size.w || 800, size.h || 450, Math.random, cfg.maxN)
  }
  useEffect(reset, [])
  useEffect(() => {
    if (flock.current && size.w && (flock.current.w !== size.w || flock.current.h !== size.h)) resize(flock.current, size.w, size.h)
  }, [size.w, size.h])
  useEffect(() => {
    if (flock.current) flock.current.n = n
  }, [n])

  useAnimation(visible, (dt) => {
    const f = flock.current
    const c = canvasRef.current
    if (!f || !c) return
    const t0 = performance.now()
    stepFlock(f, p, dt, { useGrid, predator: predator.current })
    ms.current = ms.current * 0.9 + (performance.now() - t0) * 0.1
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = 'rgba(5,6,10,0.55)' // a little motion blur
    ctx.fillRect(0, 0, w, h)
    const s = n > 3000 ? 2.2 : 3.4

    // bird 0's view: its perception circle and the neighbours it can see
    let seen = null
    if (showView) {
      const r = p.radius
      seen = new Set(neighboursOf(f, 0, r))
      ctx.strokeStyle = 'rgba(255,210,122,0.5)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(f.x[0], f.y[0], r, 0, 2 * Math.PI)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255,122,107,0.45)'
      ctx.beginPath()
      ctx.arc(f.x[0], f.y[0], p.sepRadius, 0, 2 * Math.PI)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255,210,122,0.25)'
      ctx.beginPath()
      for (const j of seen) {
        if (Math.abs(f.x[j] - f.x[0]) > r || Math.abs(f.y[j] - f.y[0]) > r) continue // across the wrap
        ctx.moveTo(f.x[0], f.y[0])
        ctx.lineTo(f.x[j], f.y[j])
      }
      ctx.stroke()
    }

    // colour by heading, so groups flying together share a colour
    const buckets = 12
    for (let k = 0; k < buckets; k++) {
      ctx.beginPath()
      for (let i = 0; i < f.n; i++) {
        const a = Math.atan2(f.vy[i], f.vx[i]) / (2 * Math.PI) + 0.5
        if (Math.min(buckets - 1, Math.floor(a * buckets)) !== k) continue
        if (seen && (i === 0 || seen.has(i))) continue
        drawBird(ctx, f.x[i], f.y[i], f.vx[i], f.vy[i], s)
      }
      const hue = 200 + 40 * Math.sin((k / buckets) * 2 * Math.PI)
      ctx.fillStyle = `hsla(${hue}, 70%, ${seen ? 55 : 72}%, ${seen ? 0.55 : 0.9})`
      ctx.fill()
    }
    if (seen) {
      ctx.beginPath()
      for (const j of seen) drawBird(ctx, f.x[j], f.y[j], f.vx[j], f.vy[j], s)
      ctx.fillStyle = '#ffd27a'
      ctx.fill()
      ctx.beginPath()
      drawBird(ctx, f.x[0], f.y[0], f.vx[0], f.vy[0], s * 1.5)
      ctx.fillStyle = '#fff'
      ctx.fill()
    }
    if (predator.current) {
      ctx.strokeStyle = 'rgba(255,122,107,0.7)'
      ctx.beginPath()
      ctx.arc(predator.current.x, predator.current.y, 8, 0, 2 * Math.PI)
      ctx.stroke()
    }
    if (Math.random() < 0.1) setStats({ order: polarisation(f), checks: f.checks, ms: ms.current })
  })

  const toWorld = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const controls = (
    <>
      {preset === 'rules' && (
        <>
          <Slider label="Separation" value={p.separation} min={0} max={4} step={0.1} format={(v) => v.toFixed(1)} onChange={set('separation')} />
          <Slider label="Alignment" value={p.alignment} min={0} max={4} step={0.1} format={(v) => v.toFixed(1)} onChange={set('alignment')} />
          <Slider label="Cohesion" value={p.cohesion} min={0} max={4} step={0.1} format={(v) => v.toFixed(1)} onChange={set('cohesion')} />
          <Slider label="Vision radius" value={p.radius} min={10} max={120} step={1} format={(v) => `${v} px`} onChange={set('radius')} />
          <Button active={showView} onClick={() => setShowView(!showView)}>
            Show one bird's view
          </Button>
        </>
      )}
      {preset === 'scale' && (
        <>
          <Slider label="Birds" value={n} min={100} max={cfg.maxN} step={100} format={(v) => v.toLocaleString()} onChange={setN} />
          <Button active={useGrid} onClick={() => setUseGrid(!useGrid)}>
            Spatial grid: {useGrid ? 'on' : 'off'}
          </Button>
        </>
      )}
      <Button onClick={reset}>Scatter</Button>
      <Readout
        items={[
          ['lined up', `${Math.round(stats.order * 100)}%`],
          ...(preset === 'scale'
            ? [
                ['distance checks per frame', Math.round(stats.checks).toLocaleString()],
                ['time per step', `${stats.ms.toFixed(1)} ms`],
              ]
            : []),
        ]}
      />
    </>
  )

  return (
    <SimFrame frameRef={frameRef} title={title} caption={caption} controls={controls}>
      <canvas
        ref={canvasRef}
        className="sim-canvas touch"
        onPointerMove={(e) => (predator.current = toWorld(e))}
        onPointerDown={(e) => (predator.current = toWorld(e))}
        onPointerLeave={() => (predator.current = null)}
        onPointerUp={(e) => e.pointerType !== 'mouse' && (predator.current = null)}
      />
    </SimFrame>
  )
}
