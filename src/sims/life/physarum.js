// Slime mould (Physarum polycephalum) as agents, after Jeff Jones (2010),
// "Characteristics of pattern formation and evolution in approximations of
// Physarum transport networks". Two things live on a grid that wraps:
//
//   agents  each has a position and a heading. Every step it smells the
//           trail at three sensors (ahead, ahead-left, ahead-right), turns
//           towards the strongest, moves forward and drops some trail.
//   trail   a chemical map. Every step it blurs (diffuses) and fades (decays).
//
// This file is the CPU version. physarumGpu.js does the same three stages
// as compute shaders; tests check both against the same mass balance.

export const PRESETS = {
  network: { sensorAngle: 45, sensorDist: 15, turnAngle: 45, speed: 1, deposit: 5, decay: 0.2 },
  cells: { sensorAngle: 60, sensorDist: 9, turnAngle: 20, speed: 1, deposit: 5, decay: 0.1 },
  worms: { sensorAngle: 30, sensorDist: 5, turnAngle: 30, speed: 1, deposit: 5, decay: 0.1 },
  veins: { sensorAngle: 20, sensorDist: 25, turnAngle: 40, speed: 1, deposit: 5, decay: 0.03 },
}

const DEG = Math.PI / 180

// mulberry32: small seeded random number generator so runs are repeatable
export function rng(seed = 1) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Starting layouts. Each returns [x, y, heading] for agent i.
export function spawn(start, w, h, rand) {
  const cx = w / 2
  const cy = h / 2
  const R = Math.min(w, h)
  if (start === 'disk') {
    // a filled disk, everyone facing outward
    const r = 0.18 * R * Math.sqrt(rand())
    const a = rand() * 2 * Math.PI
    return [cx + r * Math.cos(a), cy + r * Math.sin(a), a]
  }
  if (start === 'ring') {
    // a thin ring, everyone facing inward
    const r = 0.38 * R * (1 + 0.02 * (rand() - 0.5))
    const a = rand() * 2 * Math.PI
    return [cx + r * Math.cos(a), cy + r * Math.sin(a), a + Math.PI]
  }
  return [rand() * w, rand() * h, rand() * 2 * Math.PI]
}

export function createMould({ w, h, n, start = 'random', seed = 1 }) {
  const rand = rng(seed)
  const agents = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    const [x, y, a] = spawn(start, w, h, rand)
    agents[3 * i] = x
    agents[3 * i + 1] = y
    agents[3 * i + 2] = a
  }
  return { w, h, n, agents, trail: new Float32Array(w * h), tmp: new Float32Array(w * h), food: new Float32Array(w * h), rand, steps: 0 }
}

function sense(m, x, y, a) {
  const { w, h, trail } = m
  let sx = Math.floor(x + Math.cos(a) * m.p.sensorDist) % w
  let sy = Math.floor(y + Math.sin(a) * m.p.sensorDist) % h
  if (sx < 0) sx += w
  if (sy < 0) sy += h
  return trail[sy * w + sx]
}

// One step: sense-turn-move-deposit for every agent, then diffuse and decay.
export function stepMould(m, p) {
  m.p = p
  const { w, h, n, agents, trail, rand } = m
  const SA = p.sensorAngle * DEG
  const RA = p.turnAngle * DEG
  for (let i = 0; i < n; i++) {
    let x = agents[3 * i]
    let y = agents[3 * i + 1]
    let a = agents[3 * i + 2]
    const F = sense(m, x, y, a)
    const FL = sense(m, x, y, a - SA)
    const FR = sense(m, x, y, a + SA)
    if (F > FL && F > FR) {
      // straight ahead is best: keep going
    } else if (F < FL && F < FR) {
      a += (rand() < 0.5 ? -1 : 1) * RA // both sides beat ahead: pick one at random
    } else if (FL < FR) {
      a += RA
    } else if (FR < FL) {
      a -= RA
    }
    x += Math.cos(a) * p.speed
    y += Math.sin(a) * p.speed
    x = ((x % w) + w) % w
    y = ((y % h) + h) % h
    agents[3 * i] = x
    agents[3 * i + 1] = y
    agents[3 * i + 2] = a
    trail[Math.floor(y) * w + Math.floor(x)] += p.deposit
  }
  diffuse(m, p)
  m.steps++
}

// 3x3 box blur (which keeps the total amount of trail the same), then decay.
// Food sources keep topping up their own cells.
export function diffuse(m, p) {
  const { w, h, trail, tmp, food } = m
  const keep = 1 - p.decay
  const foodAmt = p.food ?? 20
  for (let y = 0; y < h; y++) {
    const ym = (y === 0 ? h - 1 : y - 1) * w
    const y0 = y * w
    const yp = (y === h - 1 ? 0 : y + 1) * w
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1
      const xp = x === w - 1 ? 0 : x + 1
      const s =
        trail[ym + xm] + trail[ym + x] + trail[ym + xp] +
        trail[y0 + xm] + trail[y0 + x] + trail[y0 + xp] +
        trail[yp + xm] + trail[yp + x] + trail[yp + xp]
      tmp[y0 + x] = (s / 9) * keep + food[y0 + x] * foodAmt
    }
  }
  m.trail = tmp
  m.tmp = trail
}

export function totalTrail(m) {
  let s = 0
  for (let i = 0; i < m.trail.length; i++) s += m.trail[i]
  return s
}

// Mark a disc of grid cells as food (value 1) or clear it (0).
export function paintFood(food, w, h, cx, cy, r, value = 1) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue
      const xx = ((x % w) + w) % w
      const yy = ((y % h) + h) % h
      food[yy * w + xx] = value
    }
}

// A colour map from trail strength to RGB: black, deep amber, slime-mould
// yellow, white. `exposure` sets how much trail counts as bright.
export function makePalette() {
  const stops = [
    [0, [5, 6, 10]],
    [0.25, [70, 32, 8]],
    [0.55, [214, 150, 30]],
    [0.8, [255, 226, 110]],
    [1, [255, 255, 235]],
  ]
  const lut = new Uint8Array(256 * 3)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let k = 0
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++
    const [t0, c0] = stops[k]
    const [t1, c1] = stops[k + 1]
    const f = (t - t0) / (t1 - t0)
    for (let c = 0; c < 3; c++) lut[3 * i + c] = Math.round(c0[c] + (c1[c] - c0[c]) * f)
  }
  return lut
}
