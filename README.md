# Notes: ideas you can play with

Karan Chugani's interactive blog. Each post is a long-form write-up of something built from scratch, with live simulations embedded between the paragraphs. Live at https://galaxy-blog.vercel.app/.

| Post | Sims |
| --- | --- |
| [From two stars to a million: building the Milky Way](https://galaxy-blog.vercel.app/posts/milky-way/) | Two-body orbit, Euler vs leapfrog, softening, a Barnes-Hut tree, and galaxy-scale runs on the GPU with WebGPU. Python reference in [k4ranC/n-body-gravity-simulator](https://github.com/k4ranC/n-body-gravity-simulator) |

## Run it

```
npm install
npm run dev      # http://localhost:4321
npm test         # simulation tests
npm run build    # static site in dist/
```

Needs Node 22.23 or newer.

## How it's put together

| Path | What's there |
| --- | --- |
| `src/pages/posts/<slug>.mdx` | One file per post: Markdown with LaTeX maths and React simulators dropped in between paragraphs. The URL is `/posts/<slug>/` |
| `src/sims/<slug>/` | That post's simulator components and the engine code behind them |
| `src/components/` | Shared by every post: `ui.jsx` (sim frame, sliders, buttons, animation hooks), `LineChart.jsx`, the home page cards |
| `src/lib/posts.js` | Collects every post for the home page; the frontmatter fields a post needs are listed at the top |
| `src/lib/tags.js` | The topic tags, each with a page at `/tags/<id>/` |
| `src/layouts/` | `Base.astro` (header, footer, meta) and `Post.astro` (title block, tags) |
| `src/styles/global.css` | Shared styles, including the `.issue` ("What went wrong") and `.finding` boxes |
| `public/covers/` | Card images, 3:2 |
| `tests/` | Node tests for the simulation code; `tests/gpu/check.html` compares the galaxy GPU and CPU solvers |

### Adding a post

1. Write `src/pages/posts/<slug>.mdx` with the frontmatter from `src/lib/posts.js`.
2. Put its simulators in `src/sims/<slug>/` and import them in the post with `client:visible`.
3. Add a 3:2 cover to `public/covers/<slug>.jpg` and, if needed, a new tag in `src/lib/tags.js`.
4. Tests for its logic go in `tests/<slug>.test.mjs`.

Built with [Astro](https://astro.build) (static output, each simulator hydrates only when scrolled into view), React and KaTeX. No physics or graphics libraries.

## Checking the GPU solver

Serve the repo root and open `tests/gpu/check.html?n=20000&steps=20&grid=48` in a WebGPU browser. It runs the same galaxy on the GPU and CPU and reports the RMS difference in positions (about 1e-4 kpc). It also works headless:

```
google-chrome --headless=new --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader ...
```

Canvas presentation doesn't work in headless Chrome, so the check page renders offscreen.

## Deploying

On Vercel: Add New Project, import this repo, keep the Astro preset. Every push to `main` deploys; every branch gets a preview URL.
