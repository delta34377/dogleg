// Helpers for the comment box on a round card (components/RoundCard.js,
// CommentsSection): one-tap comment starters, the box's placeholder, and
// @mentions in comment text.
//
// The starters are there to make the first comment on a friend's round a
// single tap. They are chosen from what the round was (a first round, a
// personal best, a heater, a rough day, a photo), and they always cheer or
// commiserate, never mock a bad score.

// How many chips the card shows at most
export const MAX_STARTERS = 4

// Chips for achievements the stats engine stamps on a round
// (rounds.achievements, dogleg_achievements in database/stats_layer.sql).
// Celebrations only: on a rough day the card skips these (see below), so a
// course PR never sits next to "We've all been there".
const ACHIEVEMENT_STARTERS = {
  first_round: 'Welcome to Dogleg 👋',
  personal_best: 'Career day 🐐',
  best_vs_par: 'Best one yet 🏆',
  broke_70: 'Welcome to the 60s club 🤯',
  broke_80: 'Welcome to the 70s club 🎉',
  broke_90: 'Welcome to the 80s club 🎉',
  broke_100: 'Welcome to the 90s club 🎉',
  course_pr: 'New course PR ⛳',
  most_birdies: 'Birdie machine 🐦',
  rounds_milestone: "That's dedication 💪",
}

// These two fit any round, even a rough one
const ALWAYS_FITTING_ACHIEVEMENTS = new Set(['first_round', 'rounds_milestone'])

// The order achievements are worth mentioning in, best first
const ACHIEVEMENT_ORDER = [
  'first_round', 'personal_best', 'broke_70', 'broke_80', 'broke_90', 'broke_100',
  'best_vs_par', 'course_pr', 'most_birdies', 'rounds_milestone',
]

// Dogleg Score bands (0.0-10.0; DoglegScoreChip.js uses the same 9 and 8
// lines for "Career Day" and "Heater")
const CAREER_DAY_SCORE = 9
const HEATER_SCORE = 8
const SOLID_SCORE = 6.5
const ROUGH_SCORE = 3

// strokes_vs_usual is baseline minus differential, so a POSITIVE number is a
// round better than the golfer's usual (DoglegScoreChip.js reads it the same
// way: "4.0 strokes better than your usual"). Five or more better than usual
// earns the friendly sandbagger joke.
const SANDBAGGER_STROKES = 5

const PHOTO_STARTER = 'Great pic 📸'
const NICE_ROUND = 'Nice round 👏'
const HIGHLIGHT_QUESTION = 'What was the highlight?'
const COURSE_QUESTION = 'How was the course?'
const FRIENDLY_DEFAULTS = [HIGHLIGHT_QUESTION, COURSE_QUESTION]

// Every set of chips includes a question. Questions get answers, and an
// answer is what scores Back and Forth on the weekly card
// (docs/weekly_card.md). If none of the picks asks anything, the last one
// (or a new 4th one) becomes "What was the highlight?", or "How was the
// course?" if that one is already there. The chips still only fill the
// box; nothing is posted until the golfer taps Post.
function withQuestion(picks) {
  if (picks.some(text => text.includes('?'))) return picks
  const question = picks.includes(HIGHLIGHT_QUESTION) ? COURSE_QUESTION : HIGHLIGHT_QUESTION
  return picks.length < MAX_STARTERS
    ? [...picks, question]
    : [...picks.slice(0, MAX_STARTERS - 1), question]
}

// A number from a database column (numeric can arrive as a string), or null
function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// The achievement types on a round, in ACHIEVEMENT_ORDER. Anything that
// isn't the shape the stats engine writes is ignored.
function achievementTypes(round) {
  const list = Array.isArray(round?.achievements) ? round.achievements : []
  const types = new Set(
    list
      .map(a => (a && typeof a === 'object' && typeof a.type === 'string' ? a.type : null))
      .filter(Boolean)
  )
  return ACHIEVEMENT_ORDER.filter(type => types.has(type))
}

// 3-4 one-tap comments for someone else's round, best fit first. Your own
// round gets none (nobody comments "Heater" on their own card).
export function suggestStarters(round, { isOwn = false } = {}) {
  if (!round || isOwn) return []

  const score = toNumber(round.dogleg_score)
  const vsUsual = toNumber(round.strokes_vs_usual)
  const hasPhoto = !!(round.photo || round.photo_url)
  const rough = score !== null && score <= ROUGH_SCORE

  const picks = []
  const add = (text) => {
    if (text && !picks.includes(text)) picks.push(text)
  }

  // What the stats engine said about it (at most two, so the round's own
  // story still has room)
  achievementTypes(round)
    .filter(type => !rough || ALWAYS_FITTING_ACHIEVEMENTS.has(type))
    .slice(0, 2)
    .forEach(type => add(ACHIEVEMENT_STARTERS[type]))

  // A photo is worth a word: it nudges people to keep adding them
  if (hasPhoto) add(PHOTO_STARTER)

  // How the round went for them
  if (score !== null) {
    if (score >= CAREER_DAY_SCORE) add('Career day 🐐')
    if (score >= HEATER_SCORE) {
      add('Heater 🔥')
      add('Who signed your card? 😂')
    } else if (rough) {
      add("We've all been there 💀")
      add("Shake it off, next one's yours")
    } else if (score >= SOLID_SCORE) {
      add('Solid round 💪')
    }
  }
  if (vsUsual !== null && vsUsual >= SANDBAGGER_STROKES) add('🚨 Sandbagger alert')

  // Friendly fallbacks. "Nice round" would read as sarcasm on a rough day.
  if (!rough) add(NICE_ROUND)
  FRIENDLY_DEFAULTS.forEach(add)

  return withQuestion(picks.slice(0, MAX_STARTERS))
}

// The comment box's placeholder. On someone else's round that nobody has
// commented on yet it asks for the first comment by name ("Be the first to
// tell @mike how that 84 went"); everywhere else it's the plain prompt.
export const DEFAULT_PLACEHOLDER = 'Add a comment...'

export function commentPlaceholder(round, { isOwn = false, authorUsername = null } = {}) {
  const hasComments = Array.isArray(round?.comments) && round.comments.length > 0
  if (!round || isOwn || hasComments) return DEFAULT_PLACEHOLDER

  const name = isValidUsername(authorUsername) ? authorUsername : null
  const total = toNumber(round.total ?? round.total_score)
  // Only a real gross score (the database allows 9-200)
  const score = total !== null && Number.isInteger(total) && total >= 9 && total <= 200 ? total : null

  if (name && score !== null) return `Be the first to tell @${name} how that ${score} went`
  if (name) return `Be the first to tell @${name} how it went`
  return 'Be the first to comment...'
}

// Usernames are 3-20 letters, numbers and underscores (UsernameSetup.js;
// utils/invite.js has the same rule)
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/

export function isValidUsername(username) {
  return typeof username === 'string' && USERNAME_PATTERN.test(username)
}

// An @mention: "@" plus a valid username, at the start of the text or after
// a character that can't be part of a username (so "bob@example.com" is not
// a mention), and not running on into more username characters (so a
// 25-letter "@name" isn't cut down to its first 20). The leading character is
// captured so it can be kept as plain text.
const MENTION_PATTERN = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g

// Splits comment text into plain text and @mentions, in order:
//   [{ type: 'text', value: 'nice one ' },
//    { type: 'mention', value: '@Mike', username: 'mike' }]
// `username` is lower case because the app stores usernames that way, so the
// link finds the profile however it was typed. The card turns mentions into
// profile links as React elements, never as HTML.
export function splitMentions(text) {
  if (typeof text !== 'string' || text === '') return []

  const parts = []
  let last = 0
  const pushText = (value) => {
    if (!value) return
    const prev = parts[parts.length - 1]
    if (prev && prev.type === 'text') prev.value += value
    else parts.push({ type: 'text', value })
  }

  for (const match of text.matchAll(MENTION_PATTERN)) {
    const [, before, name] = match
    const start = match.index + before.length
    pushText(text.slice(last, start))
    parts.push({ type: 'mention', value: `@${name}`, username: name.toLowerCase() })
    last = start + name.length + 1
  }
  pushText(text.slice(last))
  return parts
}

// The usernames a comment mentions, lower case, each once
export function extractMentions(text) {
  return [...new Set(splitMentions(text).filter(p => p.type === 'mention').map(p => p.username))]
}

// What tapping "Reply" puts in the box: "@mike " in front of whatever the
// golfer had started typing (once, however often they tap), kept within the
// 280-character comment limit
export const COMMENT_MAX_LENGTH = 280

export function withReplyMention(current, username) {
  if (!isValidUsername(username)) return current || ''
  const text = current || ''
  const lower = username.toLowerCase()
  if (extractMentions(text).includes(lower)) return text
  const draft = text.trim()
  return `@${username} ${draft}`.slice(0, COMMENT_MAX_LENGTH)
}
