import { useEffect, useRef, useState } from 'react'
import { createMould, stepMould, paintFood, makePalette, PRESETS } from './physarum.js'
import { SimFrame, Slider, Button, Select, Readout, useVisible, useAnimation } from '../../components/ui.jsx'

// Slime mould. `preset`:
//   agents   a few hundred agents on the CPU, each drawn with its three sensors
//   network  the full simulation (GPU if possible), patterns and parameters
//   food     food sources to connect: click to add more

const CONFIG = {
  agents: { gpu: false, cpu: { w: 192, h: 108, n: 300 }, params: 'network', start: 'disk' },
  network: { gpu: { w: 1280, h: 720, n: 500000 }, cpu: { w: 384, h: 216, n: 40000 }, params: 'network', start: 'random' },
  food: { gpu: { w: 768, h: 432, n: 48000 }, cpu: { w: 384, h: 216, n: 12000 }, params: 'food', start: 'random' },
}

// For the food preset: fewer agents than there's room for, so they have to
// choose where to go, and food that releases far more than any one agent.
const PARAMS = { ...PRESETS, food: { sensorAngle: 45, sensorDist: 9, turnAngle: 45, speed: 1, deposit: 5, decay: 0.1, food: 400 } }

// Rough positions of a few big cities around Tokyo, as fractions of the
// frame, for the Tero et al. (2010) experiment.
const CITIES = [
  [0.5, 0.42], [0.38, 0.3], [0.62, 0.28], [0.27, 0.5], [0.72, 0.52], [0.45, 0.66], [0.6, 0.72],
  [0.2, 0.25], [0.82, 0.3], [0.33, 0.78], [0.78, 0.8], [0.12, 0.62], [0.9, 0.62], [0.52, 0.16],
]

const PATTERN_OPTIONS = [
  ['network', 'Network'],
  ['cells', 'Cells'],
  ['worms', 'Worms'],
  ['veins', 'Veins'],
]

let gpuModule = null
async function loadGpu() {
  if (typeof navigator === 'undefined' || !navigator.gpu) return { reason: 'no-api' }
  if (typeof window !== 'undefined' && window.isSecureContext === false) return { reason: 'insecure' }
  if (!gpuModule) gpuModule = await import('./physarumGpu.js')
  const probe = await gpuModule.probeGpu()
  return probe.ok ? { gpu: gpuModule } : { reason: probe.reason }
}

function cpuReason(reason) {
  if (reason === 'insecure') return 'WebGPU only runs on https pages.'
  if (reason === 'no-api') return "This browser doesn't have WebGPU (recent Chrome, Edge, Safari 26 and Firefox 141+ on Windows do)."
  if (reason === 'no-adapter') return "Your browser has WebGPU but wouldn't hand this page a GPU; usually graphics acceleration is off or the driver is blocked."
  return `The GPU failed to start${reason ? ` (${reason})` : ''}.`
}

// Steady-state mean trail per cell: each step adds n * deposit, and keeps
// (1 - decay) of everything, so the total settles at n * deposit * keep / decay.
function exposureFor(n, w, h, p) {
  const keep = 1 - p.decay
  return (3 * (n * p.deposit * keep)) / p.decay / (w * h)
}

function createCpu(canvas, size, start, n) {
  const m = createMould({ w: size.w, h: size.h, n, start, seed: (Math.random() * 1e9) | 0 })
  canvas.width = size.w
  canvas.height = size.h
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size.w, size.h)
  const lut = makePalette()
  let p = null
  let exposure = 1
  return {
    kind: 'cpu',
    w: size.w,
    h: size.h,
    n,
    m,
    reset(s = start, seed, count = n) {
      const fresh = createMould({ w: size.w, h: size.h, n: count, start: s, seed: (Math.random() * 1e9) | 0 })
      fresh.food = m.food
      Object.assign(m, fresh)
      this.n = count
    },
    setFood() {}, // shares m.food directly
    setExposure(e) {
      exposure = e
    },
    step(params, k = 1) {
      p = params
      for (let i = 0; i < k; i++) stepMould(m, params)
    },
    render() {
      const d = img.data
      const t = m.trail
      for (let i = 0; i < t.length; i++) {
        const v = 1 - Math.exp(-t[i] / exposure)
        const c = Math.min(255, (v * 255) | 0) * 3
        d[4 * i] = lut[c]
        d[4 * i + 1] = lut[c + 1]
        d[4 * i + 2] = lut[c + 2]
        d[4 * i + 3] = 255
      }
      ctx.putImageData(img, 0, 0)
    },
    destroy() {},
    get params() {
      return p
    },
  }
}

export default function PhysarumSim({ preset = 'network', title, caption }) {
  const cfg = CONFIG[preset]
  const frameRef = useRef(null)
  const canvasRef = useRef(null)
  const overlayRef = useRef(null)
  const visible = useVisible(frameRef, '200px')
  const [canvasKey, setCanvasKey] = useState(0)
  const [status, setStatus] = useState('waiting')
  const [cpuWhy, setCpuWhy] = useState(null)
  const [kind, setKind] = useState(null)
  const [playing, setPlaying] = useState(true)
  const [pattern, setPattern] = useState(cfg.params)
  const [p, setP] = useState({ ...PARAMS[cfg.params] })
  const [start, setStart] = useState(cfg.start)
  const [nChoice, setNChoice] = useState(cfg.gpu ? cfg.gpu.n : cfg.cpu.n)
  const [stats, setStats] = useState({ ms: 0, steps: 0 })
  const be = useRef(null)
  const food = useRef([]) // food spots as [fx, fy] fractions
  const forceCpu = useRef(!cfg.gpu)
  const ms = useRef(0)
  const steps = useRef(0)
  const set = (k) => (v) => setP((q) => ({ ...q, [k]: v }))

  function applyFood() {
    const b = be.current
    if (!b) return
    const mask = b.kind === 'cpu' ? b.m.food : new Float32Array(b.w * b.h)
    mask.fill(0)
    const r = Math.max(2, Math.round(b.w / 190))
    for (const [fx, fy] of food.current) paintFood(mask, b.w, b.h, fx * b.w, fy * b.h, r)
    b.setFood(mask)
    drawOverlay()
  }

  function drawOverlay() {
    const o = overlayRef.current
    if (!o) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const W = o.clientWidth
    const H = o.clientHeight
    o.width = W * dpr
    o.height = H * dpr
    const ctx = o.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    ctx.strokeStyle = 'rgba(143,199,255,0.9)'
    ctx.lineWidth = 1.5
    for (const [fx, fy] of food.current) {
      ctx.beginPath()
      ctx.arc(fx * W, fy * H, 6, 0, 2 * Math.PI)
      ctx.stroke()
    }
  }

  // Build the simulation (GPU if we can) the first time it scrolls into view.
  useEffect(() => {
    if (!visible || be.current) return
    let cancelled = false
    ;(async () => {
      setStatus('loading')
      const found = forceCpu.current ? { reason: null } : await loadGpu()
      const canvas = canvasRef.current
      if (cancelled || !canvas) return
      const W = canvas.clientWidth
      canvas.style.height = `${Math.round((W * 9) / 16)}px`
      if (overlayRef.current) overlayRef.current.style.height = canvas.style.height
      if (preset === 'food' && food.current.length === 0) food.current = CITIES.slice()
      let b = null
      if (found.gpu && !forceCpu.current) {
        try {
          const dpr = Math.min(window.devicePixelRatio || 1, 2)
          canvas.width = Math.round(W * dpr)
          canvas.height = Math.round(((W * 9) / 16) * dpr)
          b = await found.gpu.createGpuMould(canvas, {
            ...cfg.gpu,
            n: nChoice,
            maxN: 1000000,
            start,
            onLost: (msg) => toCpu(msg),
          })
        } catch (e) {
          console.warn('GPU slime mould failed, using the CPU:', e)
          forceCpu.current = true
          setCpuWhy(cpuReason(String(e.message || e)))
          setCanvasKey((k) => k + 1) // a canvas that tried WebGPU can't do 2D
          return
        }
      } else {
        if (found.reason) setCpuWhy(cpuReason(found.reason))
        const n = cfg.cpu.n
        setNChoice(n)
        b = createCpu(canvas, cfg.cpu, start, n)
      }
      if (cancelled) return b.destroy()
      be.current = b
      setKind(b.kind)
      applyFood()
      setStatus('ready')
    })()
    return () => {
      cancelled = true
    }
  }, [visible, canvasKey])

  const toCpu = (msg) => {
    if (forceCpu.current) return
    forceCpu.current = true
    setCpuWhy(cpuReason(msg))
    be.current = null
    setCanvasKey((k) => k + 1)
  }

  useEffect(
    () => () => {
      if (be.current) be.current.destroy()
      be.current = null
    },
    [],
  )

  useAnimation(visible && status === 'ready', () => {
    const b = be.current
    if (!b) return
    const t0 = performance.now()
    b.setExposure(exposureFor(b.n, b.w, b.h, p) * (preset === 'agents' ? 2.5 : 1))
    if (playing) {
      b.step(p, preset === 'agents' ? 1 : 2)
      steps.current += preset === 'agents' ? 1 : 2
    } else b.step(p, 0)
    b.render()
    if (preset === 'agents') drawAgents(b)
    ms.current = ms.current * 0.9 + (performance.now() - t0) * 0.1
    if (Math.random() < 0.08) setStats({ ms: ms.current, steps: steps.current })
  })

  // the agents preset: draw every agent and its three sensors on top
  function drawAgents(b) {
    const o = overlayRef.current
    if (!o) return
    const W = o.clientWidth
    const H = o.clientHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (o.width !== Math.round(W * dpr)) {
      o.width = Math.round(W * dpr)
      o.height = Math.round(H * dpr)
    }
    const ctx = o.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const sx = W / b.w
    const sy = H / b.h
    const a = b.m.agents
    const SA = (p.sensorAngle * Math.PI) / 180
    ctx.strokeStyle = 'rgba(143,199,255,0.35)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 0; i < Math.min(b.n, 120); i++) {
      const x = a[3 * i]
      const y = a[3 * i + 1]
      const t = a[3 * i + 2]
      for (const d of [-SA, 0, SA]) {
        ctx.moveTo(x * sx, y * sy)
        ctx.lineTo((x + Math.cos(t + d) * p.sensorDist) * sx, (y + Math.sin(t + d) * p.sensorDist) * sy)
      }
    }
    ctx.stroke()
    ctx.fillStyle = '#fff'
    for (let i = 0; i < b.n; i++) ctx.fillRect(a[3 * i] * sx - 1.5, a[3 * i + 1] * sy - 1.5, 3, 3)
  }

  const restart = (s = start, n = nChoice) => {
    const b = be.current
    if (!b) return
    b.reset(s, (Math.random() * 1e9) | 0, n)
    steps.current = 0
  }

  const onClick = (e) => {
    if (preset !== 'food') return
    const r = e.currentTarget.getBoundingClientRect()
    food.current.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height])
    applyFood()
  }

  const controls = (
    <>
      <Button onClick={() => setPlaying(!playing)} active={playing}>
        {playing ? 'Pause' : 'Play'}
      </Button>
      <Button onClick={() => restart()}>Restart</Button>
      {preset === 'network' && (
        <Select
          label="Pattern"
          value={pattern}
          options={PATTERN_OPTIONS}
          onChange={(v) => {
            setPattern(v)
            setP({ ...PRESETS[v] })
          }}
        />
      )}
      {preset !== 'food' && (
        <Select
          label="Start"
          value={start}
          options={[['random', 'Scattered'], ['disk', 'Disk, facing out'], ['ring', 'Ring, facing in']]}
          onChange={(v) => {
            setStart(v)
            restart(v)
          }}
        />
      )}
      {preset === 'agents' && (
        <Slider
          label="Agents"
          value={nChoice}
          min={1}
          max={2000}
          step={1}
          format={(v) => v.toLocaleString()}
          onChange={(v) => {
            setNChoice(v)
            restart(start, v)
          }}
        />
      )}
      {kind === 'gpu' && preset === 'network' && (
        <Select
          label="Agents"
          value={String(nChoice)}
          options={[['100000', '100,000'], ['250000', '250,000'], ['500000', '500,000'], ['1000000', '1,000,000']]}
          onChange={(v) => {
            setNChoice(+v)
            restart(start, +v)
          }}
        />
      )}
      {preset === 'food' && (
        <Button
          onClick={() => {
            food.current = []
            applyFood()
          }}
        >
          Clear food
        </Button>
      )}
      <Slider label="Sensor angle" value={p.sensorAngle} min={5} max={90} step={0.5} format={(v) => `${v}°`} onChange={set('sensorAngle')} />
      <Slider label="Sensor distance" value={p.sensorDist} min={1} max={40} step={0.5} format={(v) => `${v} px`} onChange={set('sensorDist')} />
      <Slider label="Turn angle" value={p.turnAngle} min={5} max={90} step={0.5} format={(v) => `${v}°`} onChange={set('turnAngle')} />
      <Slider label="Decay" value={p.decay} min={0.01} max={0.4} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={set('decay')} />
      <Readout
        items={[
          ['agents', (be.current?.n ?? nChoice).toLocaleString()],
          ['grid', be.current ? `${be.current.w}×${be.current.h}` : '-'],
          ['on', kind === 'gpu' ? 'GPU' : kind === 'cpu' ? 'CPU' : '-'],
          ['frame', `${stats.ms.toFixed(1)} ms`],
        ]}
      />
    </>
  )

  return (
    <SimFrame frameRef={frameRef} title={title} caption={caption} controls={controls}>
      <div className="galaxy-wrap" onClick={onClick} style={{ cursor: preset === 'food' ? 'crosshair' : undefined }}>
        <canvas key={canvasKey} ref={canvasRef} className="sim-canvas mould-canvas" />
        <canvas ref={overlayRef} className="sim-overlay" />
        {status !== 'ready' && <div className="sim-loading">{status === 'loading' ? 'Growing the mould…' : 'Scroll here to start'}</div>}
      </div>
      {kind === 'cpu' && preset !== 'agents' && (
        <p className="sim-why">
          <strong>Running on your CPU: </strong>
          {cpuWhy ?? 'WebGPU is not available here.'} On the CPU this is {cfg.cpu.n.toLocaleString()} agents on a {cfg.cpu.w}×{cfg.cpu.h} grid instead of {cfg.gpu.n.toLocaleString()} on {cfg.gpu.w}×{cfg.gpu.h}, so the network is coarser.
        </p>
      )}
    </SimFrame>
  )
}
