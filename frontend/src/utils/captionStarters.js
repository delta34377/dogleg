// Starter captions for the golfer's OWN round: chips under the caption box
// right after posting (components/PostRoundModal.js) and when adding a
// caption later from the round's menu (components/RoundCard.js). A tap fills
// the box, and the golfer can change the words before saving.
//
// They're built from how the round went (a personal best, breaking 90, a
// strong back nine, birdies), written in the golfer's own voice, and kind on
// a rough day: nobody is offered a joke at their own expense.
//
// These are only for your OWN caption. Comments on a friend's round get no
// pre-written words (the founder asked for them to be removed);
// utils/commentStarters.js only holds the comment box's placeholder, Reply
// and @mention helpers.

// How many chips to show at most
export const MAX_CAPTION_STARTERS = 4

// The longest caption a round can have (the same as a comment, and what the
// score entry screen allows)
export const CAPTION_MAX_LENGTH = 280

// Captions for achievements the stats engine stamps on a round
// (rounds.achievements, database/stats_layer.sql)
const ACHIEVEMENT_CAPTIONS = {
  personal_best: 'New personal best!',
  broke_70: 'Broke 70!',
  broke_80: 'Broke 80!',
  broke_90: 'Broke 90!',
  broke_100: 'Broke 100!',
  course_pr: 'New best on this course',
  best_vs_par: 'Best round yet vs par',
  most_birdies: 'Birdies were falling',
  first_round: 'First round on Dogleg',
  rounds_milestone: 'Another one in the books',
}

// The order they're worth mentioning in, best first
const ACHIEVEMENT_ORDER = [
  'personal_best', 'broke_70', 'broke_80', 'broke_90', 'broke_100',
  'course_pr', 'best_vs_par', 'most_birdies', 'first_round', 'rounds_milestone',
]

// Dogleg Score bands (0.0-10.0): 8 is the same "Heater" line as
// components/DoglegScoreChip.js; 3 and below is a rough day
const HEATER_SCORE = 8
const ROUGH_SCORE = 3

// strokes_vs_usual is POSITIVE for a round better than the golfer's usual
const BETTER_THAN_USUAL_STROKES = 3

// How much better one nine has to be than the other to be worth a chip
const NINE_SWING = 3

// Fit any round
const EVERYDAY_CAPTIONS = ['Windy one', 'Great day with the crew', 'Perfect day for it']

// A number from a database column (numeric can arrive as a string), or null
function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// The achievement types on a round, best first. The stats engine writes
// objects ({ type, label }); a bare string is accepted too.
function achievementTypes(round) {
  const list = Array.isArray(round?.achievements) ? round.achievements : []
  const types = new Set(
    list
      .map(a => (typeof a === 'string' ? a : a && typeof a === 'object' ? a.type : null))
      .filter(type => typeof type === 'string')
  )
  return ACHIEVEMENT_ORDER.filter(type => types.has(type))
}

// Holes scored under par, when the round has hole scores and a par card.
// Works on both shapes: the saved row (scores_by_hole, course_pars) and the
// card's (holes, coursePars).
export function countBirdies(round) {
  const scores = round?.scores_by_hole ?? round?.holes
  const pars = round?.course_pars ?? round?.coursePars
  if (!Array.isArray(scores) || !Array.isArray(pars)) return 0
  let birdies = 0
  scores.forEach((value, i) => {
    const score = toNumber(value)
    const par = toNumber(pars[i])
    if (score !== null && par !== null && score > 0 && score < par) birdies += 1
  })
  return birdies
}

// 3-4 caption ideas for your own round, best fit first
export function suggestCaptions(round) {
  if (!round) return EVERYDAY_CAPTIONS.slice(0, MAX_CAPTION_STARTERS)

  const score = toNumber(round.dogleg_score)
  const vsUsual = toNumber(round.strokes_vs_usual)
  const front = toNumber(round.front9)
  const back = toNumber(round.back9)
  const rough = score !== null && score <= ROUGH_SCORE

  const picks = []
  const add = (text) => {
    if (text && !picks.includes(text)) picks.push(text)
  }

  // What the stats engine said about it (at most two, so the round's own
  // story still has room)
  achievementTypes(round).slice(0, 2).forEach(type => add(ACHIEVEMENT_CAPTIONS[type]))

  // How the round went
  if (score !== null && score >= HEATER_SCORE) {
    add("Best I've hit it in a while")
  } else if (vsUsual !== null && vsUsual >= BETTER_THAN_USUAL_STROKES) {
    add('Better than my usual')
  } else if (rough) {
    add('Tough day, good company')
  }

  // A full 18 with one nine clearly better than the other
  if (front !== null && back !== null && front > 0 && back > 0) {
    if (back <= front - NINE_SWING) add('Back nine saved me')
    else if (front <= back - NINE_SWING) add('Hot start on the front')
  }

  const birdies = countBirdies(round)
  if (birdies === 1) add('Got a birdie today')
  else if (birdies > 1) add(`${birdies} birdies today`)

  EVERYDAY_CAPTIONS.forEach(add)

  return picks.slice(0, MAX_CAPTION_STARTERS)
}
