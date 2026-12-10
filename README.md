# From two stars to a million: building the Milky Way

An interactive write-up of building a galaxy simulator from scratch, with ten live simulators embedded in the article: a two-body orbit, Euler vs leapfrog, softening, a Barnes-Hut tree you can watch, and galaxy-scale runs (dark matter and the rotation curve, spiral arms, a million stars, the Milky Way meeting Andromeda) on the GPU with WebGPU.

The Python reference implementation, figures and halo fit live in [k4ranC/n-body-gravity-simulator](https://github.com/k4ranC/n-body-gravity-simulator).

## Run it

```
npm install
npm run dev      # http://localhost:4321
npm test         # physics tests
npm run build    # static site in dist/
```

Needs Node 22.23 or newer.

## How it's put together

| Path | What's there |
| --- | --- |
| `src/pages/posts/milky-way.mdx` | The article. Markdown with LaTeX maths and React simulators dropped in between paragraphs |
| `src/components/` | One React component per simulator, plus shared UI and a small SVG chart |
| `src/sims/engine/` | Small-N engine: flat typed arrays, direct summation, Euler / semi-implicit Euler / leapfrog, Barnes-Hut quadtree |
| `src/sims/galaxy/model.js` | Milky Way model (exponential disk, Hernquist bulge, Plummer halo fitted to Eilers et al. 2019) and initial conditions |
| `src/sims/galaxy/pmCpu.js` | Particle-mesh galaxy solver on the CPU (fallback, and what the tests run) |
| `src/sims/galaxy/gpu.js` | The same solver as WebGPU compute shaders, plus an HDR point renderer |
| `tests/` | Node tests for the physics; `tests/gpu/check.html` compares GPU and CPU results |

Built with [Astro](https://astro.build) (static output, each simulator hydrates only when scrolled into view), React and KaTeX. No physics or graphics libraries.

## Checking the GPU solver

Serve the repo root and open `tests/gpu/check.html?n=20000&steps=20&grid=48` in a WebGPU browser. It runs the same galaxy on the GPU and CPU and reports the RMS difference in positions (about 1e-4 kpc). It also works headless:

```
google-chrome --headless=new --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader ...
```

Canvas presentation doesn't work in headless Chrome, so the check page renders offscreen.

## Deploying

On Vercel: Add New Project, import this repo, keep the Astro preset. Every push to `main` deploys; every branch gets a preview URL.
