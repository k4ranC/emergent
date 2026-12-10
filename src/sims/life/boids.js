// Craig Reynolds' boids (1987). Every bird looks only at neighbours within
// `radius` and steers by three rules:
//   separation: move away from neighbours that are too close
//   alignment:  turn towards the neighbours' average heading
//   cohesion:   move towards the neighbours' average position
// The world wraps around at the edges, like the Life board.
//
// Finding neighbours is the expensive part. Checking every pair is O(N^2);
// a uniform grid of cells one radius wide means each bird only checks the
// 3x3 block of cells around it.

export const DEFAULTS = {
  radius: 40, // how far a bird can see
  sepRadius: 18, // how close is too close
  separation: 1.6,
  alignment: 1.0,
  cohesion: 0.8,
  maxSpeed: 140, // units per second
  minSpeed: 50,
  maxForce: 260, // the sharpest a bird can turn, units per second^2
  fear: 3, // how strongly birds flee the predator (your pointer)
  fearRadius: 90,
}

export function createFlock(n, w, h, rand = Math.random, maxN = n) {
  const f = {
    n, w, h,
    x: new Float32Array(maxN), y: new Float32Array(maxN),
    vx: new Float32Array(maxN), vy: new Float32Array(maxN),
    ax: new Float32Array(maxN), ay: new Float32Array(maxN),
    // spatial grid scratch space
    cellOf: new Int32Array(maxN), order: new Int32Array(maxN),
    cellStart: null, cellCount: null, gw: 0, gh: 0, cs: 0,
    checks: 0,
  }
  for (let i = 0; i < maxN; i++) seed(f, i, rand)
  return f
}

function seed(f, i, rand) {
  f.x[i] = rand() * f.w
  f.y[i] = rand() * f.h
  const a = rand() * 2 * Math.PI
  const s = 60 + 40 * rand()
  f.vx[i] = s * Math.cos(a)
  f.vy[i] = s * Math.sin(a)
}

// shortest signed distance on a wrapping axis
const wrapD = (d, L) => (d > L / 2 ? d - L : d < -L / 2 ? d + L : d)

function buildGrid(f, cs) {
  const gw = Math.max(1, Math.floor(f.w / cs))
  const gh = Math.max(1, Math.floor(f.h / cs))
  if (!f.cellStart || f.gw !== gw || f.gh !== gh) {
    f.cellStart = new Int32Array(gw * gh)
    f.cellCount = new Int32Array(gw * gh)
  }
  f.gw = gw
  f.gh = gh
  f.cs = cs
  const { cellOf, order, cellStart, cellCount } = f
  cellCount.fill(0)
  // counting sort: count birds per cell, prefix-sum to get each cell's
  // start in `order`, then drop every bird into its slot
  for (let i = 0; i < f.n; i++) {
    const cx = Math.min(gw - 1, Math.floor((f.x[i] / f.w) * gw))
    const cy = Math.min(gh - 1, Math.floor((f.y[i] / f.h) * gh))
    const c = cy * gw + cx
    cellOf[i] = c
    cellCount[c]++
  }
  let s = 0
  for (let c = 0; c < gw * gh; c++) {
    cellStart[c] = s
    s += cellCount[c]
    cellCount[c] = 0
  }
  for (let i = 0; i < f.n; i++) {
    const c = cellOf[i]
    order[cellStart[c] + cellCount[c]++] = i
  }
}

// Calls visit(j, dx, dy, d2) for every other bird j within `radius` of bird i.
function forNeighbours(f, i, radius, useGrid, visit) {
  const r2 = radius * radius
  const xi = f.x[i]
  const yi = f.y[i]
  if (!useGrid) {
    for (let j = 0; j < f.n; j++) {
      if (j === i) continue
      f.checks++
      const dx = wrapD(f.x[j] - xi, f.w)
      const dy = wrapD(f.y[j] - yi, f.h)
      const d2 = dx * dx + dy * dy
      if (d2 < r2) visit(j, dx, dy, d2)
    }
    return
  }
  const { gw, gh, cellStart, cellCount, order } = f
  const c = f.cellOf[i]
  const cx = c % gw
  const cy = (c / gw) | 0
  // with fewer than 3 cells across, the 3x3 block would visit a cell twice
  const xs = gw < 3 ? [...Array(gw).keys()] : [(cx + gw - 1) % gw, cx, (cx + 1) % gw]
  const ys = gh < 3 ? [...Array(gh).keys()] : [(cy + gh - 1) % gh, cy, (cy + 1) % gh]
  for (const yy of ys)
    for (const xx of xs) {
      const cell = yy * gw + xx
      const end = cellStart[cell] + cellCount[cell]
      for (let k = cellStart[cell]; k < end; k++) {
        const j = order[k]
        if (j === i) continue
        f.checks++
        const dx = wrapD(f.x[j] - xi, f.w)
        const dy = wrapD(f.y[j] - yi, f.h)
        const d2 = dx * dx + dy * dy
        if (d2 < r2) visit(j, dx, dy, d2)
      }
    }
}

// Steering towards a desired direction, Reynolds style: aim for full speed
// along `desired`, and the steering force is the difference from where
// you're going now, capped at maxForce.
function steer(out, dx, dy, vx, vy, p) {
  const m = Math.hypot(dx, dy)
  if (m === 0) return
  let sx = (dx / m) * p.maxSpeed - vx
  let sy = (dy / m) * p.maxSpeed - vy
  const s = Math.hypot(sx, sy)
  if (s > p.maxForce) {
    sx *= p.maxForce / s
    sy *= p.maxForce / s
  }
  out[0] = sx
  out[1] = sy
}

const tmp = [0, 0]

// Works out every bird's acceleration (without moving anything, so the
// order birds are processed in doesn't matter), then moves them all.
export function stepFlock(f, p, dt, { useGrid = true, predator = null } = {}) {
  f.checks = 0
  // grid cells must be at least one radius wide so the 3x3 block covers it
  if (useGrid) buildGrid(f, Math.max(p.radius, 1))
  for (let i = 0; i < f.n; i++) {
    let n = 0, sx = 0, sy = 0, avx = 0, avy = 0, cx = 0, cy = 0
    const sep2 = p.sepRadius * p.sepRadius
    forNeighbours(f, i, p.radius, useGrid, (j, dx, dy, d2) => {
      n++
      avx += f.vx[j]
      avy += f.vy[j]
      cx += dx
      cy += dy
      if (d2 < sep2 && d2 > 0) {
        // push away, harder the closer they are (1/d)
        sx -= dx / d2
        sy -= dy / d2
      }
    })
    let ax = 0, ay = 0
    const vx = f.vx[i], vy = f.vy[i]
    if (n > 0) {
      tmp[0] = tmp[1] = 0
      steer(tmp, sx, sy, vx, vy, p)
      ax += p.separation * tmp[0]
      ay += p.separation * tmp[1]
      tmp[0] = tmp[1] = 0
      steer(tmp, avx, avy, vx, vy, p)
      ax += p.alignment * tmp[0]
      ay += p.alignment * tmp[1]
      tmp[0] = tmp[1] = 0
      steer(tmp, cx, cy, vx, vy, p)
      ax += p.cohesion * tmp[0]
      ay += p.cohesion * tmp[1]
    }
    if (predator) {
      const dx = wrapD(f.x[i] - predator.x, f.w)
      const dy = wrapD(f.y[i] - predator.y, f.h)
      const d = Math.hypot(dx, dy)
      if (d < p.fearRadius && d > 0) {
        tmp[0] = tmp[1] = 0
        steer(tmp, dx, dy, vx, vy, p)
        const k = p.fear * (1 - d / p.fearRadius)
        ax += k * tmp[0]
        ay += k * tmp[1]
      }
    }
    f.ax[i] = ax
    f.ay[i] = ay
  }
  for (let i = 0; i < f.n; i++) {
    let vx = f.vx[i] + f.ax[i] * dt
    let vy = f.vy[i] + f.ay[i] * dt
    const s = Math.hypot(vx, vy)
    const t = s > p.maxSpeed ? p.maxSpeed / s : s < p.minSpeed && s > 0 ? p.minSpeed / s : 1
    vx *= t
    vy *= t
    f.vx[i] = vx
    f.vy[i] = vy
    f.x[i] = (f.x[i] + vx * dt + f.w) % f.w
    f.y[i] = (f.y[i] + vy * dt + f.h) % f.h
  }
}

// How lined up the flock is: 1 when every bird points the same way, about 0
// when headings are random.
export function polarisation(f) {
  let sx = 0, sy = 0
  for (let i = 0; i < f.n; i++) {
    const s = Math.hypot(f.vx[i], f.vy[i]) || 1
    sx += f.vx[i] / s
    sy += f.vy[i] / s
  }
  return Math.hypot(sx, sy) / f.n
}

// Neighbour list of one bird, for drawing.
export function neighboursOf(f, i, radius) {
  const out = []
  forNeighbours(f, i, radius, false, (j) => out.push(j))
  return out
}

export function resize(f, w, h) {
  for (let i = 0; i < f.n; i++) {
    f.x[i] = (f.x[i] / f.w) * w
    f.y[i] = (f.y[i] / f.h) * h
  }
  f.w = w
  f.h = h
}
