// Each strategy is a function of the history so far:
//   move(mine, theirs, random, state) -> 'C' or 'D'
// `mine` and `theirs` are the moves made in earlier rounds of this match.
// `state` is a scratch object that lives for one match.

const last = (arr) => arr[arr.length - 1]

export const STRATEGIES = [
  {
    id: 'tft',
    name: 'Tit for Tat',
    color: '#8fc7ff',
    blurb: 'Cooperates first, then copies whatever you did last round.',
    move: (mine, theirs) => (theirs.length === 0 ? 'C' : last(theirs)),
  },
  {
    id: 'alld',
    name: 'Always Defect',
    color: '#ff7a6b',
    blurb: 'Never cooperates.',
    move: () => 'D',
  },
  {
    id: 'allc',
    name: 'Always Cooperate',
    color: '#9be89b',
    blurb: 'Never defects, whatever you do.',
    move: () => 'C',
  },
  {
    id: 'grim',
    name: 'Grim Trigger',
    color: '#c79bff',
    blurb: 'Cooperates until you defect once, then defects forever.',
    move: (mine, theirs, r, s) => {
      if (last(theirs) === 'D') s.triggered = true
      return s.triggered ? 'D' : 'C'
    },
  },
  {
    id: 'pavlov',
    name: 'Pavlov',
    color: '#ffd27a',
    blurb: 'Win-stay, lose-shift: repeats its last move if it scored 3 or 5, switches if it scored 0 or 1.',
    move: (mine, theirs) => {
      if (mine.length === 0) return 'C'
      // it "won" if the other player cooperated
      const won = last(theirs) === 'C'
      return won ? last(mine) : last(mine) === 'C' ? 'D' : 'C'
    },
  },
  {
    id: 'gtft',
    name: 'Generous Tit for Tat',
    color: '#6fe0d8',
    blurb: 'Tit for Tat, but forgives a defection one time in three.',
    move: (mine, theirs, random) => {
      if (theirs.length === 0 || last(theirs) === 'C') return 'C'
      return random() < 1 / 3 ? 'C' : 'D'
    },
  },
  {
    id: 'tf2t',
    name: 'Tit for Two Tats',
    color: '#7aa2ff',
    blurb: 'Only retaliates after you defect twice in a row.',
    move: (mine, theirs) => {
      const n = theirs.length
      return n >= 2 && theirs[n - 1] === 'D' && theirs[n - 2] === 'D' ? 'D' : 'C'
    },
  },
  {
    id: 'stft',
    name: 'Suspicious Tit for Tat',
    color: '#9fb4c8',
    blurb: 'Tit for Tat, but opens with a defection.',
    move: (mine, theirs) => (theirs.length === 0 ? 'D' : last(theirs)),
  },
  {
    id: 'joss',
    name: 'Joss',
    color: '#ffa86b',
    blurb: 'Tit for Tat that sneaks in a defection 10% of the time. Entered in Axelrod’s first tournament.',
    move: (mine, theirs, random) => {
      if (theirs.length > 0 && last(theirs) === 'D') return 'D'
      return random() < 0.1 ? 'D' : 'C'
    },
  },
  {
    id: 'prober',
    name: 'Prober',
    color: '#ff9fd0',
    blurb: 'Opens D, C, C. If you never hit back, it exploits you forever; otherwise it plays Tit for Tat.',
    move: (mine, theirs) => {
      const opening = ['D', 'C', 'C']
      const n = mine.length
      if (n < 3) return opening[n]
      // did they retaliate in rounds 2 or 3 for the opening defection?
      if (theirs[1] === 'C' && theirs[2] === 'C') return 'D'
      return last(theirs)
    },
  },
  {
    id: 'random',
    name: 'Random',
    color: '#9a9a9a',
    blurb: 'Flips a coin every round.',
    move: (mine, theirs, random) => (random() < 0.5 ? 'C' : 'D'),
  },
]

export const BY_ID = Object.fromEntries(STRATEGIES.map((s) => [s.id, s]))
export const pick = (...ids) => ids.map((id) => BY_ID[id])
