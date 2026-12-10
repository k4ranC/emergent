// Direct summation: every body pulls on every other body.
//
//   a_i = sum_j  G m_j (r_j - r_i) / (|r_j - r_i|^2 + eps^2)^(3/2)
//
// eps is the softening length. With eps = 0 this is exactly Newton's law;
// eps > 0 stops the force blowing up when two bodies pass very close.
// Cost: N(N-1)/2 pair interactions per step, i.e. O(N^2).

export function directAccel(b, G, eps = 0) {
  const { n, x, y, m, ax, ay } = b
  const eps2 = eps * eps
  ax.fill(0)
  ay.fill(0)
  for (let i = 0; i < n; i++) {
    const xi = x[i]
    const yi = y[i]
    const mi = m[i]
    let axi = ax[i]
    let ayi = ay[i]
    for (let j = i + 1; j < n; j++) {
      const dx = x[j] - xi
      const dy = y[j] - yi
      const r2 = dx * dx + dy * dy + eps2
      const inv = 1 / (r2 * Math.sqrt(r2))
      // Newton's third law: compute the pair once, apply it to both bodies
      const fi = G * m[j] * inv
      const fj = G * mi * inv
      axi += fi * dx
      ayi += fi * dy
      ax[j] -= fj * dx
      ay[j] -= fj * dy
    }
    ax[i] = axi
    ay[i] = ayi
  }
  b.accValid = true
  return (n * (n - 1)) / 2
}

export function kineticEnergy(b) {
  let e = 0
  for (let i = 0; i < b.n; i++) e += 0.5 * b.m[i] * (b.vx[i] * b.vx[i] + b.vy[i] * b.vy[i])
  return e
}

export function potentialEnergy(b, G, eps = 0) {
  const { n, x, y, m } = b
  const eps2 = eps * eps
  let e = 0
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = x[j] - x[i]
      const dy = y[j] - y[i]
      e -= (G * m[i] * m[j]) / Math.sqrt(dx * dx + dy * dy + eps2)
    }
  }
  return e
}

export function totalEnergy(b, G, eps = 0) {
  return kineticEnergy(b) + potentialEnergy(b, G, eps)
}

export function momentum(b) {
  let px = 0
  let py = 0
  for (let i = 0; i < b.n; i++) {
    px += b.m[i] * b.vx[i]
    py += b.m[i] * b.vy[i]
  }
  return [px, py]
}
