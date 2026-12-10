import { useEffect, useRef, useState } from 'react'

// True while the element is on screen. Simulations pause when you scroll
// past them, so only the one you're looking at uses the CPU or GPU.
export function useVisible(ref, margin = '100px') {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margin])
  return visible
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(m.matches)
    const f = () => setReduced(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return reduced
}

// Runs `frame(dt)` every animation frame while `running` is true.
export function useAnimation(running, frame) {
  const cb = useRef(frame)
  cb.current = frame
  useEffect(() => {
    if (!running) return
    let id
    let last = performance.now()
    const loop = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000)
      last = t
      cb.current(dt)
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [running])
}

// Keeps a canvas's pixel size in step with its CSS size and the screen's
// pixel density. Returns [ref, {w, h, dpr}].
export function useCanvasSize(aspect = 16 / 9) {
  const ref = useRef(null)
  const [size, setSize] = useState({ w: 800, h: 450, dpr: 1 })
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = c.clientWidth
      const h = Math.round(w / aspect)
      c.style.height = `${h}px`
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      setSize({ w, h, dpr })
    })
    ro.observe(c)
    return () => ro.disconnect()
  }, [aspect])
  return [ref, size]
}

export function SimFrame({ title, children, caption, controls, frameRef }) {
  return (
    <figure className="sim" ref={frameRef}>
      {title && <figcaption className="sim-title">{title}</figcaption>}
      <div className="sim-stage">{children}</div>
      {controls && <div className="sim-controls">{controls}</div>}
      {caption && <p className="sim-caption">{caption}</p>}
    </figure>
  )
}

export function Slider({ label, value, min, max, step = 0.01, onChange, format = (v) => v }) {
  return (
    <label className="ctl slider">
      <span className="ctl-label">
        {label} <b>{format(value)}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </label>
  )
}

export function Button({ children, onClick, active, title }) {
  return (
    <button type="button" className={`btn${active ? ' active' : ''}`} onClick={onClick} title={title}>
      {children}
    </button>
  )
}

export function Select({ label, value, options, onChange }) {
  return (
    <label className="ctl">
      <span className="ctl-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Readout({ items }) {
  return (
    <div className="readout">
      {items.map(([k, v]) => (
        <span key={k}>
          {k} <b>{v}</b>
        </span>
      ))}
    </div>
  )
}

export const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-')
