// Barnes-Hut quadtree on flat arrays.
//
// Build: put every body into a square cell; split any cell holding more than
// one body into four children. Every cell remembers its total mass and centre
// of mass.
// Walk: for each body, visit cells from the root. If a cell is far enough
// away that  size / distance < theta,  treat the whole cell as one point mass
// at its centre of mass. Otherwise open it and look at its children.
// Cost: about N log N interactions instead of N^2.

const MAX_DEPTH = 48 // stops infinite splitting if two bodies sit on the same spot

export function createTree(capacity = 1024) {
  return allocate({ count: 0 }, capacity)
}

function allocate(t, cap) {
  const old = t.cap ? t : null
  t.cap = cap
  const f = (k) => {
    const a = new Float64Array(cap)
    if (old) a.set(old[k].subarray(0, old.count))
    return a
  }
  const i32 = (k, len) => {
    const a = new Int32Array(len)
    if (old) a.set(old[k].subarray(0, old.count * (len / cap)))
    return a
  }
  t.cx = f('cx')
  t.cy = f('cy')
  t.half = f('half')
  t.mass = f('mass')
  t.mx = f('mx') // sum of m*x, divided by mass after the build
  t.my = f('my')
  t.child = i32('child', cap * 4) // -1 = no child
  t.body = i32('body', cap) // index of the single body in a leaf, -1 empty, -2 internal
  return t
}

function newNode(t, cx, cy, half) {
  if (t.count >= t.cap) allocate(t, t.cap * 2)
  const k = t.count++
  t.cx[k] = cx
  t.cy[k] = cy
  t.half[k] = half
  t.mass[k] = 0
  t.mx[k] = 0
  t.my[k] = 0
  t.child[4 * k] = t.child[4 * k + 1] = t.child[4 * k + 2] = t.child[4 * k + 3] = -1
  t.body[k] = -1
  return k
}

function quadrant(t, k, x, y) {
  return (x > t.cx[k] ? 1 : 0) + (y > t.cy[k] ? 2 : 0)
}

function childFor(t, k, q) {
  let c = t.child[4 * k + q]
  if (c < 0) {
    const h = t.half[k] / 2
    c = newNode(t, t.cx[k] + (q & 1 ? h : -h), t.cy[k] + (q & 2 ? h : -h), h)
    t.child[4 * k + q] = c
  }
  return c
}

export function buildTree(t, b) {
  const { n, x, y, m } = b
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < n; i++) {
    if (x[i] < minX) minX = x[i]
    if (x[i] > maxX) maxX = x[i]
    if (y[i] < minY) minY = y[i]
    if (y[i] > maxY) maxY = y[i]
  }
  t.count = 0
  if (t.cap < 2 * n + 16) allocate(t, 2 * n + 16)
  const half = Math.max(maxX - minX, maxY - minY) / 2 + 1e-9
  newNode(t, (minX + maxX) / 2, (minY + maxY) / 2, half)

  for (let i = 0; i < n; i++) {
    let k = 0
    let depth = 0
    const xi = x[i]
    const yi = y[i]
    const mi = m[i]
    for (;;) {
      t.mass[k] += mi
      t.mx[k] += mi * xi
      t.my[k] += mi * yi
      const occupant = t.body[k]
      if (occupant === -1 && t.child[4 * k] === -1 && t.child[4 * k + 1] === -1 && t.child[4 * k + 2] === -1 && t.child[4 * k + 3] === -1) {
        t.body[k] = i // empty leaf: take it
        break
      }
      if (depth >= MAX_DEPTH) break // two bodies on (almost) the same spot: share the leaf
      if (occupant >= 0) {
        // occupied leaf: push the old body one level down, then carry on
        t.body[k] = -2
        const j = occupant
        const c = childFor(t, k, quadrant(t, k, x[j], y[j]))
        t.mass[c] += m[j]
        t.mx[c] += m[j] * x[j]
        t.my[c] += m[j] * y[j]
        t.body[c] = j
      }
      t.body[k] = -2
      k = childFor(t, k, quadrant(t, k, xi, yi))
      depth++
    }
  }
  for (let k = 0; k < t.count; k++) {
    if (t.mass[k] > 0) {
      t.mx[k] /= t.mass[k]
      t.my[k] /= t.mass[k]
    }
  }
  return t
}

const stack = new Int32Array(4096)

// Fills b.ax / b.ay. Returns the number of interactions computed.
export function treeAccel(t, b, G, eps = 0, theta = 0.5) {
  buildTree(t, b)
  const { n, x, y, ax, ay } = b
  const eps2 = eps * eps
  const theta2 = theta * theta
  let interactions = 0
  for (let i = 0; i < n; i++) {
    const xi = x[i]
    const yi = y[i]
    let axi = 0
    let ayi = 0
    let sp = 0
    stack[sp++] = 0
    while (sp > 0) {
      const k = stack[--sp]
      const mk = t.mass[k]
      if (mk === 0 || t.body[k] === i) continue
      const dx = t.mx[k] - xi
      const dy = t.my[k] - yi
      const d2 = dx * dx + dy * dy
      const size = 2 * t.half[k]
      const isLeaf = t.body[k] !== -2
      if (isLeaf || size * size < theta2 * d2) {
        const r2 = d2 + eps2
        if (r2 === 0) continue
        const inv = (G * mk) / (r2 * Math.sqrt(r2))
        axi += inv * dx
        ayi += inv * dy
        interactions++
      } else {
        for (let q = 0; q < 4; q++) {
          const c = t.child[4 * k + q]
          if (c >= 0) stack[sp++] = c
        }
      }
    }
    ax[i] = axi
    ay[i] = ayi
  }
  b.accValid = true
  return interactions
}

// For drawing: the squares of every cell in the tree.
export function treeCells(t) {
  const cells = []
  for (let k = 0; k < t.count; k++) cells.push([t.cx[k], t.cy[k], t.half[k]])
  return cells
}
