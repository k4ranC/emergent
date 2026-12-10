// Conway's Game of Life, and every other "life-like" rule, on a grid that
// wraps around at the edges (a torus), so nothing ever falls off the board.
//
// A grid is a flat Uint8Array of 0s and 1s, one byte per cell, row by row.
// The whole update is: count the eight neighbours, then look the answer up
// in two tables, one for dead cells (birth) and one for live cells (survival).

// "B3/S23" -> { birth: [0,0,0,1,0,...], survive: [0,0,1,1,0,...] }
// Also accepts the older "23/3" (survive/birth) form.
export function parseRule(text) {
  const s = String(text).toUpperCase().replace(/\s+/g, '')
  let b, sv
  const m = s.match(/^B([0-8]*)\/?S([0-8]*)$/) || s.match(/^S([0-8]*)\/?B([0-8]*)$/)
  if (m) {
    if (s.startsWith('B')) [b, sv] = [m[1], m[2]]
    else [sv, b] = [m[1], m[2]]
  } else {
    const old = s.match(/^([0-8]*)\/([0-8]*)$/)
    if (!old) return null
    ;[sv, b] = [old[1], old[2]]
  }
  const birth = new Uint8Array(9)
  const survive = new Uint8Array(9)
  for (const ch of b) birth[+ch] = 1
  for (const ch of sv) survive[+ch] = 1
  // B0 rules make every empty cell flash on at once; we don't support them
  if (birth[0]) return null
  return { birth, survive, name: ruleName(birth, survive) }
}

export function ruleName(birth, survive) {
  let s = 'B'
  for (let i = 0; i < 9; i++) if (birth[i]) s += i
  s += '/S'
  for (let i = 0; i < 9; i++) if (survive[i]) s += i
  return s
}

export const RULES = {
  conway: 'B3/S23',
  highlife: 'B36/S23',
  seeds: 'B2/S',
  daynight: 'B3678/S34678',
  maze: 'B3/S12345',
  lwod: 'B3/S012345678',
}

export function createGrid(w, h) {
  return { w, h, cells: new Uint8Array(w * h), next: new Uint8Array(w * h), age: new Uint8Array(w * h), gen: 0 }
}

export function clearGrid(g) {
  g.cells.fill(0)
  g.age.fill(0)
  g.gen = 0
}

export function population(g) {
  let n = 0
  for (let i = 0; i < g.cells.length; i++) n += g.cells[i]
  return n
}

// Number of live neighbours of (x, y), wrapping at the edges.
export function neighbours(g, x, y) {
  const { w, h, cells } = g
  let n = 0
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (dx || dy) n += cells[((y + dy + h) % h) * w + ((x + dx + w) % w)]
    }
  return n
}

// One generation. Every cell reads the *old* board and writes a *new* one,
// then the two swap. `inPlace` writes straight back into the board being
// read, which is the bug from the article: cells later in the scan see
// neighbours that have already moved on to the next generation.
export function step(g, rule, inPlace = false) {
  const { w, h, cells, age } = g
  const out = inPlace ? cells : g.next
  const B = rule.birth
  const S = rule.survive
  for (let y = 0; y < h; y++) {
    const ym = (y === 0 ? h - 1 : y - 1) * w
    const y0 = y * w
    const yp = (y === h - 1 ? 0 : y + 1) * w
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1
      const xp = x === w - 1 ? 0 : x + 1
      const n =
        cells[ym + xm] + cells[ym + x] + cells[ym + xp] +
        cells[y0 + xm] + cells[y0 + xp] +
        cells[yp + xm] + cells[yp + x] + cells[yp + xp]
      const i = y0 + x
      const alive = cells[i]
      const v = alive ? S[n] : B[n]
      out[i] = v
      // age: how many generations a cell has been alive (for colouring)
      age[i] = v ? (alive ? Math.min(255, age[i] + 1) : 1) : 0
    }
  }
  if (!inPlace) {
    g.next = cells
    g.cells = out
  }
  g.gen++
}

// Run-length encoded patterns, the format every Life pattern collection
// uses: b = dead, o = alive, $ = end of row, a number repeats what follows.
export function parseRLE(rle) {
  const body = rle
    .split('\n')
    .filter((l) => !l.startsWith('#') && !/^\s*x\s*=/.test(l))
    .join('')
    .replace(/\s+/g, '')
  const cells = []
  let x = 0
  let y = 0
  let num = ''
  let width = 0
  for (const ch of body) {
    if (ch >= '0' && ch <= '9') {
      num += ch
      continue
    }
    const n = num ? parseInt(num, 10) : 1
    num = ''
    if (ch === 'b' || ch === '.') x += n
    else if (ch === 'o' || ch === 'A') {
      for (let k = 0; k < n; k++) cells.push([x + k, y])
      x += n
    } else if (ch === '$') {
      y += n
      x = 0
    } else if (ch === '!') break
    width = Math.max(width, x)
  }
  return { cells, w: width, h: y + 1 }
}

// Flip and/or rotate (quarter turns clockwise) a parsed pattern.
export function transform(p, { flipX = false, flipY = false, rotate = 0 } = {}) {
  let cells = p.cells.map(([x, y]) => [flipX ? p.w - 1 - x : x, flipY ? p.h - 1 - y : y])
  let w = p.w
  let h = p.h
  for (let r = 0; r < ((rotate % 4) + 4) % 4; r++) {
    cells = cells.map(([x, y]) => [h - 1 - y, x])
    ;[w, h] = [h, w]
  }
  return { cells, w, h }
}

export function place(g, pattern, ox, oy, value = 1) {
  for (const [x, y] of pattern.cells) {
    const yy = (((oy + y) % g.h) + g.h) % g.h
    const xx = (((ox + x) % g.w) + g.w) % g.w
    const i = yy * g.w + xx
    g.cells[i] = value
    g.age[i] = value ? 1 : 0
  }
}

export function randomFill(g, density, rand = Math.random) {
  for (let i = 0; i < g.cells.length; i++) {
    g.cells[i] = rand() < density ? 1 : 0
    g.age[i] = g.cells[i]
  }
}

// Bounding box and population of the live cells (null if the board is empty).
export function bounds(g) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0
  for (let y = 0; y < g.h; y++)
    for (let x = 0; x < g.w; x++)
      if (g.cells[y * g.w + x]) {
        n++
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return n ? { x0, y0, x1, y1, n } : null
}
