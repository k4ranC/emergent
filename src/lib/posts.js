// All posts, newest first. A post is any .mdx file in src/pages/posts/ with
// this frontmatter:
//
//   layout: ../../layouts/Post.astro
//   title, description        headline and one-line dek
//   summary                   card text on the home page (falls back to description)
//   kicker                    small line above the title
//   date                      how the date reads, e.g. 'December 2026'
//   published                 ISO date, used for ordering: '2026-12-10'
//   readingTime               e.g. '20 minute read, 6 simulations'
//   tags                      ids from src/lib/tags.js
//   cover                     image under public/, 3:2, e.g. '/covers/milky-way.jpg'
//   draft: true               optional: built, but left off the home and tag pages
const modules = import.meta.glob('../pages/posts/*.mdx', { eager: true })

export const posts = Object.entries(modules)
  .map(([file, mod]) => ({
    ...mod.frontmatter,
    slug: file.split('/').pop().replace(/\.mdx$/, ''),
    url: `/posts/${file.split('/').pop().replace(/\.mdx$/, '')}/`,
    tags: mod.frontmatter.tags ?? [],
  }))
  .filter((p) => !p.draft)
  .sort((a, b) => String(b.published).localeCompare(String(a.published)))
