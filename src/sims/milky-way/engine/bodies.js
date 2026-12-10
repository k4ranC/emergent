// A set of point masses stored as flat typed arrays.
// Flat arrays (instead of one object per star) keep the hot loops fast and
// map one-to-one onto GPU buffers later in the article.

export function createBodies(n) {
  return {
    n,
    x: new Float64Array(n),
    y: new Float64Array(n),
    vx: new Float64Array(n),
    vy: new Float64Array(n),
    ax: new Float64Array(n),
    ay: new Float64Array(n),
    m: new Float64Array(n),
    // false whenever positions changed without recomputing ax/ay
    accValid: false,
  }
}

export function cloneBodies(b) {
  return {
    n: b.n,
    x: b.x.slice(),
    y: b.y.slice(),
    vx: b.vx.slice(),
    vy: b.vy.slice(),
    ax: b.ax.slice(),
    ay: b.ay.slice(),
    m: b.m.slice(),
    accValid: b.accValid,
  }
}

// Small, seedable random number generator (mulberry32) so every preset is
// reproducible: the same seed always gives the same galaxy.
export function rng(seed = 1) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function gaussian(rand) {
  let u = 0
  while (u === 0) u = rand()
  const v = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
