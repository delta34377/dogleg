// "Copy for group chat" (components/ShareModal.js): a round as plain text
// that reads the same in iMessage, WhatsApp, Slack or any other chat app,
// with one coloured square per hole, Wordle-style:
//
//   Dogleg · Bethpage Black · 84 (+12) · 🐶 7.8/10
//   🟩🟨🟩🟦🟨🟩🟨🟥🟩
//   🟩🟩🟨🟨🟩🟦🟩🟨🟩
//   https://www.dogleg.io/rounds/ABC123?via=mike&ch=share
//
// 🟦 birdie or better, 🟩 par, 🟨 bogey, 🟥 double bogey or worse, and ⬜ for
// a hole we can't colour (no score on it, or no par on the card). Each nine
// gets its own line and a nine with no scores is left out. A round entered
// as a total, or on a course with no scorecard, gets no grid at all: the
// numbers line and the link still make a good message.
//
// Pure functions, no React, so the tests can pin the exact text.

import { getDisplayName } from './courseNameUtils'
import { calculateVsPar, cardFor } from './roundHelpers'

export const HOLE_SQUARES = {
  birdie: '🟦', // birdie or better
  par: '🟩',
  bogey: '🟨',
  double: '🟥', // double bogey or worse
  unknown: '⬜', // no score on the hole, or no par for it
}

// A hole score the database would accept (1-20 strokes), or null
function toStrokes(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null
}

// The square for one hole
export function holeSquare(score, par) {
  const strokes = toStrokes(score)
  const p = Number(par)
  if (strokes === null || par === null || par === undefined || !Number.isInteger(p) || p <= 0) {
    return HOLE_SQUARES.unknown
  }
  const diff = strokes - p
  if (diff <= -1) return HOLE_SQUARES.birdie
  if (diff === 0) return HOLE_SQUARES.par
  if (diff === 1) return HOLE_SQUARES.bogey
  return HOLE_SQUARES.double
}

// Cards come in both spellings (a normalized card round or a database row)
const holesOf = (round) => {
  const holes = round?.holes ?? round?.scores_by_hole
  return Array.isArray(holes) ? holes.slice(0, 18) : []
}
const parsOf = (round) => round?.coursePars ?? round?.course_pars

// The grid as lines of nine squares: [] (no hole scores or no scorecard),
// one line (a nine) or two (front and back)
export function emojiGrid(round) {
  const holes = holesOf(round)
  const card = cardFor(parsOf(round))
  if (!card) return []

  const lines = []
  for (const start of [0, 9]) {
    const nine = Array.from({ length: 9 }, (_, i) => holes[start + i])
    if (!nine.some(score => toStrokes(score) !== null)) continue
    lines.push(nine.map((score, i) => holeSquare(score, card[start + i])).join(''))
  }
  return lines
}

// True when the round covers one nine: by its hole scores when it has them,
// otherwise by what the database worked out or which nine totals are there.
// (StatStrip in RoundCard.js and the share image read it the same way.)
function isNineHoleRound(round) {
  const holes = holesOf(round)
  if (holes.some(score => toStrokes(score) !== null)) {
    const front = holes.slice(0, 9).some(score => toStrokes(score) !== null)
    const back = holes.slice(9, 18).some(score => toStrokes(score) !== null)
    return front !== back
  }
  if (round.holes_played === 9) return true
  if (round.holes_played === 18) return false
  return !!round.front9 !== !!round.back9
}

// One line of plain text: no newlines or runs of spaces from a course name
const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim()

// "Dogleg · Bethpage Black · 84 (+12) · 🐶 7.8/10". `golfer` (a username)
// names whose round it is when you share someone else's, so a friend's 84
// never reads as yours: "Dogleg · @mike · Bethpage Black · 84 (+12)".
export function groupChatHeadline(round, { golfer = null } = {}) {
  const parts = ['Dogleg']
  if (golfer) parts.push(`@${golfer}`)

  // (left out when we don't know it: "Unknown Course" reads oddly in a chat)
  const courseName = oneLine(getDisplayName({
    course_name: round.course_name,
    club_name: round.club_name,
  }) || '')
  if (courseName && courseName !== 'Unknown Course') parts.push(courseName)

  const totalValue = round.total ?? round.total_score
  const total = Number(totalValue)
  if (totalValue !== null && totalValue !== undefined && totalValue !== '' && Number.isFinite(total)) {
    // The same vs-par as the round card and the share image
    const vsPar = calculateVsPar({
      ...round,
      total,
      holes: holesOf(round),
      coursePars: parsOf(round),
    })
    parts.push(vsPar ? `${total} (${vsPar})` : String(total))
  }

  if (isNineHoleRound(round)) parts.push('9 holes')

  const score = Number(round.dogleg_score)
  if (round.dogleg_score !== null && round.dogleg_score !== undefined && round.dogleg_score !== '' && Number.isFinite(score)) {
    parts.push(`🐶 ${score.toFixed(1)}/10`)
  }

  return parts.join(' · ')
}

// The whole message: headline, the grid (when there is one) and the link
export function buildGroupChatText({ round, shareUrl = '', golfer = null }) {
  if (!round || typeof round !== 'object') return shareUrl || ''
  const lines = [groupChatHeadline(round, { golfer }), ...emojiGrid(round)]
  if (shareUrl) lines.push(shareUrl)
  return lines.join('\n')
}
