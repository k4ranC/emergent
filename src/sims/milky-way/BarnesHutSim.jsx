import { useRef, useState, useEffect } from 'react'
import { createBodies, rng, gaussian } from './engine/bodies.js'
import { directAccel } from './engine/forces.js'
import { createTree, treeAccel } from './engine/barnesHut.js'
import { leapfrogStep } from './engine/integrators.js'
import LineChart from '../../components/LineChart.jsx'
import { SimFrame, Slider, Button, Readout, useVisible, useAnimation, useCanvasSize, fmt } from '../../components/ui.jsx'

// Break 3: too slow. A Barnes-Hut quadtree you can watch, and a benchmark
// that times direct summation against the tree on your own machine.

const EPS = 0.02

function clusters(n, seed = 9) {
  const r = rng(seed)
  const b = createBodies(n)
  const centres = [[-0.6, 0.1, 0.35], [0.5, -0.25, 0.3], [0.15, 0.5, 0.2]]
  for (let i = 0; i < n; i++) {
    const c = centres[i % 3]
    const R = c[2] * Math.sqrt(1 / Math.pow(r() * 0.98 + 0.01, 2 / 3) - 1) * 0.3 // Plummer-like
    const a = 2 * Math.PI * r()
    b.x[i] = c[0] + R * Math.cos(a)
    b.y[i] = c[1] + R * Math.sin(a)
    b.vx[i] = 0.15 * gaussian(r) + (i % 3 === 0 ? 0.25 : -0.12)
    b.vy[i] = 0.15 * gaussian(r) + (i % 3 === 1 ? 0.2 : -0.1)
    b.m[i] = 1 / n
  }
  return b
}

function forceError(b, tree, theta) {
  // compare tree forces with exact ones on a sample of 64 stars
  const sample = 64
  const step = Math.max(1, Math.floor(b.n / sample))
  treeAccel(tree, b, 1, EPS, theta)
  let err = 0
  let mag = 0
  for (let i = 0; i < b.n; i += step) {
    let ax = 0
    let ay = 0
    for (let j = 0; j < b.n; j++) {
      if (j === i) continue
      const dx = b.x[j] - b.x[i]
      const dy = b.y[j] - b.y[i]
      const r2 = dx * dx + dy * dy + EPS * EPS
      const f = b.m[j] / (r2 * Math.sqrt(r2))
      ax += f * dx
      ay += f * dy
    }
    err += Math.hypot(b.ax[i] - ax, b.ay[i] - ay)
    mag += Math.hypot(ax, ay)
  }
  return err / mag
}

export default function BarnesHutSim() {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const [canvasRef, size] = useCanvasSize(16 / 9)
  const [n, setN] = useState(3000)
  const [theta, setTheta] = useState(0.5)
  const [showTree, setShowTree] = useState(true)
  const [stats, setStats] = useState({})
  const [bench, setBench] = useState(null)
  const [benchRunning, setBenchRunning] = useState(false)
  const sim = useRef(null)
  const tree = useRef(createTree())
  const frames = useRef(0)

  useEffect(() => {
    sim.current = clusters(n)
  }, [n])

  useAnimation(visible && !benchRunning, () => {
    const b = sim.current
    const c = canvasRef.current
    if (!b || !c) return
    const t0 = performance.now()
    let inter = 0
    leapfrogStep(b, 0.004, (s) => {
      inter = treeAccel(tree.current, s, 1, EPS, theta)
    })
    const ms = performance.now() - t0
    const t = tree.current
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, w, h)
    const sc = h / 2.4
    const X = (x) => w / 2 + x * sc
    const Y = (y) => h / 2 - y * sc
    if (showTree) {
      ctx.strokeStyle = 'rgba(120,170,255,0.22)'
      ctx.lineWidth = 1
      for (let k = 0; k < t.count; k++) {
        const hs = t.half[k] * sc
        if (hs < 1.5) continue
        ctx.strokeRect(X(t.cx[k]) - hs, Y(t.cy[k]) - hs, 2 * hs, 2 * hs)
      }
    }
    ctx.fillStyle = 'rgba(255,230,180,0.9)'
    for (let i = 0; i < b.n; i++) ctx.fillRect(X(b.x[i]) - 0.8, Y(b.y[i]) - 0.8, 1.6, 1.6)
    if (frames.current++ % 20 === 0) {
      const err = forceError(b, tree.current, theta)
      setStats({ ms, inter, direct: (b.n * (b.n - 1)) / 2, cells: t.count, err })
    }
  })

  const runBenchmark = async () => {
    setBenchRunning(true)
    const sizes = [500, 1000, 2000, 4000, 8000, 16000]
    const out = { direct: [], tree: [] }
    for (const N of sizes) {
      await new Promise((r) => setTimeout(r, 30))
      const b = clusters(N, 2)
      const time = (f) => {
        const t0 = performance.now()
        let reps = 0
        do {
          f()
          reps++
        } while (performance.now() - t0 < 150 && reps < 20)
        return (performance.now() - t0) / reps
      }
      out.tree.push([N, time(() => treeAccel(tree.current, b, 1, EPS, 0.5))])
      if (N <= 16000) out.direct.push([N, time(() => directAccel(b, 1, EPS))])
      setBench({ ...out })
    }
    setBenchRunning(false)
  }

  return (
    <SimFrame
      frameRef={frameRef}
      title="Break 3: too slow"
      controls={
        <>
          <Slider label="Stars" value={n} min={500} max={20000} step={500} format={(v) => v.toLocaleString()} onChange={setN} />
          <Slider label="Opening angle θ" value={theta} min={0} max={1.5} step={0.05} format={(v) => v.toFixed(2)} onChange={setTheta} />
          <Button active={showTree} onClick={() => setShowTree(!showTree)}>Show tree</Button>
          <Button onClick={runBenchmark}>{benchRunning ? 'Timing…' : 'Time it on my computer'}</Button>
          <Readout
            items={[
              ['interactions / step', stats.inter ? Math.round(stats.inter).toLocaleString() : '-'],
              ['direct would need', stats.direct ? Math.round(stats.direct).toLocaleString() : '-'],
              ['force error', stats.err !== undefined ? `${fmt(100 * stats.err, 2)}%` : '-'],
              ['ms / step', fmt(stats.ms, 1)],
            ]}
          />
        </>
      }
      caption="Each blue square is a cell of the tree. A star only opens a cell when size / distance > θ; otherwise the whole cell pulls like one star at its centre of mass. θ = 0 is exact (and slow); around 0.5 the error stays below about 1%."
    >
      <canvas ref={canvasRef} className="sim-canvas" />
      {bench && (
        <LineChart
          series={[
            { name: 'Direct sum, O(N²)', color: '#ff7a6b', points: bench.direct, dots: true },
            { name: 'Barnes-Hut θ=0.5, O(N log N)', color: '#8fc7ff', points: bench.tree, dots: true },
          ]}
          xLabel="number of stars"
          yLabel="ms per force calculation"
          logX
          logY
          height={220}
          note="measured just now in your browser, one CPU thread"
        />
      )}
    </SimFrame>
  )
}
