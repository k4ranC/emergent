import { useEffect, useRef, useState } from 'react'
import { createGrid, step, parseRule, place, randomFill, clearGrid, population, neighbours, transform, RULES } from './life.js'
import { PATTERNS, NOT_GATE } from './patterns.js'
import { SimFrame, Slider, Button, Select, Readout, useVisible, useAnimation, useCanvasSize } from '../../components/ui.jsx'

// Every Game of Life board in the article. `preset` picks the board size,
// the starting pattern and which controls show; the engine is the same.
//
//   explain     small board, neighbour counts and next generation shown
//   playground  draw your own, or drop in a classic pattern
//   bug         two boards side by side: correct update vs updating in place
//   gate        a NOT gate built from two glider guns
//   rules       other life-like rules (B/S notation)

const PRESETS = {
  explain: { w: 24, h: 13, speed: 2, start: 'explain', playing: false },
  playground: { w: 160, h: 90, speed: 15, start: 'gosper' },
  bug: { w: 56, h: 34, speed: 8, start: 'bug', boards: 2 },
  gate: { w: NOT_GATE.w, h: NOT_GATE.h, speed: 30, start: 'gate' },
  rules: { w: 200, h: 112, speed: 20, start: 'soup', rule: 'B36/S23' },
}

const PATTERN_OPTIONS = [
  ['gosper', 'Gosper glider gun'],
  ['glider', 'Glider'],
  ['lwss', 'Lightweight spaceship'],
  ['pulsar', 'Pulsar (period 3)'],
  ['pentadecathlon', 'Pentadecathlon (period 15)'],
  ['rpentomino', 'R-pentomino (5 cells, 1,103 generations)'],
  ['acorn', 'Acorn (7 cells, 5,206 generations)'],
  ['diehard', 'Diehard (vanishes after 130)'],
  ['soup', 'Random soup'],
  ['empty', 'Empty board'],
]

const RULE_OPTIONS = [
  ['B3/S23', 'Conway: B3/S23'],
  ['B36/S23', 'HighLife: B36/S23'],
  ['B2/S', 'Seeds: B2/S'],
  ['B3678/S34678', 'Day & Night: B3678/S34678'],
  ['B3/S12345', 'Maze: B3/S12345'],
  ['B3/S012345678', 'Life without death: B3/S012345678'],
  ['custom', 'Custom…'],
]

const CONWAY = parseRule(RULES.conway)

function center(g, p, dx = 0, dy = 0) {
  place(g, p, Math.floor((g.w - p.w) / 2) + dx, Math.floor((g.h - p.h) / 2) + dy)
}

function setup(g, start, seed = Math.random) {
  clearGrid(g)
  if (start === 'empty') return
  if (start === 'soup') return randomFill(g, 0.3, seed)
  if (start === 'explain') {
    place(g, PATTERNS.blinker, 3, 6)
    place(g, PATTERNS.block, 9, 5)
    place(g, PATTERNS.glider, 15, 3)
    return
  }
  if (start === 'bug') {
    // a glider, a blinker and a toad: things every correct Life must handle
    place(g, PATTERNS.glider, 4, 4)
    place(g, PATTERNS.blinker, 30, 8)
    place(g, PATTERNS.toad, 40, 20)
    place(g, PATTERNS.lwss, 6, 24)
    return
  }
  if (start === 'gate') {
    for (const part of NOT_GATE.parts) place(g, transform(PATTERNS[part.pattern], part), part.x, part.y)
    return
  }
  if (start === 'gosper') return place(g, PATTERNS.gosper, 4, 4)
  if (start === 'glider') return center(g, PATTERNS.glider)
  if (start === 'replicator') return center(g, PATTERNS.replicator)
  center(g, PATTERNS[start])
}

// Colour for a live cell by age: newborn cells are warm white and cool to
// blue as they settle. Dead cells leave a fading ghost.
const AGE_LUT = (() => {
  const lut = new Uint8Array(256 * 3)
  for (let a = 0; a < 256; a++) {
    const t = Math.min(1, (a - 1) / 24)
    lut[3 * a] = Math.round(255 + (143 - 255) * t)
    lut[3 * a + 1] = Math.round(236 + (199 - 236) * t)
    lut[3 * a + 2] = Math.round(190 + (255 - 190) * t)
  }
  return lut
})()

function makeBoard(cfg, inPlace = false) {
  const g = createGrid(cfg.w, cfg.h)
  return { g, ghost: new Float32Array(cfg.w * cfg.h), inPlace, img: null, off: null }
}

// Draws one board into the rectangle (x, y, w, h) of the 2D context.
function drawBoard(ctx, b, x, y, w, h) {
  const { g, ghost } = b
  if (!b.off) {
    b.off = document.createElement('canvas')
    b.off.width = g.w
    b.off.height = g.h
    b.img = b.off.getContext('2d').createImageData(g.w, g.h)
  }
  const d = b.img.data
  for (let i = 0; i < g.cells.length; i++) {
    const k = 4 * i
    if (g.cells[i]) {
      const a = g.age[i]
      d[k] = AGE_LUT[3 * a]
      d[k + 1] = AGE_LUT[3 * a + 1]
      d[k + 2] = AGE_LUT[3 * a + 2]
      ghost[i] = 1
    } else {
      const v = ghost[i]
      // ghosts: a dim amber trail where cells recently died
      d[k] = 5 + 90 * v
      d[k + 1] = 6 + 50 * v
      d[k + 2] = 10 + 20 * v
    }
    d[k + 3] = 255
  }
  b.off.getContext('2d').putImageData(b.img, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(b.off, x, y, w, h)
  const cs = w / g.w
  if (cs >= 7) {
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 0; i <= g.w; i++) {
      ctx.moveTo(x + i * cs + 0.5, y)
      ctx.lineTo(x + i * cs + 0.5, y + h)
    }
    for (let j = 0; j <= g.h; j++) {
      ctx.moveTo(x, y + j * cs + 0.5)
      ctx.lineTo(x + w, y + j * cs + 0.5)
    }
    ctx.stroke()
  }
}

function fadeGhosts(b) {
  const { ghost, g } = b
  for (let i = 0; i < ghost.length; i++) if (!g.cells[i] && ghost[i] > 0) ghost[i] = ghost[i] < 0.02 ? 0 : ghost[i] * 0.8
}

// For the explain board: what every cell will do next generation.
function drawExplain(ctx, b, rule, x, y, w, h) {
  const { g } = b
  const cs = w / g.w
  ctx.font = `${Math.round(cs * 0.42)}px ui-monospace, Menlo, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let cy = 0; cy < g.h; cy++)
    for (let cx = 0; cx < g.w; cx++) {
      const n = neighbours(g, cx, cy)
      const alive = g.cells[cy * g.w + cx]
      if (!n && !alive) continue
      const next = alive ? rule.survive[n] : rule.birth[n]
      const px = x + cx * cs
      const py = y + cy * cs
      if (alive && !next) {
        ctx.strokeStyle = '#ff7a6b'
        ctx.lineWidth = 2
        ctx.strokeRect(px + 2, py + 2, cs - 4, cs - 4)
      } else if (!alive && next) {
        ctx.strokeStyle = '#7ee0a1'
        ctx.lineWidth = 2
        ctx.strokeRect(px + 2, py + 2, cs - 4, cs - 4)
      }
      ctx.fillStyle = alive ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.55)'
      ctx.fillText(String(n), px + cs / 2, py + cs / 2 + 1)
    }
}

export default function LifeSim({ preset = 'playground', title, caption }) {
  const cfg = PRESETS[preset]
  const nBoards = cfg.boards ?? 1
  const frameRef = useRef(null)
  const visible = useVisible(frameRef)
  // the canvas fits the board(s) exactly, with a gap between two boards
  const aspect = (cfg.w * nBoards + (nBoards - 1) * 4) / (cfg.h + (nBoards > 1 ? 3 : 0))
  const [canvasRef, size] = useCanvasSize(aspect)
  const [playing, setPlaying] = useState(cfg.playing ?? true)
  const [speed, setSpeed] = useState(cfg.speed)
  const [start, setStart] = useState(cfg.start)
  const [ruleText, setRuleText] = useState(cfg.rule ?? 'B3/S23')
  const [customRule, setCustomRule] = useState('B35/S236')
  const [inputOn, setInputOn] = useState(true)
  const [stats, setStats] = useState({ gen: 0, pop: 0, ms: 0, out: 0 })
  const boards = useRef(null)
  const acc = useRef(0)
  const pendingInput = useRef(null)
  const outHistory = useRef([])
  const msAvg = useRef(0)

  const rule = (ruleText === 'custom' ? parseRule(customRule) : parseRule(ruleText)) ?? CONWAY

  const reset = (s = start) => {
    boards.current = Array.from({ length: nBoards }, (_, i) => makeBoard(cfg, preset === 'bug' && i === 1))
    for (const b of boards.current) setup(b.g, s)
    if (preset === 'gate' && !inputOn) {
      const e = NOT_GATE.inputEater
      place(boards.current[0].g, transform(PATTERNS[e.pattern], e), e.x, e.y)
    }
    pendingInput.current = null
    outHistory.current = []
    acc.current = 0
  }
  useEffect(() => reset(), [])

  // Switching the gate's input means adding or removing the eater that
  // blocks gun A. Doing that while a glider is half-eaten leaves debris, so
  // wait for a generation where the eater's neighbourhood is quiet.
  function tryInputSwitch(g) {
    const want = pendingInput.current
    if (want === null) return
    const e = NOT_GATE.inputEater
    const p = transform(PATTERNS[e.pattern], e)
    const eaterCells = new Set(p.cells.map(([x, y]) => (e.y + y) * g.w + e.x + x))
    for (let y = e.y - 3; y < e.y + p.h + 3; y++)
      for (let x = e.x - 3; x < e.x + p.w + 3; x++) {
        const i = y * g.w + x
        const expect = want ? eaterCells.has(i) : false // turning input on removes an intact eater
        if (want === false && eaterCells.has(i)) continue // adding: the eater's own cells may be empty or not
        if (g.cells[i] !== (expect ? 1 : 0)) return
      }
    place(g, p, e.x, e.y, want ? 0 : 1)
    pendingInput.current = null
  }

  function advance() {
    const t0 = performance.now()
    for (const b of boards.current) {
      if (preset === 'gate') tryInputSwitch(b.g)
      step(b.g, rule, b.inPlace)
      fadeGhosts(b)
    }
    msAvg.current = msAvg.current * 0.9 + (performance.now() - t0) * 0.1
    if (preset === 'gate') {
      const { g } = boards.current[0]
      const o = NOT_GATE.output
      let n = 0
      for (let y = o.y0; y <= o.y1; y++) for (let x = o.x0; x <= o.x1; x++) n += g.cells[y * g.w + x]
      outHistory.current.push(n > 0 ? 1 : 0)
      if (outHistory.current.length > 40) outHistory.current.shift()
    }
  }

  function draw() {
    const c = canvasRef.current
    if (!c || !boards.current) return
    const ctx = c.getContext('2d')
    const { w, h, dpr } = size
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, w, h)
    const unit = w / (cfg.w * nBoards + (nBoards - 1) * 4)
    boards.current.forEach((b, i) => {
      const bx = i * (cfg.w + 4) * unit
      const by = nBoards > 1 ? 3 * unit : 0
      drawBoard(ctx, b, bx, by, cfg.w * unit, cfg.h * unit)
      if (preset === 'explain') drawExplain(ctx, b, rule, bx, by, cfg.w * unit, cfg.h * unit)
      if (nBoards > 1) {
        ctx.fillStyle = i === 0 ? 'rgba(143,199,255,0.9)' : 'rgba(255,122,107,0.95)'
        ctx.font = '11px ui-monospace, Menlo, monospace'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(i === 0 ? 'TWO BUFFERS (CORRECT)' : 'UPDATING IN PLACE (MY BUG)', bx + 4, 1.5 * unit)
      }
    })
    if (preset === 'gate') {
      const o = NOT_GATE.output
      const lit = outHistory.current.some((v) => v)
      ctx.strokeStyle = lit ? '#7ee0a1' : 'rgba(255,255,255,0.3)'
      ctx.setLineDash([4, 3])
      ctx.lineWidth = 1.5
      ctx.strokeRect(o.x0 * unit, o.y0 * unit, (o.x1 - o.x0 + 1) * unit, (o.y1 - o.y0 + 1) * unit)
      const e = NOT_GATE.inputEater
      ctx.strokeStyle = inputOn ? 'rgba(255,255,255,0.15)' : 'rgba(255,122,107,0.8)'
      ctx.strokeRect((e.x - 1) * unit, (e.y - 1) * unit, 6 * unit, 6 * unit)
      ctx.setLineDash([])
      ctx.font = '11px ui-monospace, Menlo, monospace'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      for (const l of NOT_GATE.labels) {
        ctx.fillStyle = l.text === 'output' ? (lit ? '#7ee0a1' : 'rgba(255,255,255,0.5)') : 'rgba(255,255,255,0.6)'
        ctx.fillText(l.text === 'output' ? `output ${lit ? '1' : '0'}` : l.text, l.x * unit, l.y * unit)
      }
    }
  }

  useAnimation(visible, (dt) => {
    if (!boards.current) return
    if (playing) {
      acc.current += dt * speed
      let n = 0
      while (acc.current >= 1 && n < 64) {
        advance()
        acc.current -= 1
        n++
      }
    }
    draw()
    if (Math.random() < 0.1) {
      const b = boards.current[0]
      setStats({ gen: b.g.gen, pop: population(b.g), ms: msAvg.current, pop2: boards.current[1] ? population(boards.current[1].g) : 0 })
    }
  })

  // Drawing: press on a dead cell to paint, on a live cell to erase.
  const paintMode = useRef(null)
  const cellAt = (e) => {
    const c = canvasRef.current
    const r = c.getBoundingClientRect()
    const unit = r.width / (cfg.w * nBoards + (nBoards - 1) * 4)
    const px = (e.clientX - r.left) / unit
    const py = (e.clientY - r.top) / unit - (nBoards > 1 ? 3 : 0)
    const bi = Math.floor(px / (cfg.w + 4))
    const x = Math.floor(px - bi * (cfg.w + 4))
    const y = Math.floor(py)
    if (bi < 0 || bi >= nBoards || x < 0 || x >= cfg.w || y < 0 || y >= cfg.h) return null
    return { x, y }
  }
  const paint = (e, first) => {
    const p = cellAt(e)
    if (!p) return
    for (const b of boards.current) {
      const i = p.y * cfg.w + p.x
      if (first) paintMode.current = b.g.cells[i] ? 0 : 1
      b.g.cells[i] = paintMode.current
      b.g.age[i] = paintMode.current
    }
    draw()
  }
  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    paint(e, true)
  }
  const onMove = (e) => {
    if (paintMode.current !== null && e.buttons) paint(e, false)
  }
  const onUp = () => {
    paintMode.current = null
  }

  const stepOnce = () => {
    setPlaying(false)
    advance()
    draw()
    const b = boards.current[0]
    setStats((s) => ({ ...s, gen: b.g.gen, pop: population(b.g) }))
  }

  const controls = (
    <>
      <Button onClick={() => setPlaying(!playing)} active={playing}>
        {playing ? 'Pause' : 'Play'}
      </Button>
      <Button onClick={stepOnce}>Step</Button>
      {preset !== 'gate' && <Button onClick={() => reset()}>Reset</Button>}
      {(preset === 'playground' || preset === 'explain') && (
        <Button onClick={() => reset('empty')}>Clear</Button>
      )}
      {preset === 'playground' && (
        <Select
          label="Pattern"
          value={start}
          options={PATTERN_OPTIONS}
          onChange={(v) => {
            setStart(v)
            reset(v)
          }}
        />
      )}
      {preset === 'rules' && (
        <>
          <Select label="Rule" value={ruleText} options={RULE_OPTIONS} onChange={setRuleText} />
          {ruleText === 'custom' && (
            <label className="ctl">
              <span className="ctl-label">B…/S… {parseRule(customRule) ? '' : <b style={{ color: '#ff7a6b' }}>not a rule</b>}</span>
              <input className="rule-input" value={customRule} onChange={(e) => setCustomRule(e.target.value)} spellCheck={false} />
            </label>
          )}
          <Select
            label="Start"
            value={start}
            options={[['soup', 'Random soup'], ['replicator', 'HighLife replicator'], ['rpentomino', 'R-pentomino'], ['empty', 'Empty']]}
            onChange={(v) => {
              setStart(v)
              reset(v)
            }}
          />
        </>
      )}
      {preset === 'gate' && (
        <Button
          active={inputOn}
          onClick={() => {
            pendingInput.current = !inputOn
            setInputOn(!inputOn)
          }}
        >
          Input A: {inputOn ? 'on (1)' : 'off (0)'}
        </Button>
      )}
      <Slider label="Speed" value={speed} min={1} max={preset === 'explain' ? 10 : 60} step={1} format={(v) => `${v} gen/s`} onChange={setSpeed} />
      <Readout
        items={[
          ['generation', stats.gen],
          ['alive', preset === 'bug' ? `${stats.pop} vs ${stats.pop2}` : stats.pop],
          ...(preset === 'rules' ? [['rule', rule.name]] : []),
          ...(preset === 'playground' ? [['time per generation', `${stats.ms.toFixed(2)} ms`]] : []),
        ]}
      />
    </>
  )

  return (
    <SimFrame frameRef={frameRef} title={title} caption={caption} controls={controls}>
      <canvas
        ref={canvasRef}
        className="sim-canvas touch"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
    </SimFrame>
  )
}
