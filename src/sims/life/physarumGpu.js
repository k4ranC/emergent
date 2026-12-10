// The slime mould on the GPU with WebGPU: the same rules as physarum.js,
// with one GPU thread per agent and one per grid cell.
//
// Per step there are three compute passes:
//   agents   sense, turn, move, deposit (each agent is a thread)
//   absorb   add the deposits into the trail map
//   diffuse  3x3 blur and decay into a second trail buffer, then swap
// and a render pass draws the trail map to the canvas.
//
// WGSL can only add integers atomically. Thousands of agents can land on the
// same cell in the same step, so deposits are added as fixed-point integers
// (DEP_SCALE units each) into a separate buffer, which `absorb` converts back.

import { spawn, rng } from './physarum.js'

const WG = 256
const DEP_SCALE = 64 // 1M agents * deposit 5 * 64 still fits in a u32

const PARAMS = /* wgsl */ `
struct Params {
  w: u32, h: u32, n: u32, frame: u32,
  sensorAngle: f32, sensorDist: f32, turnAngle: f32, speed: f32,
  deposit: f32, keep: f32, food: f32, depScale: f32,
  exposure: f32, viewW: f32, viewH: f32, pad: f32,
}
@group(0) @binding(0) var<uniform> P: Params;
`

const AGENTS = PARAMS + /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> agents: array<f32>;
@group(0) @binding(2) var<storage, read> trail: array<f32>;
@group(0) @binding(3) var<storage, read_write> dep: array<atomic<u32>>;

fn wrapf(v: f32, L: f32) -> f32 { return v - floor(v / L) * L; }

fn cellAt(x: f32, y: f32) -> u32 {
  let fw = f32(P.w);
  let fh = f32(P.h);
  let cx = min(u32(wrapf(x, fw)), P.w - 1u);
  let cy = min(u32(wrapf(y, fh)), P.h - 1u);
  return cy * P.w + cx;
}

fn sense(x: f32, y: f32, a: f32) -> f32 {
  return trail[cellAt(x + cos(a) * P.sensorDist, y + sin(a) * P.sensorDist)];
}

// PCG hash: a cheap random number per agent per frame
fn hash(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.n) { return; }
  var x = agents[3u * i];
  var y = agents[3u * i + 1u];
  var a = agents[3u * i + 2u];
  let F = sense(x, y, a);
  let FL = sense(x, y, a - P.sensorAngle);
  let FR = sense(x, y, a + P.sensorAngle);
  if (F > FL && F > FR) {
    // keep going
  } else if (F < FL && F < FR) {
    let r = hash(i ^ hash(P.frame));
    a += select(-1.0, 1.0, (r & 1u) == 1u) * P.turnAngle;
  } else if (FL < FR) {
    a += P.turnAngle;
  } else if (FR < FL) {
    a -= P.turnAngle;
  }
  x = wrapf(x + cos(a) * P.speed, f32(P.w));
  y = wrapf(y + sin(a) * P.speed, f32(P.h));
  agents[3u * i] = x;
  agents[3u * i + 1u] = y;
  agents[3u * i + 2u] = a;
  atomicAdd(&dep[cellAt(x, y)], u32(P.deposit * P.depScale + 0.5));
}
`

const ABSORB = PARAMS + /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> trail: array<f32>;
@group(0) @binding(2) var<storage, read_write> dep: array<atomic<u32>>;

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.w * P.h) { return; }
  trail[i] += f32(atomicExchange(&dep[i], 0u)) / P.depScale;
}
`

const DIFFUSE = PARAMS + /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<f32>;
@group(0) @binding(2) var<storage, read_write> dst: array<f32>;
@group(0) @binding(3) var<storage, read> food: array<f32>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let x = gid.x;
  let y = gid.y;
  if (x >= P.w || y >= P.h) { return; }
  let xm = select(x - 1u, P.w - 1u, x == 0u);
  let xp = select(x + 1u, 0u, x == P.w - 1u);
  let ym = select(y - 1u, P.h - 1u, y == 0u) * P.w;
  let y0 = y * P.w;
  let yp = select(y + 1u, 0u, y == P.h - 1u) * P.w;
  let s = src[ym + xm] + src[ym + x] + src[ym + xp]
        + src[y0 + xm] + src[y0 + x] + src[y0 + xp]
        + src[yp + xm] + src[yp + x] + src[yp + xp];
  dst[y0 + x] = s / 9.0 * P.keep + food[y0 + x] * P.food;
}
`

const RENDER = PARAMS + /* wgsl */ `
@group(0) @binding(1) var<storage, read> trail: array<f32>;

struct VOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> }

@vertex
fn vs(@builtin(vertex_index) v: u32) -> VOut {
  // one triangle that covers the whole screen
  let p = vec2<f32>(f32((v << 1u) & 2u), f32(v & 2u));
  var o: VOut;
  o.pos = vec4<f32>(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2<f32>(p.x, 1.0 - p.y);
  return o;
}

fn at(x: i32, y: i32) -> f32 {
  let w = i32(P.w);
  let h = i32(P.h);
  return trail[u32(((y % h) + h) % h) * P.w + u32(((x % w) + w) % w)];
}

fn palette(t: f32) -> vec3<f32> {
  let c0 = vec3<f32>(5.0, 6.0, 10.0) / 255.0;
  let c1 = vec3<f32>(70.0, 32.0, 8.0) / 255.0;
  let c2 = vec3<f32>(214.0, 150.0, 30.0) / 255.0;
  let c3 = vec3<f32>(255.0, 226.0, 110.0) / 255.0;
  let c4 = vec3<f32>(255.0, 255.0, 235.0) / 255.0;
  if (t < 0.25) { return mix(c0, c1, t / 0.25); }
  if (t < 0.55) { return mix(c1, c2, (t - 0.25) / 0.3); }
  if (t < 0.8) { return mix(c2, c3, (t - 0.55) / 0.25); }
  return mix(c3, c4, (t - 0.8) / 0.2);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4<f32> {
  // bilinear sample of the trail map
  let g = in.uv * vec2<f32>(f32(P.w), f32(P.h)) - 0.5;
  let b = floor(g);
  let f = g - b;
  let ix = i32(b.x);
  let iy = i32(b.y);
  let v = mix(mix(at(ix, iy), at(ix + 1, iy), f.x), mix(at(ix, iy + 1), at(ix + 1, iy + 1), f.x), f.y);
  let t = 1.0 - exp(-v / P.exposure);
  return vec4<f32>(palette(t), 1.0);
}
`

let probe = null
// { ok: true } or { ok: false, reason } with the same reasons as the galaxy
// solver: 'insecure', 'no-api', 'no-adapter'.
export function probeGpu() {
  if (!probe) {
    probe = (async () => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) return { ok: false, reason: 'insecure' }
      if (typeof navigator === 'undefined' || !navigator.gpu) return { ok: false, reason: 'no-api' }
      for (const options of [{ powerPreference: 'high-performance' }, {}]) {
        try {
          const a = await navigator.gpu.requestAdapter(options)
          if (a) return { ok: true, options }
        } catch {
          // try the next option
        }
      }
      return { ok: false, reason: 'no-adapter' }
    })()
  }
  return probe
}

// opts: { w, h, n, start, seed, offscreen, onLost }
export async function createGpuMould(canvas, opts) {
  const found = await probeGpu()
  if (!found.ok) throw new Error(found.reason)
  const adapter = await navigator.gpu.requestAdapter(found.options)
  if (!adapter) throw new Error('no-adapter')
  const { w, h } = opts
  const maxN = opts.maxN ?? opts.n
  const agentBytes = maxN * 3 * 4
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, Math.max(agentBytes, w * h * 4)),
      maxBufferSize: Math.min(adapter.limits.maxBufferSize, Math.max(agentBytes, w * h * 4)),
    },
  })
  let destroyed = false
  device.lost.then((info) => {
    if (!destroyed && opts.onLost) opts.onLost(info.message || 'the GPU device was lost')
  })
  device.pushErrorScope('validation')

  const ctx = opts.offscreen ? null : canvas.getContext('webgpu')
  const format = opts.offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat()
  if (!opts.offscreen) {
    if (!ctx) throw new Error('the canvas would not give a WebGPU context')
    ctx.configure({ device, format, alphaMode: 'opaque' })
  }

  const S = GPUBufferUsage.STORAGE
  const buf = (size, usage) => device.createBuffer({ size: Math.max(16, size), usage })
  const params = buf(64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
  const agents = buf(agentBytes, S | GPUBufferUsage.COPY_DST)
  const trails = [0, 1].map(() => buf(w * h * 4, S | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC))
  const dep = buf(w * h * 4, S | GPUBufferUsage.COPY_DST)
  const food = buf(w * h * 4, S | GPUBufferUsage.COPY_DST)

  const pipe = (code) =>
    device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } })
  const agentPipe = pipe(AGENTS)
  const absorbPipe = pipe(ABSORB)
  const diffusePipe = pipe(DIFFUSE)
  const rmod = device.createShaderModule({ code: RENDER })
  const renderPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: rmod, entryPoint: 'vs' },
    fragment: { module: rmod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  })
  const bind = (p, list) =>
    device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: list.map((b, i) => ({ binding: i, resource: { buffer: b } })) })
  // two of each, one per direction of the trail ping-pong
  const agentBG = [0, 1].map((k) => bind(agentPipe, [params, agents, trails[k], dep]))
  const absorbBG = [0, 1].map((k) => bind(absorbPipe, [params, trails[k], dep]))
  const diffuseBG = [0, 1].map((k) => bind(diffusePipe, [params, trails[k], trails[1 - k], food]))
  const renderBG = [0, 1].map((k) => bind(renderPipe, [params, trails[k]]))

  const err = await device.popErrorScope()
  if (err) throw new Error(err.message)

  let cur = 0
  let frame = 0
  let n = opts.n
  const pdata = new ArrayBuffer(64)
  const pu = new Uint32Array(pdata)
  const pf = new Float32Array(pdata)
  let exposure = 1
  let lastP = null
  const DEG = Math.PI / 180

  function writeParams(p) {
    pu[0] = w
    pu[1] = h
    pu[2] = n
    pu[3] = frame
    pf[4] = p.sensorAngle * DEG
    pf[5] = p.sensorDist
    pf[6] = p.turnAngle * DEG
    pf[7] = p.speed
    pf[8] = p.deposit
    pf[9] = 1 - p.decay
    pf[10] = p.food ?? 20
    pf[11] = DEP_SCALE
    pf[12] = exposure
    device.queue.writeBuffer(params, 0, pdata)
  }

  function reset(start = opts.start, seed = opts.seed ?? 1, count = n) {
    n = Math.min(count, maxN)
    const rand = rng(seed)
    const a = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) {
      const [x, y, t] = spawn(start, w, h, rand)
      a[3 * i] = x
      a[3 * i + 1] = y
      a[3 * i + 2] = t
    }
    device.queue.writeBuffer(agents, 0, a)
    const zero = new Float32Array(w * h)
    device.queue.writeBuffer(trails[0], 0, zero)
    device.queue.writeBuffer(trails[1], 0, zero)
    device.queue.writeBuffer(dep, 0, zero)
    cur = 0
  }
  reset()

  return {
    kind: 'gpu',
    w,
    h,
    get n() {
      return n
    },
    reset,
    setFood(mask) {
      device.queue.writeBuffer(food, 0, mask)
    },
    setExposure(e) {
      exposure = e
    },
    // Run k steps with parameters p. Each step is its own submit, so each
    // sees its own frame number (the random turns depend on it).
    step(p, k = 1) {
      lastP = p
      for (let s = 0; s < k; s++) {
        frame++
        writeParams(p)
        const enc = device.createCommandEncoder()
        const pass = enc.beginComputePass()
        pass.setPipeline(agentPipe)
        pass.setBindGroup(0, agentBG[cur])
        pass.dispatchWorkgroups(Math.ceil(n / WG))
        pass.setPipeline(absorbPipe)
        pass.setBindGroup(0, absorbBG[cur])
        pass.dispatchWorkgroups(Math.ceil((w * h) / WG))
        pass.setPipeline(diffusePipe)
        pass.setBindGroup(0, diffuseBG[cur])
        pass.dispatchWorkgroups(Math.ceil(w / 16), Math.ceil(h / 16))
        pass.end()
        device.queue.submit([enc.finish()])
        cur = 1 - cur
      }
    },
    render(target = null) {
      if ((!ctx && !target) || !lastP) return
      writeParams(lastP)
      const enc = device.createCommandEncoder()
      const view = (target ?? ctx.getCurrentTexture()).createView()
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      })
      pass.setPipeline(renderPipe)
      pass.setBindGroup(0, renderBG[cur])
      pass.draw(3)
      pass.end()
      device.queue.submit([enc.finish()])
    },
    // Render into an offscreen texture and read the pixels back (tests only:
    // headless browsers can't show a WebGPU canvas).
    async readPixels(W, H) {
      const tex = device.createTexture({ size: [W, H], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
      this.render(tex)
      const bpr = Math.ceil((W * 4) / 256) * 256
      const read = device.createBuffer({ size: bpr * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const enc = device.createCommandEncoder()
      enc.copyTextureToBuffer({ texture: tex }, { buffer: read, bytesPerRow: bpr }, [W, H])
      device.queue.submit([enc.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const src = new Uint8Array(read.getMappedRange())
      const out = new Uint8ClampedArray(W * H * 4)
      for (let y = 0; y < H; y++) out.set(src.subarray(y * bpr, y * bpr + W * 4), y * W * 4)
      read.unmap()
      read.destroy()
      tex.destroy()
      return out
    },
    // Sum of the whole trail map (copies it back to the CPU: tests only).
    async total() {
      const read = device.createBuffer({ size: w * h * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const enc = device.createCommandEncoder()
      enc.copyBufferToBuffer(trails[cur], 0, read, 0, w * h * 4)
      device.queue.submit([enc.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const a = new Float32Array(read.getMappedRange())
      let s = 0
      for (let i = 0; i < a.length; i++) s += a[i]
      read.unmap()
      read.destroy()
      return s
    },
    destroy() {
      destroyed = true
      device.destroy()
    },
  }
}
