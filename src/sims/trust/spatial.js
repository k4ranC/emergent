// The Prisoner's Dilemma on a grid, after Nowak & May (1992), "Evolutionary
// games and spatial chaos", Nature 359, 826.
//
// Each cell is a player with no memory at all: it either always cooperates
// or always defects. Every generation it plays one round with each of its
// 8 neighbours and itself, then copies the strategy of whichever cell in that
// neighbourhood (itself included) scored highest. Payoffs are simplified to
// R = 1, T = b, S = 0, P = 0, with b between 1 and 3.
//
// cells: Uint8Array, 1 = cooperator, 0 = defector. The grid wraps around.

export function createGrid(w, h) {
  return { w, h, cells: new Uint8Array(w * h), prev: new Uint8Array(w * h), score: new Float64Array(w * h) }
}

export function stepGrid(g, b) {
  const { w, h, cells, score } = g
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      let coopNeighbours = 0
      for (let dy = -1; dy <= 1; dy++) {
        const yy = (y + dy + h) % h
        for (let dx = -1; dx <= 1; dx++) coopNeighbours += cells[yy * w + ((x + dx + w) % w)]
      }
      score[i] = cells[i] ? coopNeighbours : b * coopNeighbours
    }
  }
  g.prev.set(cells)
  const next = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      let best = i
      for (let dy = -1; dy <= 1; dy++) {
        const yy = (y + dy + h) % h
        for (let dx = -1; dx <= 1; dx++) {
          const j = yy * w + ((x + dx + w) % w)
          if (score[j] > score[best]) best = j
        }
      }
      next[i] = g.prev[best]
    }
  }
  cells.set(next)
  return g
}

export function cooperatorShare(g) {
  let c = 0
  for (let i = 0; i < g.cells.length; i++) c += g.cells[i]
  return c / g.cells.length
}
