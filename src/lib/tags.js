// Every tag a post can carry. A post's frontmatter lists tag ids from here;
// each tag gets its own page at /tags/<id>/.
export const TAGS = {
  physics: { label: 'Physics', blurb: 'Gravity, orbits and the things they build.' },
  'game-theory': { label: 'Game theory', blurb: 'Strategy, cooperation and what rational players actually do.' },
  'computer-science': { label: 'Computer science', blurb: 'Algorithms, data structures and the tricks that make them fast.' },
  'emergence': { label: 'Emergence', blurb: 'Simple local rules that add up to complicated behaviour.' },
  'gpu': { label: 'GPU', blurb: 'Simulations that run on your graphics card.' },
}

export const tagLabel = (id) => TAGS[id]?.label ?? id
