// Classic Life patterns in RLE, from the LifeWiki pattern collection
// (conwaylife.com). Each is checked by tests/emergence.test.mjs.
import { parseRLE } from './life.js'

export const RLE = {
  // spaceships
  glider: 'bob$2bo$3o!',
  lwss: 'bo2bo$o4b$o3bo$4o!',
  // oscillators
  blinker: '3o!',
  toad: 'b3o$3o!',
  pulsar: '2b3o3b3o2b2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2b2$2b3o3b3o2b$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!',
  pentadecathlon: '2bo4bo2b$2ob4ob2o$2bo4bo!',
  // still lifes
  block: '2o$2o!',
  beehive: 'b2o$o2bo$b2o!',
  eater: '2o2b$obob$2bob$2b2o!',
  // methuselahs: tiny starts that take ages to settle
  rpentomino: 'b2o$2ob$bo!',
  acorn: 'bo5b$3bo3b$2o2b3o!',
  diehard: '6bob$2o6b$bo3b3o!',
  // Bill Gosper's 1970 glider gun: a new glider every 30 generations
  gosper:
    '24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!',
  // HighLife (B36/S23) replicator: makes copies of itself
  replicator: '2b3o$bo2bo$o3bo$o2bo$3o!',
}

export const PATTERNS = Object.fromEntries(Object.entries(RLE).map(([k, v]) => [k, parseRLE(v)]))

// A NOT gate made of gliders, found by searching gun positions with the
// code in this repo (see tests). Gun A is the input, gun B a clock. Where
// the two streams cross, gliders destroy each other in pairs. So when the
// input is on, nothing gets past the crossing; switch the input off (an
// eater swallows A's gliders as they leave the gun) and B's stream gets
// through to the output. Output = NOT input.
export const NOT_GATE = {
  w: 140,
  h: 80,
  parts: [
    { pattern: 'gosper', x: 4, y: 4 },
    { pattern: 'gosper', x: 83, y: 5, flipX: true },
    // swallows the output stream before it wraps round the board
    { pattern: 'eater', x: 50, y: 56, flipX: true },
  ],
  inputEater: { pattern: 'eater', x: 39, y: 25 },
  output: { x0: 53, y0: 50, x1: 63, y1: 54 },
  labels: [
    { text: 'A: input', x: 4, y: 15 },
    { text: 'B: clock', x: 104, y: 16 },
    { text: 'output', x: 65, y: 52 },
  ],
}
