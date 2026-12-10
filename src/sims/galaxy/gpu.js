// WebGPU back end: the same four stages as pmCpu.js, as compute shaders,
// plus a render pass that draws every star as a soft additive sprite.
//
// WGSL has no atomic add for floats, so the deposit stage adds mass as
// fixed-point integers: each star's mass is split into MASS_SCALE units.

import { G } from './model.js'
import { externalAccel, stepPotentials } from './scene.js'

const MASS_SCALE = 256 // 1M stars * 256 still fits in an i32 even if all land in one cell
const WG = 256

const COMMON = /* wgsl */ `
struct Params {
  n: u32, grid: u32, kick: f32, dt: f32,
  drift: f32, boxL: f32, x0: f32, y0: f32,
  G: f32, eps2: f32, starMass: f32, massScale: f32,
  monoMass: f32, cx: f32, cy: f32, pad: f32,
  p0: vec4<f32>,  // centre x, y, bulge mass, bulge scale
  h0: vec4<f32>,  // halo mass, halo scale
  p1: vec4<f32>,
  h1: vec4<f32>,
}
@group(0) @binding(0) var<uniform> P: Params;
`

const DEPOSIT = COMMON + /* wgsl */ `
@group(0) @binding(1) var<storage, read> pos: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read_write> gridI: array<atomic<i32>>;

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.n) { return; }
  let h = P.boxL / f32(P.grid);
  let g = (pos[i] - vec2<f32>(P.x0, P.y0)) / h - vec2<f32>(0.5, 0.5);
  let b = floor(g);
  let f = g - b;
  let ix = i32(b.x);
  let iy = i32(b.y);
  let n = i32(P.grid);
  for (var dy = 0; dy < 2; dy++) {
    let cy = iy + dy;
    if (cy < 0 || cy >= n) { continue; }
    let wy = select(1.0 - f.y, f.y, dy == 1);
    for (var dx = 0; dx < 2; dx++) {
      let cx = ix + dx;
      if (cx < 0 || cx >= n) { continue; }
      let w = wy * select(1.0 - f.x, f.x, dx == 1);
      atomicAdd(&gridI[cy * n + cx], i32(round(w * P.massScale)));
    }
  }
}
`

const MESH = COMMON + /* wgsl */ `
@group(0) @binding(1) var<storage, read> gridR: array<i32>;
@group(0) @binding(2) var<storage, read_write> acc: array<vec2<f32>>;
var<workgroup> tile: array<vec3<f32>, ${WG}>;

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let n = P.grid;
  let nCell = n * n;
  let i = gid.x;
  let h = P.boxL / f32(n);
  let pi = vec2<f32>(f32(i % n), f32(i / n)) * h;
  let mUnit = P.starMass / P.massScale;
  var a = vec2<f32>(0.0, 0.0);
  for (var t = 0u; t < nCell; t += ${WG}u) {
    let j = t + lid.x;
    var q = vec3<f32>(0.0, 0.0, 0.0);
    if (j < nCell) {
      q = vec3<f32>(f32(j % n) * h, f32(j / n) * h, f32(gridR[j]) * mUnit);
    }
    tile[lid.x] = q;
    workgroupBarrier();
    for (var k = 0u; k < ${WG}u; k++) {
      let c = tile[k];
      let d = c.xy - pi;
      let r2 = dot(d, d) + P.eps2;
      let inv = inverseSqrt(r2);
      a += d * (c.z * inv * inv * inv);
    }
    workgroupBarrier();
  }
  if (i < nCell) { acc[i] = a * P.G; }
}
`

const UPDATE = COMMON + /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> pos: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read_write> vel: array<vec2<f32>>;
@group(0) @binding(3) var<storage, read> acc: array<vec2<f32>>;

fn meshAccel(p: vec2<f32>) -> vec2<f32> {
  let n = i32(P.grid);
  let h = P.boxL / f32(P.grid);
  let g = (p - vec2<f32>(P.x0, P.y0)) / h - vec2<f32>(0.5, 0.5);
  let b = floor(g);
  let ix = i32(b.x);
  let iy = i32(b.y);
  if (ix < 0 || iy < 0 || ix + 1 >= n || iy + 1 >= n) {
    let d = p - vec2<f32>(P.cx, P.cy);
    let r2 = dot(d, d) + P.eps2;
    return -P.G * P.monoMass * d / (r2 * sqrt(r2));
  }
  let f = g - b;
  let k = iy * n + ix;
  return mix(mix(acc[k], acc[k + 1], f.x), mix(acc[k + n], acc[k + n + 1], f.x), f.y);
}

fn smoothAccel(p: vec2<f32>, c: vec4<f32>, h: vec4<f32>) -> vec2<f32> {
  let d = p - c.xy;
  let r = length(d) + 1e-6;
  let ab = c.z / ((r + c.w) * (r + c.w));
  let ah = h.x * r / pow(r * r + h.y * h.y, 1.5);
  return -P.G * (ab + ah) * d / r;
}

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.n) { return; }
  let p = pos[i];
  let a = meshAccel(p) + smoothAccel(p, P.p0, P.h0) + smoothAccel(p, P.p1, P.h1);
  let v = vel[i] + a * (P.dt * P.kick);
  vel[i] = v;
  pos[i] = p + v * (P.dt * P.drift);
}
`

const RENDER = /* wgsl */ `
struct Cam { center: vec2<f32>, scale: vec2<f32>, tilt: f32, size: f32, bright: f32, paint: f32 }
@group(0) @binding(0) var<uniform> C: Cam;
@group(0) @binding(1) var<storage, read> pos: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> col: array<u32>;

struct VOut { @builtin(position) p: vec4<f32>, @location(0) uv: vec2<f32>, @location(1) c: vec3<f32> }

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2<f32>, 6>(vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
  let uv = corners[vi];
  var q = pos[ii] - C.center;
  q.y = q.y * C.tilt;
  var o: VOut;
  // sprite size is given in clip-space y units; scale x by the aspect ratio
  o.p = vec4<f32>(q * C.scale + uv * vec2<f32>(C.size * C.scale.x / C.scale.y, C.size), 0.0, 1.0);
  o.uv = uv;
  let c = unpack4x8unorm(col[ii]).rgb;
  o.c = select(vec3<f32>(1.0, 1.0, 1.0), c, C.paint > 0.5);
  return o;
}

@fragment
fn fs(i: VOut) -> @location(0) vec4<f32> {
  let r2 = dot(i.uv, i.uv);
  if (r2 > 1.0) { discard; }
  var w = 1.0;
  if (C.paint > 0.5) { w = exp(-4.0 * r2); }
  let c = i.c * (w * C.bright);
  return vec4<f32>(c, 1.0);
}
`

// Second pass: the stars are added up in a floating-point image (so a dense
// centre doesn't clip), then squeezed into the screen's range here.
const TONEMAP = /* wgsl */ `
@group(0) @binding(0) var img: texture_2d<f32>;
@group(0) @binding(1) var<uniform> E: vec4<f32>; // exposure, paint
@vertex
fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4<f32> {
  var p = array<vec2<f32>, 3>(vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  return vec4<f32>(p[vi], 0.0, 1.0);
}
@fragment
fn fs(@builtin(position) fc: vec4<f32>) -> @location(0) vec4<f32> {
  let c = textureLoad(img, vec2<i32>(fc.xy), 0).rgb;
  if (E.y > 0.5) {
    return vec4<f32>(vec3<f32>(1.0) - exp(-E.x * c), 1.0);
  }
  return vec4<f32>(min(c * E.x * 0.5, vec3<f32>(1.0)), 1.0);
}
`

// What the solver needs from an adapter: three storage buffers in one compute
// pass, two read by the vertex shader, and 256-thread workgroups.
function adapterUsable(a) {
  const L = a.limits
  if (L.maxStorageBuffersPerShaderStage < 3) return false
  if (L.maxComputeInvocationsPerWorkgroup < WG || L.maxComputeWorkgroupSizeX < WG) return false
  if ('maxStorageBuffersInVertexStage' in L && L.maxStorageBuffersInVertexStage < 2) return false
  return true
}

// Try the fast GPU first, then whatever the browser offers, then the
// "compatibility" WebGPU that runs on older OpenGL ES / D3D11 devices.
const ADAPTER_OPTIONS = [{ powerPreference: 'high-performance' }, {}, { featureLevel: 'compatibility' }]

let probe = null
// Resolves to { ok: true, options } or { ok: false, reason } where reason is
// 'insecure' (page isn't https), 'no-api' (browser has no WebGPU),
// 'no-adapter' (WebGPU exists but gave us no GPU) or 'limits' (GPU too small).
export function probeGpu() {
  if (!probe) {
    probe = (async () => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) return { ok: false, reason: 'insecure' }
      if (typeof navigator === 'undefined' || !navigator.gpu) return { ok: false, reason: 'no-api' }
      let sawAdapter = false
      for (const options of ADAPTER_OPTIONS) {
        try {
          const a = await navigator.gpu.requestAdapter(options)
          if (!a) continue
          sawAdapter = true
          if (adapterUsable(a)) return { ok: true, options }
        } catch {
          // an option this browser doesn't understand: try the next one
        }
      }
      return { ok: false, reason: sawAdapter ? 'limits' : 'no-adapter' }
    })()
  }
  return probe
}

export async function gpuAvailable() {
  return (await probeGpu()).ok
}

// opts.offscreen: render into a texture instead of the canvas (used by the
// headless tests, where canvas presentation isn't available).
// opts.onLost(message): called if the GPU goes away while running.
export async function createGpuSolver(scene, canvas, opts = {}) {
  const found = await probeGpu()
  const adapter = await navigator.gpu.requestAdapter(found.options ?? ADAPTER_OPTIONS[0])
  if (!adapter) throw new Error('No WebGPU adapter')
  const requiredLimits = {
    maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 256 * 1024 * 1024),
    maxBufferSize: Math.min(adapter.limits.maxBufferSize, 256 * 1024 * 1024),
  }
  if ('maxStorageBuffersInVertexStage' in adapter.limits) requiredLimits.maxStorageBuffersInVertexStage = 2
  const device = await adapter.requestDevice({ requiredLimits })
  let destroyed = false
  device.lost.then((info) => {
    console.warn('WebGPU device lost:', info.message)
    if (!destroyed && opts.onLost) opts.onLost(info.message || 'the GPU device was lost')
  })
  device.pushErrorScope('internal')
  device.pushErrorScope('validation')
  device.pushErrorScope('out-of-memory')
  const offscreen = !!opts.offscreen
  const ctx = offscreen ? null : canvas.getContext('webgpu')
  const format = offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat()
  if (!offscreen && !ctx) {
    destroyed = true
    device.destroy()
    throw new Error('the canvas would not give a WebGPU context')
  }
  if (ctx) ctx.configure({ device, format, alphaMode: 'opaque' })
  const target = offscreen
    ? device.createTexture({ size: [canvas.width, canvas.height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC })
    : null

  const S = GPUBufferUsage.STORAGE
  const CD = GPUBufferUsage.COPY_DST
  const CS = GPUBufferUsage.COPY_SRC
  const n = scene.n
  const nCell = scene.grid * scene.grid
  const buf = (size, usage) => device.createBuffer({ size: Math.max(16, size), usage })
  const posBuf = buf(8 * n, S | CD | CS)
  const velBuf = buf(8 * n, S | CD | CS)
  const colBuf = buf(4 * n, S | CD)
  const gridBuf = buf(4 * nCell, S | CD)
  const accBuf = buf(8 * nCell, S)
  const paramBuf = buf(128, GPUBufferUsage.UNIFORM | CD)
  const camBuf = buf(32, GPUBufferUsage.UNIFORM | CD)
  device.queue.writeBuffer(posBuf, 0, scene.pos)
  device.queue.writeBuffer(velBuf, 0, scene.vel)
  device.queue.writeBuffer(colBuf, 0, scene.color)

  const pipe = (code) =>
    device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } })
  const depositP = pipe(DEPOSIT)
  const meshP = pipe(MESH)
  const updateP = pipe(UPDATE)
  const bind = (p, bufs) =>
    device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: bufs.map((b, i) => ({ binding: i, resource: { buffer: b } })) })
  const depositB = bind(depositP, [paramBuf, posBuf, gridBuf])
  const meshB = bind(meshP, [paramBuf, gridBuf, accBuf])
  const updateB = bind(updateP, [paramBuf, posBuf, velBuf, accBuf])

  const rmod = device.createShaderModule({ code: RENDER })
  const renderP = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: rmod, entryPoint: 'vs' },
    fragment: {
      module: rmod,
      entryPoint: 'fs',
      targets: [{ format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } }],
    },
    primitive: { topology: 'triangle-list' },
  })
  const renderB = bind(renderP, [camBuf, posBuf, colBuf])

  const tmod = device.createShaderModule({ code: TONEMAP })
  const toneP = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: tmod, entryPoint: 'vs' },
    fragment: { module: tmod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  })
  const expBuf = buf(16, GPUBufferUsage.UNIFORM | CD)
  // Any shader or buffer that failed to build shows up here: throw, so the
  // page falls back to the CPU instead of showing a black box.
  for (let k = 0; k < 3; k++) {
    const err = await device.popErrorScope()
    if (err) {
      destroyed = true
      device.destroy()
      throw new Error(err.message)
    }
  }
  device.addEventListener('uncapturederror', (e) => console.error('WebGPU:', e.error.message))
  let accum = null
  let toneB = null
  function ensureAccum() {
    if (accum && accum.width === canvas.width && accum.height === canvas.height) return
    if (accum) accum.destroy()
    accum = device.createTexture({ size: [canvas.width, canvas.height], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
    toneB = device.createBindGroup({ layout: toneP.getBindGroupLayout(0), entries: [{ binding: 0, resource: accum.createView() }, { binding: 1, resource: { buffer: expBuf } }] })
  }

  const params = new ArrayBuffer(128)
  const pu = new Uint32Array(params)
  const pf = new Float32Array(params)
  function writeParams(kick, drift) {
    const s = scene
    pu[0] = n
    pu[1] = s.grid
    pf[2] = kick
    pf[3] = s.dt
    pf[4] = drift
    pf[5] = s.boxL
    pf[6] = s.center[0] - s.boxL / 2
    pf[7] = s.center[1] - s.boxL / 2
    pf[8] = G
    pf[9] = s.eps * s.eps
    pf[10] = s.mStar
    pf[11] = MASS_SCALE
    pf[12] = s.mStar * n
    pf[13] = s.center[0]
    pf[14] = s.center[1]
    const pots = s.potentials
    for (let k = 0; k < 2; k++) {
      const p = pots[k]
      const o = 16 + 8 * k
      pf[o] = p ? p.x : 0
      pf[o + 1] = p ? p.y : 0
      pf[o + 2] = p ? p.bulgeM : 0
      pf[o + 3] = p ? p.bulgeA : 1
      pf[o + 4] = p ? p.haloM * p.haloFrac : 0
      pf[o + 5] = p ? p.haloA : 1
      pf[o + 6] = 0
      pf[o + 7] = 0
    }
    device.queue.writeBuffer(paramBuf, 0, params)
  }

  const groupsStars = Math.ceil(n / WG)
  const groupsCells = Math.ceil(nCell / WG)
  function encodeForce(enc) {
    enc.clearBuffer(gridBuf)
    const c = enc.beginComputePass()
    c.setPipeline(depositP)
    c.setBindGroup(0, depositB)
    c.dispatchWorkgroups(groupsStars)
    c.setPipeline(meshP)
    c.setBindGroup(0, meshB)
    c.dispatchWorkgroups(groupsCells)
    c.end()
  }
  function encodeUpdate(enc) {
    const c = enc.beginComputePass()
    c.setPipeline(updateP)
    c.setBindGroup(0, updateB)
    c.dispatchWorkgroups(groupsStars)
    c.end()
  }

  let started = false
  function step(steps = 1) {
    for (let k = 0; k < steps; k++) {
      if (!started) {
        writeParams(-0.5, 0)
        const e0 = device.createCommandEncoder()
        encodeForce(e0)
        encodeUpdate(e0)
        device.queue.submit([e0.finish()])
        started = true
      }
      writeParams(1, 1)
      const enc = device.createCommandEncoder()
      encodeForce(enc)
      encodeUpdate(enc)
      device.queue.submit([enc.finish()])
      stepPotentials(scene, scene.dt)
      scene.time += scene.dt
    }
  }

  const cam = new Float32Array(8)
  function render(view) {
    const w = canvas.width
    const h = canvas.height
    cam[0] = view.cx
    cam[1] = view.cy
    // world units -> clip space
    cam[2] = (2 * view.zoom) / w
    cam[3] = (2 * view.zoom) / h
    cam[4] = Math.cos(view.tilt)
    cam[5] = (view.paint ? 1.6 : 0.75) * (view.size ?? 1) * (2 / h) * (window.devicePixelRatio || 1)
    cam[6] = view.bright
    cam[7] = view.paint ? 1 : 0
    device.queue.writeBuffer(camBuf, 0, cam)
    device.queue.writeBuffer(expBuf, 0, new Float32Array([view.exposure ?? 1, view.paint ? 1 : 0, 0, 0]))
    ensureAccum()
    const enc = device.createCommandEncoder()
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: accum.createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
    })
    pass.setPipeline(renderP)
    pass.setBindGroup(0, renderB)
    pass.draw(6, n)
    pass.end()
    const tone = enc.beginRenderPass({
      colorAttachments: [{ view: (target ?? ctx.getCurrentTexture()).createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
    })
    tone.setPipeline(toneP)
    tone.setBindGroup(0, toneB)
    tone.draw(3)
    tone.end()
    device.queue.submit([enc.finish()])
  }

  // Copy (some of) the stars back to the CPU, e.g. to measure the rotation curve.
  let reading = false
  async function readback(count = n) {
    if (reading) return null
    reading = true
    const bytes = 8 * Math.min(count, n)
    const sp = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | CD })
    const sv = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | CD })
    const enc = device.createCommandEncoder()
    enc.copyBufferToBuffer(posBuf, 0, sp, 0, bytes)
    enc.copyBufferToBuffer(velBuf, 0, sv, 0, bytes)
    device.queue.submit([enc.finish()])
    try {
      await Promise.all([sp.mapAsync(GPUMapMode.READ), sv.mapAsync(GPUMapMode.READ)])
      const pos = new Float32Array(sp.getMappedRange().slice(0))
      const vel = new Float32Array(sv.getMappedRange().slice(0))
      return { pos, vel, count: bytes / 8 }
    } finally {
      sp.destroy()
      sv.destroy()
      reading = false
    }
  }

  // Test helper: read the offscreen image back as RGBA bytes.
  async function readPixels() {
    const w = canvas.width
    const h = canvas.height
    const bpr = Math.ceil((4 * w) / 256) * 256
    const out = device.createBuffer({ size: bpr * h, usage: GPUBufferUsage.MAP_READ | CD })
    const enc = device.createCommandEncoder()
    enc.copyTextureToBuffer({ texture: target }, { buffer: out, bytesPerRow: bpr }, [w, h])
    device.queue.submit([enc.finish()])
    await out.mapAsync(GPUMapMode.READ)
    const src = new Uint8Array(out.getMappedRange())
    const px = new Uint8Array(4 * w * h)
    for (let y = 0; y < h; y++) px.set(src.subarray(y * bpr, y * bpr + 4 * w), 4 * w * y)
    out.destroy()
    return px
  }

  function setColors(color) {
    device.queue.writeBuffer(colBuf, 0, color)
  }

  async function finish() {
    await device.queue.onSubmittedWorkDone()
  }

  function destroy() {
    for (const b of [posBuf, velBuf, colBuf, gridBuf, accBuf, paramBuf, camBuf, expBuf]) b.destroy()
    if (accum) accum.destroy()
    if (target) target.destroy()
    destroyed = true
    device.destroy()
  }

  return { kind: 'gpu', scene, step, render, readback, readPixels, setColors, finish, destroy, device }
}

// Used by tests to compare a star's acceleration on CPU and GPU.
export { externalAccel }
