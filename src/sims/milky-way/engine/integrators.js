// Three ways to move a system forward by one time step dt.
// `accel(b)` fills b.ax / b.ay from the current positions.

// 1. Explicit (forward) Euler: use the OLD velocity to move, the OLD
//    acceleration to update the velocity.
//      x_{n+1} = x_n + v_n dt
//      v_{n+1} = v_n + a(x_n) dt
//    Simple, but it adds a little energy every orbit, so orbits spiral out.
export function eulerStep(b, dt, accel) {
  accel(b)
  const { n, x, y, vx, vy, ax, ay } = b
  for (let i = 0; i < n; i++) {
    x[i] += vx[i] * dt
    y[i] += vy[i] * dt
    vx[i] += ax[i] * dt
    vy[i] += ay[i] * dt
  }
  b.accValid = false
}

// 2. Semi-implicit (symplectic) Euler: update the velocity first, then move
//    with the NEW velocity. One line swapped, and the energy stops drifting.
//      v_{n+1} = v_n + a(x_n) dt
//      x_{n+1} = x_n + v_{n+1} dt
export function symplecticEulerStep(b, dt, accel) {
  accel(b)
  const { n, x, y, vx, vy, ax, ay } = b
  for (let i = 0; i < n; i++) {
    vx[i] += ax[i] * dt
    vy[i] += ay[i] * dt
    x[i] += vx[i] * dt
    y[i] += vy[i] * dt
  }
  b.accValid = false
}

// 3. Leapfrog (kick-drift-kick). Half a kick, a full drift, another half kick.
//      v_{n+1/2} = v_n + a(x_n) dt/2
//      x_{n+1}   = x_n + v_{n+1/2} dt
//      v_{n+1}   = v_{n+1/2} + a(x_{n+1}) dt/2
//    Second-order accurate, time-reversible and symplectic. The acceleration
//    at the end of one step is reused at the start of the next, so it still
//    costs one force calculation per step.
export function leapfrogStep(b, dt, accel) {
  if (!b.accValid) accel(b)
  const { n, x, y, vx, vy, ax, ay } = b
  const h = 0.5 * dt
  for (let i = 0; i < n; i++) {
    vx[i] += ax[i] * h
    vy[i] += ay[i] * h
    x[i] += vx[i] * dt
    y[i] += vy[i] * dt
  }
  accel(b)
  for (let i = 0; i < n; i++) {
    vx[i] += ax[i] * h
    vy[i] += ay[i] * h
  }
  b.accValid = true
}

export const INTEGRATORS = {
  euler: { label: 'Euler', step: eulerStep },
  symplectic: { label: 'Semi-implicit Euler', step: symplecticEulerStep },
  leapfrog: { label: 'Leapfrog', step: leapfrogStep },
}
