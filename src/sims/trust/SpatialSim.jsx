import { useEffect, useRef, useState } from 'react'
import { createGrid, stepGrid, cooperatorShare } from './spatial.js'
import { rng } from './game.js'
import LineChart from '../../components/LineChart.jsx'
import { SimFrame, Slider, Button, Select, Readout, useVisible, useAnimation, fmt } from '../../components/ui.jsx'
import './trust.css'

// Nowak & May's spatial game: players with no memory on a grid, playing
// their neighbours and copying the most successful one nearby.

const N = 99
// colour by what a cell was last generation and what it is now
const COL = {
  stayC: [143, 199, 255], // cooperator, still cooperating
  stayD: [255, 122, 107], // defector, still defecting
  newC: [155, 232, 155], // defector that switched to cooperating
  newD: [255, 210, 122], // cooperator that switched to defecting
}

function seedGrid(g, start, seed) {
  const r = rng(seed)
  if (start === 'one') {
    g.cells.fill(1)
    g.cells[((N - 1) / 2) * N + (N - 1) / 2] = 0
  } else {
    const p = start === 'half' ? 0.5 : 0.1
    for (let i = 0; i < g.cells.length; i++) g.cells[i] = r() < p ? 0 : 1
  }
  g.prev.set(g.cells)
}

export default function SpatialSim({ b: b0 = 1.65, start: s0 = 'random', title = 'Trust with no memory at all', caption }) {
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  const canvasRef = useRef(null)
  const [b, setB] = useState(b0)
  const [start, setStart] = useState(s0)
  const [running, setRunning] = useState(true)
  const [, setTick] = useState(0)
  const sim = useRef(null)
  const seed = useRef(1)

  const restart = (st = start) => {
    const g = createGrid(N, N)
    seedGrid(g, st, seed.current++)
    sim.current = { g, gen: 0, acc: 0, share: [[0, cooperatorShare(g)]] }
    draw()
    setTick((t) => t + 1)
  }

  const draw = () => {
    const c = canvasRef.current
    if (!c || !sim.current) return
    const ctx = c.getContext('2d')
    const img = ctx.createImageData(N, N)
    const { cells, prev } = sim.current.g
    for (let i = 0; i < cells.length; i++) {
      const col = cells[i] ? (prev[i] ? COL.stayC : COL.newC) : prev[i] ? COL.newD : COL.stayD
      img.data[4 * i] = col[0]
      img.data[4 * i + 1] = col[1]
      img.data[4 * i + 2] = col[2]
      img.data[4 * i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }

  useEffect(() => restart(), [])

  const advance = () => {
    const s = sim.current
    stepGrid(s.g, b)
    s.gen++
    if (s.share.length < 2000) s.share.push([s.gen, cooperatorShare(s.g)])
  }

  useAnimation(visible && running, (dt) => {
    const s = sim.current
    if (!s) return
    s.acc += dt
    if (s.acc < 0.12) return
    s.acc = 0
    advance()
    draw()
    setTick((t) => t + 1)
  })

  // click or drag on the grid to drop in defectors
  const paint = (e) => {
    if (e.type === 'pointermove' && e.buttons !== 1) return
    const c = canvasRef.current
    const rect = c.getBoundingClientRect()
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * N)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * N)
    if (x < 0 || y < 0 || x >= N || y >= N) return
    const g = sim.current.g
    g.cells[y * N + x] = 0
    g.prev[y * N + x] = 0
    draw()
  }

  const s = sim.current
  const share = s ? s.share[s.share.length - 1][1] : 1
  return (
    <SimFrame
      frameRef={frameRef}
      title={title}
      controls={
        <>
          <Slider label="Temptation b" value={b} min={1} max={2.5} step={0.01} format={(v) => v.toFixed(2)} onChange={setB} />
          <Select
            label="Start with"
            value={start}
            options={[
              ['random', 'Cooperators, 10% defectors'],
              ['half', 'Half and half'],
              ['one', 'One defector in the middle'],
            ]}
            onChange={(v) => {
              setStart(v)
              restart(v)
            }}
          />
          <Button onClick={() => setRunning(!running)} active={running}>{running ? 'Pause' : 'Play'}</Button>
          <Button
            onClick={() => {
              advance()
              draw()
              setTick((t) => t + 1)
            }}
          >
            Step
          </Button>
          <Button onClick={() => restart()}>Restart</Button>
          <Readout items={[['generation', s ? s.gen : 0], ['cooperators', `${fmt(100 * share, 1)}%`]]} />
        </>
      }
      caption={caption}
    >
      <div>
        <canvas ref={canvasRef} width={N} height={N} className="pd-grid-canvas" onPointerDown={paint} onPointerMove={paint} aria-label="grid of cooperators and defectors" />
        <div className="pd-grid-side">
          <div className="pd-key">
            <span><i style={{ background: 'rgb(143,199,255)' }} />cooperator</span>
            <span><i style={{ background: 'rgb(255,122,107)' }} />defector</span>
            <span><i style={{ background: 'rgb(155,232,155)' }} />just became a cooperator</span>
            <span><i style={{ background: 'rgb(255,210,122)' }} />just became a defector</span>
          </div>
          <LineChart
            series={[
              { name: 'cooperators', color: '#8fc7ff', points: s ? s.share : [[0, 1]] },
              { name: '31.8%', color: 'rgba(255,255,255,0.35)', dashed: true, width: 1, points: [[0, 0.318], [Math.max(50, s ? s.gen : 0), 0.318]] },
            ]}
            xLabel="generation"
            yLabel="share cooperating"
            yDomain={[0, 1]}
            xDomain={[0, Math.max(50, s ? s.gen : 0)]}
            height={160}
          />
        </div>
      </div>
    </SimFrame>
  )
}
