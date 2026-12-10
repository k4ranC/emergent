import { useEffect, useRef, useState } from 'react'
import { buildScene, measureCurve, TAG_COLOR } from './galaxy/scene.js'
import { eilersCurve, MYR } from './galaxy/model.js'
import { createCpuBackend } from './galaxy/cpuBackend.js'
import LineChart from '../../components/LineChart.jsx'
import { SimFrame, Slider, Button, Select, Readout, useVisible, useAnimation, useReducedMotion, fmt } from '../../components/ui.jsx'

// Every galaxy-scale simulator in the article. `preset` picks the set-up
// and the controls; the physics underneath is the same everywhere.

const PRESETS = {
  hook: { gpuN: 60000, cpuN: 12000, viewKpc: 60, steps: 2, label: 'A Milky Way built from what we can see' },
  darkmatter: { gpuN: 60000, cpuN: 12000, viewKpc: 60, steps: 2, curve: true },
  spiral: { gpuN: 150000, cpuN: 16000, viewKpc: 50, steps: 2 },
  million: { gpuN: 1000000, cpuN: 20000, viewKpc: 50, steps: 2, grid: 128 },
  andromeda: { gpuN: 150000, cpuN: 16000, viewKpc: 330, steps: 3 },
  paint: { gpuN: 250000, cpuN: 16000, viewKpc: 50, steps: 2 },
}

let gpuModule = null
// Returns { gpu } when WebGPU works here, or { reason } saying why not.
async function loadGpu() {
  if (typeof window !== 'undefined' && window.isSecureContext === false) return { reason: 'insecure' }
  if (typeof navigator === 'undefined' || !navigator.gpu) return { reason: 'no-api' }
  if (!gpuModule) gpuModule = await import('./galaxy/gpu.js')
  const probe = await gpuModule.probeGpu()
  return probe.ok ? { gpu: gpuModule } : { reason: probe.reason }
}

// A plain-language reason the reader is on the CPU, and what they can do.
function cpuReason(reason, detail) {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const firefox = /Firefox\//.test(ua)
  const safari = /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS/.test(ua)
  const chromium = /Chrome|Chromium|Edg/.test(ua)
  const linux = /Linux/.test(ua) && !/Android/.test(ua)
  const android = /Android/.test(ua)
  if (reason === 'insecure') return 'WebGPU only runs on https pages, so this one is on the CPU.'
  if (reason === 'no-api') {
    if (firefox) return linux || android
      ? "Firefox doesn't have WebGPU on Linux or Android yet. Open this page in Chrome or Edge to run it on your GPU."
      : 'This Firefox has no WebGPU. Firefox 141+ on Windows and 147+ on Apple-silicon Macs have it, so update Firefox or use Chrome or Edge.'
    if (safari) return 'Safari has WebGPU from Safari 26 (macOS / iOS 26). Update, or use Chrome, to run this on your GPU.'
    if (chromium && linux) return 'Chrome on Linux only turns WebGPU on for some GPUs. You can switch it on at chrome://flags/#enable-unsafe-webgpu and restart.'
    return "This browser doesn't support WebGPU. A recent Chrome, Edge or Safari 26 will run it on your GPU."
  }
  if (reason === 'no-adapter') {
    return chromium
      ? "Your browser has WebGPU but wouldn't hand this page a GPU. Usually that means graphics acceleration is off (Settings → System → \"Use graphics acceleration when available\", then relaunch) or your graphics driver is blocked: chrome://gpu shows which. Updating the graphics driver often fixes it."
      : "Your browser has WebGPU but wouldn't hand this page a GPU. Check that hardware acceleration is on and your graphics driver is up to date."
  }
  if (reason === 'limits') return "Your GPU has WebGPU but is too limited for this solver (it needs 3 storage buffers and 256-thread workgroups)."
  return `The GPU started but failed${detail ? ` (${detail})` : ''}, so this is running on the CPU instead.`
}

export default function GalaxySim({ preset = 'spiral', title, caption }) {
  const cfg = PRESETS[preset]
  const frameRef = useRef(null)
  const canvasRef = useRef(null)
  const visible = useVisible(frameRef, '200px')
  const reduced = useReducedMotion()
  const [backend, setBackend] = useState(null)
  const [cpuWhy, setCpuWhy] = useState(null)
  const [canvasKey, setCanvasKey] = useState(0)
  const forceCpu = useRef(false)
  const mounted = useRef(true)
  const [status, setStatus] = useState('waiting')
  const [playing, setPlaying] = useState(true)
  const [paint, setPaint] = useState(preset !== 'paint')
  const [tilt, setTilt] = useState(0)
  const [zoomF, setZoomF] = useState(1)
  const [halo, setHalo] = useState(preset === 'hook' || preset === 'darkmatter' ? 0 : 1)
  const [diskFraction, setDiskFraction] = useState(1.3)
  const [vTan, setVTan] = useState(30)
  const [spin, setSpin] = useState('prograde')
  const [nChoice, setNChoice] = useState(cfg.gpuN)
  const [info, setInfo] = useState({})
  const [curve, setCurve] = useState([])
  const [version, setVersion] = useState(0) // bump to rebuild the scene
  const be = useRef(null)
  const frame = useRef(0)
  const stepMs = useRef(0)

  // Create (or rebuild) the simulation the first time it scrolls into view.
  useEffect(() => {
    if (!visible && !be.current) return
    let cancelled = false
    ;(async () => {
      if (be.current && be.current.version === version) return
      setStatus('loading')
      const found = await loadGpu()
      const gpu = found.gpu
      const why = found.reason ? cpuReason(found.reason) : null
      const canvas = canvasRef.current
      if (cancelled || !canvas) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const W = canvas.clientWidth
      const H = Math.round(W * (preset === 'andromeda' ? 0.62 : 0.66))
      canvas.style.height = `${H}px`
      const useGpu = gpu && !forceCpu.current
      canvas.width = Math.round(W * (useGpu ? dpr : 1))
      canvas.height = Math.round(H * (useGpu ? dpr : 1))
      const n = useGpu ? (preset === 'million' ? nChoice : cfg.gpuN) : cfg.cpuN
      const scene = buildScene(preset === 'paint' || preset === 'million' ? 'spiral' : preset, {
        n,
        cpu: !useGpu,
        grid: useGpu ? cfg.grid : undefined,
        haloFraction: halo,
        diskFraction: preset === 'spiral' ? diskFraction : preset === 'hook' || preset === 'darkmatter' ? 1 : 1.3,
        Q: preset === 'hook' || preset === 'darkmatter' ? 1.3 : 1.0,
        vTan,
        spin,
      })
      if (be.current) be.current.destroy()
      be.current = null
      // If the GPU fails to start, or dies later, rebuild on the CPU. A canvas
      // that has had a WebGPU context can't switch to 2D, so it is remounted.
      const toCpu = (msg) => {
        if (!mounted.current || forceCpu.current) return
        forceCpu.current = true
        setCpuWhy(cpuReason('failed', msg))
        setCanvasKey((k) => k + 1)
        setVersion((x) => x + 1)
      }
      let b
      try {
        b = useGpu ? await gpu.createGpuSolver(scene, canvas, { onLost: toCpu }) : createCpuBackend(scene, canvas)
      } catch (e) {
        console.warn('WebGPU failed, using the CPU', e)
        if (!cancelled) toCpu(e?.message)
        return
      }
      if (cancelled) {
        b.destroy()
        return
      }
      b.version = version
      be.current = b
      setBackend({ kind: b.kind, n })
      if (b.kind === 'cpu' && why) setCpuWhy(why)
      setCurve([])
      setStatus('ready')
    })()
    return () => {
      cancelled = true
    }
  }, [visible, version]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      be.current?.destroy()
    }
  }, [])
  useEffect(() => {
    if (reduced) setPlaying(false)
  }, [reduced])

  // Live controls that don't need a rebuild
  useEffect(() => {
    if (be.current) be.current.scene.potentials[0].haloFrac = halo
  }, [halo, backend])

  const view = () => {
    const c = canvasRef.current
    return {
      cx: 0,
      cy: 0,
      zoom: (c.width / cfg.viewKpc) * zoomF,
      tilt,
      paint,
      // Each star's brightness is set so the whole galaxy looks right at the
      // default zoom. Zooming in by f spreads the same stars over f² more
      // screen area, so without this the picture got dimmer the closer you
      // looked. Sprites grow a little with zoom so single stars stay visible,
      // and brightness scales by f² / size² to keep the surface brightness
      // the same, capped so a lone star never blows out to white.
      ...(() => {
        const size = Math.min(2.4, Math.max(1, Math.pow(zoomF, 0.4)))
        const gpu = be.current.kind === 'gpu'
        const base = (gpu ? 6000 : 2000) / be.current.scene.n
        return { size, bright: Math.min(gpu ? 0.35 : 1, (base * zoomF * zoomF) / (size * size)) }
      })(),
      exposure: 3,
    }
  }

  useAnimation(visible && status === 'ready', () => {
    const b = be.current
    if (!b) return
    if (playing) {
      const t0 = performance.now()
      b.step(cfg.steps)
      stepMs.current = 0.9 * stepMs.current + (0.1 * (performance.now() - t0)) / cfg.steps
    }
    b.render(view())
    frame.current++
    if (frame.current % 15 === 0) {
      setInfo({ t: b.scene.time / MYR, ms: stepMs.current })
    }
    if (cfg.curve && frame.current % 30 === 0) {
      b.readback(20000).then((r) => {
        if (r) setCurve(measureCurve(r.pos, r.vel, r.count))
      })
    }
  })

  // Paint a patch of stars red to follow them.
  const tagPatch = async () => {
    const b = be.current
    if (!b) return
    const r = await b.readback()
    if (!r) return
    const col = b.scene.color.slice()
    for (let i = 0; i < r.count; i++) {
      const x = r.pos[2 * i]
      const y = r.pos[2 * i + 1]
      const R = Math.hypot(x, y)
      const a = Math.atan2(y, x)
      if (R > 5 && R < 9 && Math.abs(a) < 0.25) col[i] = TAG_COLOR
    }
    b.setColors(col)
    setPaint(true)
  }

  const rebuild = () => setVersion((v) => v + 1)

  const controls = []
  controls.push(
    <Button key="play" active={playing} onClick={() => setPlaying(!playing)}>
      {playing ? 'Pause' : 'Play'}
    </Button>,
    <Button key="reset" onClick={rebuild}>Restart</Button>,
  )
  if (preset === 'hook') {
    controls.push(
      <Button key="dm" active={halo > 0} onClick={() => setHalo(halo > 0 ? 0 : 1)}>
        {halo > 0 ? 'Remove the missing mass' : 'Add the missing mass'}
      </Button>,
    )
  }
  if (preset === 'darkmatter') {
    controls.push(
      <Slider key="halo" label="Dark matter halo" value={halo} min={0} max={1.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setHalo} />,
    )
  }
  if (preset === 'spiral') {
    controls.push(
      <Slider key="disk" label="Disk mass (restarts)" value={diskFraction} min={0.5} max={1.8} step={0.1} format={(v) => `${(5 * v).toFixed(1)}×10¹⁰ M☉`} onChange={(v) => { setDiskFraction(v); }} />,
      <Button key="apply" onClick={rebuild}>Apply</Button>,
      <Button key="tag" onClick={tagPatch}>Paint a patch red</Button>,
    )
  }
  if (preset === 'million' && backend?.kind === 'gpu') {
    controls.push(
      <Select
        key="n"
        label="Stars"
        value={String(nChoice)}
        options={[[100000, '100,000'], [250000, '250,000'], [500000, '500,000'], [1000000, '1,000,000']].map(([v, l]) => [String(v), l])}
        onChange={(v) => { setNChoice(+v); setVersion((x) => x + 1) }}
      />,
    )
  }
  if (preset === 'andromeda') {
    controls.push(
      <Slider key="vt" label="Andromeda's sideways speed (restarts)" value={vTan} min={0} max={120} step={5} format={(v) => `${v} km/s`} onChange={setVTan} />,
      <Select key="spin" label="Andromeda spins" value={spin} options={[['prograde', 'with the orbit'], ['retrograde', 'against the orbit']]} onChange={setSpin} />,
      <Button key="apply" onClick={rebuild}>Apply</Button>,
    )
  }
  controls.push(
    <Button key="paint" active={paint} onClick={() => setPaint(!paint)}>
      {paint ? 'Paint on' : 'Paint off'}
    </Button>,
    <Slider key="tilt" label="Tilt" value={tilt} min={0} max={1.3} step={0.05} format={(v) => `${Math.round((v * 180) / Math.PI)}°`} onChange={setTilt} />,
    <Button key="zin" onClick={() => setZoomF(zoomF * 1.4)}>Zoom +</Button>,
    <Button key="zout" onClick={() => setZoomF(zoomF / 1.4)}>Zoom −</Button>,
    <Readout
      key="ro"
      items={[
        ['time', info.t !== undefined ? `${fmt(info.t, 0)} Myr` : '-'],
        ['stars', backend ? backend.n.toLocaleString() : '-'],
        ['running on', backend ? (backend.kind === 'gpu' ? 'GPU (WebGPU)' : 'CPU') : '-'],
        ['ms / step', fmt(info.ms, 1)],
      ]}
    />,
  )

  let chart = null
  if (cfg.curve) {
    const sc = be.current?.scene
    const model = sc?.curve ?? []
    chart = (
      <LineChart
        series={[
          { name: 'Measured (Eilers et al. 2019)', color: '#ffffff', points: Array.from({ length: 21 }, (_, i) => [5 + i, eilersCurve(5 + i)]), dashed: true },
          { name: 'Stars in the simulation', color: '#8fc7ff', points: curve.map((p) => [p.r, p.v]), dots: true },
          { name: `Gravity from visible matter + ${Math.round(halo * 100)}% halo`, color: '#ffd27a', points: model.filter((p) => p.r < 22).map((p) => [p.r, Math.sqrt(p.disk ** 2 + p.bulge ** 2 + halo * p.halo ** 2)]) },
        ]}
        xLabel="distance from the centre (kpc)"
        yLabel="orbital speed (km/s)"
        xDomain={[0, 22]}
        yDomain={[0, 320]}
        height={230}
      />
    )
  }

  return (
    <SimFrame frameRef={frameRef} title={title} controls={controls} caption={caption}>
      <div className="galaxy-wrap">
        <canvas key={canvasKey} ref={canvasRef} className="sim-canvas" />
        {status !== 'ready' && <div className="sim-loading">{status === 'loading' ? 'Building the galaxy…' : 'Scroll here to start'}</div>}
        {reduced && !playing && <div className="sim-note">Animation is paused because your system asks for reduced motion. Press Play to run it anyway.</div>}
      </div>
      {backend?.kind === 'cpu' && (
        <p className="sim-why">
          <strong>Running on your CPU: </strong>
          {cpuWhy ?? 'WebGPU is not available here.'}
          {['spiral', 'paint', 'million', 'andromeda'].includes(preset) && ' On the CPU this is a smaller, coarser galaxy, so the spiral arms are much fainter than on a GPU.'}
        </p>
      )}
      {chart}
    </SimFrame>
  )
}
