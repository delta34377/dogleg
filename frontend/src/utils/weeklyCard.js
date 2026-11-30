// The Weekly Card: a six-hole social scorecard every golfer gets each Monday
// (docs/weekly_card.md is the spec). It's scored like golf with no bogeys:
// a hole you do once is par, going further is a birdie (−1), and the three
// holes you play with someone else go up to an eagle (−2). Your golf score
// never counts, so a 25-handicap earns exactly what a scratch golfer earns.
//
// This file holds the pure parts, so they can be tested on their own:
//   - the six holes and the names of the marks, tiers and titles
//   - how a card reads: "−3 thru 4", "Nov 30–Dec 6"
//   - every line of copy the card strip, the Monday reveal, the share text,
//     the progress toast, the top-bar chip, the Feed's "This week" card and
//     the Card Book show
//   - the few things remembered in this browser (open/closed, the reveal,
//     the one-time intro, what the chip's sheet last showed, the "This
//     week" card hidden for the week), always inside try/catch
// The database side is database/weekly_card.sql; the calls (and the code that
// checks the database's answers) are in services/cardService.js.
//
// Copy rule: never shame a bad week. A blank hole costs nothing, a missed
// week is never mentioned, and every line says what's possible next.

// The minus sign the card uses ("−3"), U+2212, like a tour leaderboard
export const MINUS = '−'

export const HOLES = [
  { key: 'tee', number: 1, name: 'Tee It Up', together: false },
  { key: 'gallery', number: 2, name: 'Gallery', together: false },
  { key: 'answers', number: 3, name: 'Back and Forth', together: true },
  { key: 'welcome', number: 4, name: 'Welcome Committee', together: false },
  { key: 'partners', number: 5, name: 'Playing Partners', together: true },
  { key: 'friend', number: 6, name: 'Bring a Friend', together: true },
]

export const HOLE_KEYS = HOLES.map((hole) => hole.key)

export const holeByKey = (key) => HOLES.find((hole) => hole.key === key) || null
export const holeByNumber = (number) => HOLES.find((hole) => hole.number === Number(number)) || null

// ---- Marks, tiers and titles -----------------------------------------

export const MARKS = ['par', 'birdie', 'eagle', 'ace']
export const MARK_STROKES = { par: 0, birdie: -1, eagle: -2, ace: -2 }
export const MARK_LABELS = { par: 'Par', birdie: 'Birdie', eagle: 'Eagle', ace: 'Hole-in-one' }

export const TIERS = ['signed', 'red', 'lights_out']
export const TIER_LABELS = { signed: 'Card signed', red: 'In the red', lights_out: 'Lights out' }

export const TITLES = ['regular', 'club_captain', 'clubhouse_legend']
export const TITLE_LABELS = { regular: 'Regular', club_captain: 'Club Captain', clubhouse_legend: 'Clubhouse Legend' }

// The share text's squares, in hole order (a blank hole is "none")
export const SHARE_MARKS = { par: '⚪', birdie: '⭕', eagle: '🎯', ace: '⛳', none: '⬜' }
export const SHARE_HOLE_NAMES = 'Tee · Gallery · Back & forth · Welcome · Partners · Friend'

// What the database uses when its answer leaves a rule out
// (dogleg_card_rules() in database/weekly_card.sql is the real source, and
// the founder can tune it). The copy reads every number it shows from the
// card's rules and holes, so a tuned rule shows up in the app too; these
// are only the fallback. get_weekly_card sends sign_needed (this week's),
// red_at, lights_out_at, every hole's bars (gallery_birdie ...
// partners_eagle) and posted_within_days; these defaults only fill gaps for an older
// weekly_card.sql. (sign_needed_winter here only picks this week's number
// when sign_needed is missing; the How-it-works sheet reads the database's
// own winter number, never this one.)
export const DEFAULT_RULES = {
  sign_needed: 3,
  sign_needed_winter: 2,
  red_at: -4,
  lights_out_at: -6,
  gallery_birdie: 3,
  answers_birdie: 2,
  answers_eagle: 3,
  welcome_birdie: 2,
  partners_birdie: 2,
  partners_eagle: 3,
  // How many days after a game its round may still be posted and count
  // (the post-round screen's "can this round count?")
  posted_within_days: 8,
}

// The per-hole bars the copy uses (names as in dogleg_card_rules())
export const HOLE_RULE_KEYS = ['gallery_birdie', 'answers_birdie', 'answers_eagle', 'welcome_birdie', 'partners_birdie', 'partners_eagle']

// The window events the card uses to talk across the app (no state library):
//   'dogleg:card-updated'  detail: the new card (or null: the card switched off)
//   'dogleg:card-progress' detail: progressDelta(...), for AppShell's toast
export const CARD_UPDATED_EVENT = 'dogleg:card-updated'
export const CARD_PROGRESS_EVENT = 'dogleg:card-progress'

export const isMark = (value) => MARKS.includes(value)
export const isTier = (value) => TIERS.includes(value)
export const isTitle = (value) => TITLES.includes(value)

// blank < par < birdie < eagle (an ace is the friend hole's eagle)
export const markRank = (mark) => ({ par: 1, birdie: 2, eagle: 3, ace: 3 }[mark] || 0)
// unsigned < signed < in the red < Lights out
export const tierRank = (tier) => ({ signed: 1, red: 2, lights_out: 3 }[tier] || 0)

// The tier of a card (the same rule as dogleg_card_tier): null until it's
// signed, then Lights out at −6 or better, in the red at −4 or better
export function tierFor(toPar, signed, rules = DEFAULT_RULES) {
  if (!signed) return null
  const n = Number(toPar)
  if (!Number.isFinite(n)) return 'signed'
  const lightsOutAt = Number.isFinite(Number(rules?.lights_out_at)) ? Number(rules.lights_out_at) : DEFAULT_RULES.lights_out_at
  const redAt = Number.isFinite(Number(rules?.red_at)) ? Number(rules.red_at) : DEFAULT_RULES.red_at
  if (n <= lightsOutAt) return 'lights_out'
  if (n <= redAt) return 'red'
  return 'signed'
}

// ---- Small helpers ----------------------------------------------------

// A whole number of 0 or more (anything else is 0)
const count = (value) => {
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}
// The database's count when it sent one, else `fallback` (the rule's own
// number, so a mark with a missing count still reads sensibly). Never a
// floor: after the founder lowers a bar, a birdie at 2 friends says 2.
const countOr = (value, fallback) => {
  const n = count(value)
  return n > 0 ? n : Math.max(1, count(fallback))
}

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many)

// "a", "a and b", "a, b and c"
function listJoin(parts) {
  const list = parts.filter(Boolean)
  if (list.length <= 1) return list[0] || ''
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

// "@mike", "@mike and @sara", "@mike, @sara and 2 more", or "2 golfers"
// when the database sent counts but no names
export function namesText(who, n, noun = 'golfer') {
  const names = (Array.isArray(who) ? who : [])
    .filter((name) => typeof name === 'string' && name)
    .slice(0, 3)
    .map((name) => `@${name}`)
  const total = Math.max(count(n), names.length)
  if (names.length === 0) return `${total || 1} ${plural(total || 1, noun)}`
  const extra = total - names.length
  return listJoin(extra > 0 ? [...names, `${extra} more`] : names)
}

// How many more of something the next mark needs: the database's
// holes[].next.need, else worked out here
function needOf(hole, fallback) {
  const need = count(hole?.next?.need)
  return need > 0 ? need : Math.max(1, fallback)
}

const roundPath = (hint) => {
  const code = hint?.short_code || hint?.round_id
  return code ? `/rounds/${encodeURIComponent(code)}` : null
}

// ---- Numbers and dates ------------------------------------------------

// 0 → "E", −3 → "−3" (U+2212), and (never on a card, but just in case) "+1"
export function formatToPar(n) {
  const v = Math.trunc(Number(n))
  if (!Number.isFinite(v) || v === 0) return 'E'
  return v < 0 ? `${MINUS}${Math.abs(v)}` : `+${v}`
}

// "−2 thru 3": the score so far and how many holes have a mark
export function thruText(card) {
  return `${formatToPar(card?.to_par)} thru ${Math.min(6, count(card?.thru))}`
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

// "2026-11-30" → { y: 2026, m: 11, d: 30 }, or null. Read by hand: new
// Date('2026-11-30') is UTC midnight, which is the day before west of
// Greenwich (see utils/dateFormat.js).
export function parseWeekDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').slice(0, 10))
  if (!match) return null
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const check = new Date(Date.UTC(y, m - 1, d))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null
  return { y, m, d }
}

// The date `days` after a y-m-d date, as { y, m, d } (calendar arithmetic
// in UTC, so no clock change can move it)
function addDays(parts, days) {
  const date = new Date(Date.UTC(parts.y, parts.m - 1, parts.d + days))
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() }
}

export const isWinterMonth = (month) => [12, 1, 2].includes(Number(month))

// A week belongs to the season (year) and month of its Thursday, like
// /recap: the week of Dec 28 2026 – Jan 3 2027 is in 2026
export function seasonOfWeek(weekStart) {
  const parts = parseWeekDate(weekStart)
  return parts ? addDays(parts, 3).y : null
}

export function monthOfWeek(weekStart) {
  const parts = parseWeekDate(weekStart)
  return parts ? addDays(parts, 3).m : null
}

// Winter rules: any week whose Thursday falls in December, January or February
export function isWinterWeek(weekStart) {
  const month = monthOfWeek(weekStart)
  return month !== null && isWinterMonth(month)
}

// Monday to Sunday: "Nov 30–Dec 6", "Dec 7–13", "Dec 28–Jan 3"
export function weekRange(weekStart) {
  const start = parseWeekDate(weekStart)
  if (!start) return ''
  const end = addDays(start, 6)
  const from = `${MONTH_SHORT[start.m - 1]} ${start.d}`
  return start.m === end.m ? `${from}–${end.d}` : `${from}–${MONTH_SHORT[end.m - 1]} ${end.d}`
}

// A bag tag's month: "Nov", or "Dec ❄️" for the winter months
export function bagTagLabel(month) {
  const m = Number(month)
  if (!Number.isInteger(m) || m < 1 || m > 12) return ''
  return `${MONTH_SHORT[m - 1]}${isWinterMonth(m) ? ' ❄️' : ''}`
}

// ---- The card strip (in the "This week" sheet) -----------------------

// The card's rules, with DEFAULT_RULES for anything missing or odd (the
// *_at scores are below 0; every other number is above 0). sign_needed is
// this week's: the winter number in a winter week.
export function rulesOf(card) {
  const given = card?.rules && typeof card.rules === 'object' ? card.rules : {}
  const out = { ...DEFAULT_RULES, sign_needed: card?.winter ? DEFAULT_RULES.sign_needed_winter : DEFAULT_RULES.sign_needed }
  for (const key of Object.keys(DEFAULT_RULES)) {
    const value = given[key]
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') continue
    const n = Math.trunc(Number(value))
    if (!Number.isFinite(n)) continue
    if (key.endsWith('_at') ? n < 0 : n > 0) out[key] = n
  }
  return out
}

const signNeeded = (card) => rulesOf(card).sign_needed

// The strip's second line (under the title; collapsed, it's all there is):
// where the card stands and
// what's possible next (never what was missed)
export function collapsedSummary(card) {
  if (!card) return ''
  const thru = count(card.thru)
  if (thru === 0) {
    if (card.winter) {
      const need = signNeeded(card)
      return `❄️ Winter rules · ${need} ${plural(need, 'hole')} ${need === 1 ? 'signs' : 'sign'} your card`
    }
    return 'New card · 6 holes, no bogeys'
  }
  const score = thruText(card)
  if (!card.signed) {
    const need = Math.max(1, signNeeded(card) - thru)
    return `${score} · ${need} more ${need === 1 ? 'hole signs' : 'holes sign'} it`
  }
  const rules = rulesOf(card)
  const toPar = Math.trunc(Number(card.to_par)) || 0
  if (card.tier === 'lights_out') return `Lights out ★ · ${score}`
  if (card.tier === 'red') {
    const more = toPar - rules.lights_out_at
    return more > 0 ? `In the red · ${score} · ${more} more for Lights out` : `In the red · ${score}`
  }
  const more = toPar - rules.red_at
  return more > 0 ? `Signed · ${score} · ${more} more under for a red ring` : `Signed · ${score}`
}

// The line above the rows the first time the card ever shows
export function introLine(card) {
  const base = 'New: a weekly card for the social side of golf. Six holes, no bogeys.'
  const signed = count(card?.season?.signed)
  return signed > 0 ? `${base} We scored your last few weeks: ${signed} ${plural(signed, 'card')} signed.` : base
}

const cta = (kind, to, label) => ({ kind, to, label })

// One expanded row's words: { text, sub, cta }. cta is null or
// { kind: 'add_round' | 'find_golfers' | 'round' | 'invite',
//   to (a path; null for the invite button), label }.
// Every count shown is the database's (holes[].n, next.need); the rule's own
// number (rulesOf) only fills in when the answer left a count out.
export function holeStepText(hole, card) {
  const mark = isMark(hole?.mark) ? hole.mark : null
  const n = count(hole?.n)
  const hints = card?.hints || {}
  const rules = rulesOf(card)
  const step = (text, action = null, sub = null) => ({ text, sub, cta: action })

  switch (hole?.key) {
    case 'tee': {
      const addRound = cta('add_round', '/add', 'Add Round')
      if (mark === 'birdie') {
        // Two days of rounds reads better than the photo when both are true
        const days = hole.days === null || hole.days === undefined ? null : count(hole.days)
        const twoDays = days !== null ? days >= 2 : (!hole.photo && n >= 2)
        return step(twoDays ? `Birdie: ${Math.max(n, 2)} rounds this week.` : 'Birdie: 1 round with a photo.')
      }
      if (mark === 'par') return step('Posted. A photo, or a round on another day, makes it a birdie.', addRound)
      return step('Post a round you played this week.', addRound)
    }

    case 'gallery': {
      const path = roundPath(hints.friend_round)
      const comment = path ? cta('round', path, 'Comment') : null
      if (mark === 'birdie') {
        const friends = countOr(n, rules.gallery_birdie)
        return step(`Birdie: ${friends} ${plural(friends, 'friend')} cheered.`)
      }
      if (mark === 'par') {
        const friends = countOr(n, 1)
        return step(`${friends} ${plural(friends, 'friend')} cheered. ${needOf(hole, rules.gallery_birdie - friends)} more for a birdie.`, comment)
      }
      if (hints.follows === 0) {
        return step('Follow a few golfers to play this hole.', cta('find_golfers', '/search-users', 'Find golfers'))
      }
      // ("a few words": a comment needs 6 letters to score, so "Nice!"
      // alone doesn't; the How-it-works sheet says so with an example)
      return step('Comment a few words on a round by a golfer you follow.', comment)
    }

    case 'answers': {
      const sub = 'Your answers score on their card.'
      if (mark === 'eagle') return step(`Eagle: ${namesText(hole.who, countOr(n, rules.answers_eagle))} answered you.`, null, sub)
      if (mark === 'birdie') {
        const golfers = countOr(n, rules.answers_birdie)
        return step(`${namesText(hole.who, golfers)} answered. ${needOf(hole, rules.answers_eagle - golfers)} more for an eagle.`, null, sub)
      }
      if (mark === 'par') {
        const golfers = countOr(n, 1)
        const need = needOf(hole, rules.answers_birdie - golfers)
        return step(`${namesText(hole.who, golfers)} answered you. ${need} more ${plural(need, 'golfer')} for a birdie.`, null, sub)
      }
      return step("Scores when someone answers your comment: the round's golfer, or anyone who @mentions you.", null, sub)
    }

    case 'welcome': {
      const hint = Array.isArray(hints.new_golfer_rounds) ? hints.new_golfer_rounds[0] : null
      const path = hint?.username ? roundPath(hint) : null
      const sayHi = path ? cta('round', path, 'Say hi') : null
      if (mark === 'birdie') {
        const golfers = countOr(n, rules.welcome_birdie)
        return step(`Birdie: you welcomed ${golfers} new ${plural(golfers, 'golfer')}.`)
      }
      if (mark === 'par') {
        const golfers = countOr(n, 1)
        return step(`You welcomed ${golfers} new ${plural(golfers, 'golfer')}. ${needOf(hole, rules.welcome_birdie - golfers)} more for a birdie.`, sayHi)
      }
      if (sayHi) {
        const others = count(hint.commenters)
        const said = others === 0 ? "Nobody's said hi yet." : `${others} ${plural(others, 'golfer')} said hi.`
        return step(`@${hint.username} is new to Dogleg. ${said}`, sayHi)
      }
      return step("Say hi on a new golfer's first rounds.")
    }

    case 'partners': {
      // "A full foursome" is you and 3 partners: the default eagle bar. A
      // tuned bar (2 or 4 partners) isn't a foursome, so it says the count.
      const foursome = rules.partners_eagle === 3
      if (mark === 'eagle') {
        return step(foursome
          ? 'Eagle: a full foursome on Dogleg.'
          : `Eagle: played with ${namesText(hole.who, countOr(n, rules.partners_eagle), 'Dogleg golfer')}.`)
      }
      if (mark === 'birdie') {
        const partners = countOr(n, rules.partners_birdie)
        const need = needOf(hole, rules.partners_eagle - partners)
        return step(`Played with ${namesText(hole.who, partners, 'Dogleg golfer')}. ${need} more for ${foursome ? 'a full foursome' : 'an eagle'}.`)
      }
      if (mark === 'par') {
        const partners = countOr(n, 1)
        const need = needOf(hole, rules.partners_birdie - partners)
        return step(`Played with ${namesText(hole.who, partners, 'Dogleg golfer')}. ${need} more Dogleg ${plural(need, 'partner')} for a birdie.`)
      }
      // Partners are tagged on the post-round screen (PartnerPicker), so the
      // button goes to Add Round: My Rounds has no way to tag anyone. "Can
      // score": a link only counts when both rounds count and the friend is
      // an established golfer (a week-old account, a round before, and
      // someone else following them).
      return step(
        'Tag who you played with when you post a round. It can score once a Dogleg friend logs their own score of that game.',
        cta('add_round', '/add', 'Add Round'),
      )
    }

    case 'friend': {
      const invite = cta('invite', null, 'Invite')
      if (mark === 'ace') {
        // (who holds the invitees whose first round made the ace)
        const names = (Array.isArray(hole.who) ? hole.who : []).filter(Boolean).slice(0, 3).map((name) => `@${name}`)
        return step(names.length > 0
          ? `Hole-in-one! ${listJoin(names)} posted their first ${plural(names.length, 'round')}.`
          : 'Hole-in-one! A friend you invited posted their first round.')
      }
      if (mark === 'par') {
        const friends = countOr(n, 1)
        return step(`${friends} ${plural(friends, 'friend')} joined from your invite. Their first round is a hole-in-one.`, invite)
      }
      return step('A friend joins from your invite: par. Their first round: hole-in-one.', invite)
    }

    default:
      return step('')
  }
}

// ---- The Monday reveal and the share text ------------------------------

// Last week's result card (shown Monday to Wednesday):
// { headline, news, friends } where news is '' or "New card PR · ..." and
// friends is null or { text, people: [{ username, score, text }], more }
export function revealLines(card) {
  const lastWeek = card?.last_week
  if (!lastWeek || !isTier(lastWeek.tier)) return { headline: '', news: '', friends: null }

  let headline
  if (lastWeek.tier === 'lights_out') headline = `★ Lights out last week: ${formatToPar(lastWeek.to_par)}. Gold ring all week.`
  else if (lastWeek.tier === 'red') headline = `🔴 Last week: ${thruText(lastWeek)}, in the red. Your red ring is on all week.`
  else headline = `✍️ Last week's card is signed: ${thruText(lastWeek)}.`

  // "Raises of the bar": folded in here, never separate notifications
  const news = []
  const raised = lastWeek.news || {}
  if (raised.card_pr) news.push('New card PR')
  const tagMonth = Number(raised.new_tag)
  if (Number.isInteger(tagMonth) && tagMonth >= 1 && tagMonth <= 12) {
    news.push(`New bag tag: ${MONTH_NAMES[tagMonth - 1]}${isWinterMonth(tagMonth) ? ' ❄️' : ''}`)
  }
  if (isTitle(raised.new_title)) {
    // (the season of last week's own Thursday: the week of Dec 28 is the old year's)
    const season = seasonOfWeek(lastWeek.week_start) || card?.season?.year
    news.push(`You're a ${TITLE_LABELS[raised.new_title]}${season ? ` for ${season}` : ''}`)
  }
  const red = count(card?.season?.red)
  if (news.length === 0 && red > 0) news.push(`${red} in the red this season`)

  // Friends who were in the red too: positive only, never who missed out
  let friends = null
  const list = (Array.isArray(card?.friends_in_red) ? card.friends_in_red : []).filter((f) => f && f.username)
  if (count(card?.friends_in_red_count) > 0 && list.length > 0) {
    const people = list.slice(0, 3).map((friend) => {
      const score = `${formatToPar(friend.to_par)}${friend.tier === 'lights_out' ? ' ★' : ''}`
      return { username: friend.username, score, text: `@${friend.username} ${score}` }
    })
    const more = Math.max(0, count(card.friends_in_red_count) - people.length)
    friends = {
      people,
      more,
      text: `Also in the red: ${people.map((p) => p.text).join(', ')}${more > 0 ? ` +${more} more` : ''}`,
    }
  }

  return { headline, news: news.join(' · '), friends }
}

// The Wordle-style share text (exact format in the spec's "weekly moment"):
//   My Dogleg card · Nov 30–Dec 6 · −4 (In the red)
//   ⭕⚪🎯⬜⚪⛳
//   Tee · Gallery · Back & forth · Welcome · Partners · Friend
//   Play along: https://www.dogleg.io/join/mark
// The last line only when there's an invite link (buildInviteUrl).
export function shareText({ lastWeek, inviteUrl } = {}) {
  if (!lastWeek) return ''
  const holes = Array.isArray(lastWeek.holes) ? lastWeek.holes : []
  const squares = HOLES.map((hole) => {
    const mark = holes.find((h) => h && h.key === hole.key)?.mark
    return SHARE_MARKS[isMark(mark) ? mark : 'none']
  }).join('')
  const tier = TIER_LABELS[lastWeek.tier] || TIER_LABELS.signed
  const head = ['My Dogleg card', weekRange(lastWeek.week_start), `${formatToPar(lastWeek.to_par)} (${tier})`]
    .filter(Boolean)
    .join(' · ')
  const lines = [head, squares, SHARE_HOLE_NAMES]
  if (typeof inviteUrl === 'string' && inviteUrl) lines.push(`Play along: ${inviteUrl}`)
  return lines.join('\n')
}

// Show the reveal? Last week was signed, it hasn't been dismissed for that
// week, and it's still before Thursday 00:00 (local time) of this week.
export function shouldShowReveal(card, seenWeekStart, now = new Date()) {
  const lastWeek = card?.last_week
  if (!lastWeek || !isTier(lastWeek.tier) || !lastWeek.week_start) return false
  if (seenWeekStart === lastWeek.week_start) return false
  const week = parseWeekDate(card.week_start)
  if (!week) return false
  const thursday = new Date(week.y, week.m - 1, week.d + 3)
  const time = now instanceof Date ? now.getTime() : Number(now)
  return Number.isFinite(time) && time < thursday.getTime()
}

// ---- The progress toast -----------------------------------------------

// What got better between two reads of the same week's card: the first
// hole (in hole order) whose mark went up, and the new tier if that went up
// too. null when nothing improved (or the two cards are different weeks).
// { hole, name, mark, from, tierChange, to_par, thru, tier, week_start }
export function progressDelta(prev, next) {
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') return null
  if (prev.week_start && next.week_start && prev.week_start !== next.week_start) return null
  const markOf = (card, key) => {
    const hole = Array.isArray(card.holes) ? card.holes.find((h) => h && h.key === key) : null
    return isMark(hole?.mark) ? hole.mark : null
  }
  let improved = null
  for (const hole of HOLES) {
    const before = markOf(prev, hole.key)
    const after = markOf(next, hole.key)
    if (markRank(after) > markRank(before)) {
      improved = { hole: hole.key, name: hole.name, mark: after, from: before }
      break
    }
  }
  const tierChange = tierRank(next.tier) > tierRank(prev.tier) ? next.tier : null
  if (!improved && !tierChange) return null
  return {
    hole: improved?.hole ?? null,
    name: improved?.name ?? null,
    mark: improved?.mark ?? null,
    from: improved?.from ?? null,
    tierChange,
    to_par: Math.trunc(Number(next.to_par)) || 0,
    thru: count(next.thru),
    tier: isTier(next.tier) ? next.tier : null,
    week_start: next.week_start || null,
  }
}

// The toast's words. A tier change replaces the hole's line.
export function progressToastText(delta) {
  if (!delta) return ''
  const score = thruText(delta)
  if (delta.tierChange === 'lights_out') return `★ Lights out: ${score}`
  if (delta.tierChange === 'red') return `🔴 You're in the red: ${score}`
  if (delta.tierChange === 'signed') return `✍️ Card signed · ${score}`
  const name = delta.name || holeByKey(delta.hole)?.name
  if (!name || !MARK_LABELS[delta.mark]) return ''
  return `⛳ ${MARK_LABELS[delta.mark]} on ${name} · Your card: ${score}`
}

// ---- The post-round screen ----------------------------------------------

// Under "Who'd you play with?", only when the round just posted can count
// (roundMayCount). "Can": the link scores only when both rounds count and
// each golfer is established from the other's side.
export const POST_ROUND_PARTNER_LINE = 'When a Dogleg friend logs their own score of this game, it can score on both your weekly cards.'

const DAY_MS = 24 * 60 * 60 * 1000

// Could this just-posted round count on the card? The same rule as
// dogleg_card_counted, as far as the browser can see it: not private or
// hidden, 9 or 18 holes, played no more than posted_within_days (8 unless
// the founder tuned it; pass the card's) before today (UTC, with a spare
// day ahead), and not an 18-hole typo the stats engine threw out (a total
// of 45–160 with no differential). Fields the round doesn't have are given
// the benefit of the doubt; the database has the final say.
export function roundMayCount(round, now = new Date(), postedWithinDays = DEFAULT_RULES.posted_within_days) {
  if (!round || typeof round !== 'object') return false
  if (round.is_private === true || round.is_deleted === true) return false
  const hasHoles = round.holes_played !== null && round.holes_played !== undefined
  const holes = Number(round.holes_played)
  if (hasHoles && holes !== 9 && holes !== 18) return false
  const total = Number(round.total_score)
  if (holes === 18 && 'differential' in round && round.differential === null && total >= 45 && total <= 160) return false
  const played = parseWeekDate(String(round.played_at || '').slice(0, 10))
  if (played) {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const days = Math.round((today - Date.UTC(played.y, played.m - 1, played.d)) / DAY_MS)
    const limit = Number.isFinite(Number(postedWithinDays)) && Number(postedWithinDays) >= 1
      ? Math.trunc(Number(postedWithinDays))
      : DEFAULT_RULES.posted_within_days
    if (days > limit || days < -1) return false
  }
  return true
}

// The line under the badges after posting, from the card's Tee It Up hole.
// null when the hole is blank, or (given the round just posted) when that
// round can't count: a private, backdated or partial round says nothing,
// even if an earlier round already made the hole par.
export function postRoundTeeLine(card, round) {
  if (round !== undefined && !roundMayCount(round, new Date(), rulesOf(card).posted_within_days)) return null
  const tee = Array.isArray(card?.holes) ? card.holes.find((h) => h && h.key === 'tee') : null
  if (tee?.mark === 'birdie') return '⛳ Tee It Up: birdie on your weekly card.'
  if (tee?.mark === 'par') return '⛳ Tee It Up: par on your weekly card. Add a photo for a birdie.'
  return null
}

// ---- Rings and the profile ----------------------------------------------

// The avatar ring for last week's tier (Tailwind classes, written out in
// full so Tailwind keeps them)
export function ringClass(tier) {
  if (tier === 'lights_out') return 'ring-2 ring-offset-2 ring-amber-400'
  if (tier === 'red') return 'ring-2 ring-offset-2 ring-red-600'
  return ''
}

// The ring's title and screen-reader text. "Under par" teaches anyone who
// doesn't play golf that red is good.
export function ringLabel(flair) {
  if (!flair || (flair.tier !== 'red' && flair.tier !== 'lights_out')) return ''
  const n = Number(flair.to_par)
  const score = flair.to_par !== null && flair.to_par !== undefined && Number.isFinite(n) ? ` (${formatToPar(n)})` : ''
  return flair.tier === 'lights_out'
    ? `Lights out on last week's Dogleg card${score}`
    : `Under par on last week's Dogleg card${score}`
}

// The chip next to a name after a red or gold week: "−4 last week",
// "★ −7 last week"; null otherwise
export function lastWeekChipText(lastWeek) {
  if (!lastWeek || (lastWeek.tier !== 'red' && lastWeek.tier !== 'lights_out')) return null
  const score = `${formatToPar(lastWeek.to_par)} last week`
  return lastWeek.tier === 'lights_out' ? `★ ${score}` : score
}

// "Regular · 2026", or null when no title was earned this season
export function titlePillText(title, season) {
  if (!isTitle(title)) return null
  return season ? `${TITLE_LABELS[title]} · ${season}` : TITLE_LABELS[title]
}

// Is there anything to show in a Card Book? Never an empty "0 cards" box.
export function bookHasContent(book) {
  if (!book) return false
  return count(book.signed) > 0
    || (Array.isArray(book.past_titles) && book.past_titles.length > 0)
    || !!book.card_pr
}

// "9 cards signed · 5 in the red · best −7 (Dec 7–13)"; null with no cards
export function bookSeasonLine(book) {
  const signed = count(book?.signed)
  if (signed === 0) return null
  const parts = [`${signed} ${plural(signed, 'card')} signed`]
  const red = count(book.red)
  if (red > 0) parts.push(`${red} in the red`)
  if (book.best) {
    const range = weekRange(book.best.week_start)
    parts.push(`best ${formatToPar(book.best.to_par)}${range ? ` (${range})` : ''}`)
  }
  return parts.join(' · ')
}

// "Club Captain at 10 in the red: 5 to go" (your own book only)
export function bookNextTitleLine(nextTitle) {
  if (!nextTitle || !isTitle(nextTitle.key)) return null
  const at = count(nextTitle.at)
  const toGo = count(nextTitle.to_go)
  if (at === 0 || toGo === 0) return null
  return `${TITLE_LABELS[nextTitle.key]} at ${at} in the red: ${toGo} to go`
}

// "⛳ Hole-in-one ×2 · 👋 31 welcomes · 🤝 Full foursome ×1 · ★ Lights out ×3",
// the non-zero items only; null when there are none
export function bookCollectiblesLine(book) {
  if (!book) return null
  const parts = []
  const aces = count(book.aces)
  const welcomes = count(book.welcomes)
  const foursomes = count(book.foursomes)
  const lightsOut = count(book.lights_out_total)
  if (aces > 0) parts.push(`⛳ Hole-in-one ×${aces}`)
  if (welcomes > 0) parts.push(`👋 ${welcomes} ${plural(welcomes, 'welcome')}`)
  if (foursomes > 0) parts.push(`🤝 Full foursome ×${foursomes}`)
  if (lightsOut > 0) parts.push(`★ Lights out ×${lightsOut}`)
  return parts.length > 0 ? parts.join(' · ') : null
}

// "Card PR: −9 (Aug 10–16)"
export function bookCardPrLine(cardPr) {
  if (!cardPr) return null
  const range = weekRange(cardPr.week_start)
  return `Card PR: ${formatToPar(cardPr.to_par)}${range ? ` (${range})` : ''}`
}

// "2025: Regular · 2024: Club Captain" (newest first)
export function bookPastTitlesLine(pastTitles) {
  const list = (Array.isArray(pastTitles) ? pastTitles : []).filter((p) => p && isTitle(p.title) && p.season)
  if (list.length === 0) return null
  return list.map((p) => `${p.season}: ${TITLE_LABELS[p.title]}`).join(' · ')
}

// "Hole-in-ones: @jake, @sam" (your own book only; others see the count)
export function bookAceNamesLine(names) {
  const list = (Array.isArray(names) ? names : []).filter((name) => typeof name === 'string' && name)
  return list.length > 0 ? `Hole-in-ones: ${list.map((name) => `@${name}`).join(', ')}` : null
}

// The own book's link to this week's card: "This week: −2 thru 3"
export function bookThisWeekText(thisWeek) {
  if (!thisWeek) return null
  return count(thisWeek.thru) > 0 ? `This week: ${thruText(thisWeek)}` : 'This week: new card'
}

// ---- The top-bar chip ("⛳ −2") ----------------------------------------

// "2 under par", "even par" (and "1 over par", never on a card)
export function scoreInWords(n) {
  const v = Math.trunc(Number(n))
  if (!Number.isFinite(v) || v === 0) return 'even par'
  return v < 0 ? `${Math.abs(v)} under par` : `${v} over par`
}

// The chip's name for screen readers: the score in words, the tier, and
// "new" while its dot shows. "Your weekly card: 4 under par thru 5 holes,
// in the red, new"
export function chipLabel(card, news = false) {
  if (!card) return ''
  const thru = Math.min(6, count(card.thru))
  const score = thru === 0
    ? 'new this week, no holes yet'
    : `${scoreInWords(card.to_par)} thru ${thru} ${plural(thru, 'hole')}`
  const tier = card.signed ? { signed: ', card signed', red: ', in the red', lights_out: ', Lights out' }[card.tier] || '' : ''
  return `Your weekly card: ${score}${tier}${news ? ', new' : ''}`
}

// What the chip's sheet last showed this week, for the chip's dot:
// { week, marks: { tee: 'par', ... }, signed, tier, reveal } where reveal is
// the week_start of the Monday reveal it showed (or null). A record from an
// earlier week counts as nothing seen.
export function cardSeenFrom(card, prev = null, revealWeek = null) {
  if (!card) return prev
  const sameWeek = !!prev && prev.week === card.week_start
  const marks = {}
  for (const hole of Array.isArray(card.holes) ? card.holes : []) {
    if (hole && isMark(hole.mark)) marks[hole.key] = hole.mark
  }
  return {
    week: card.week_start || null,
    marks,
    signed: !!card.signed,
    tier: card.signed && isTier(card.tier) ? card.tier : null,
    reveal: revealWeek || (sameWeek ? prev.reveal || null : null),
  }
}

// Has the card got better since the sheet last showed it this week? A
// better mark on any hole, the card signed, or a higher tier. Nothing seen
// this week counts as a blank card, so any mark at all is news.
export function cardImprovedSince(seen, card) {
  if (!card || !Array.isArray(card.holes)) return false
  const base = seen && seen.week === card.week_start ? seen : { marks: {}, signed: false, tier: null }
  const marks = base.marks && typeof base.marks === 'object' ? base.marks : {}
  if (card.holes.some((hole) => hole && markRank(hole.mark) > markRank(marks[hole.key]))) return true
  if (card.signed && !base.signed) return true
  return card.signed && tierRank(card.tier) > tierRank(base.tier)
}

// The chip's dot: last week's result is waiting (the Monday reveal, not
// dismissed and not yet shown in the sheet), or the card improved since the
// sheet last showed it this week
export function chipHasNews(card, { seen = null, revealSeen = null, now = new Date() } = {}) {
  if (!card) return false
  if (shouldShowReveal(card, revealSeen, now)) {
    const shown = !!seen && seen.week === card.week_start && seen.reveal === card.last_week.week_start
    if (!shown) return true
  }
  return cardImprovedSince(seen, card)
}

// ---- The Feed's "This week" card ---------------------------------------

// Line 1 while it's about this week's card: "⛳ Your card: −2 thru 3" and
// the shortest useful next step (never what was missed). Kept short enough
// for one line on a 360px phone (narrower than that, the card drops the
// "Your card:" label off screen); the sheet has the full wording ("2 more
// under for a red ring").
// { head: 'Your card: −1 thru 2', step: '1 more signs it' }
export const CARD_LINE_LABEL = 'Your card:'

// Line 1 for a golfer who has never opened the card (the sheet's one-time
// intro hasn't shown yet): what it is, and that a tap explains it
// (one line from 320px wide, like the sheet's own intro: "New: a weekly card
// for the social side of golf")
export const THIS_WEEK_INTRO = Object.freeze({ head: 'New: a weekly card', step: 'how it works' })

export function thisWeekCardLine(card) {
  if (!card) return null
  const thru = count(card.thru)
  if (thru === 0) {
    const need = signNeeded(card)
    return {
      head: `${CARD_LINE_LABEL} new`,
      step: `${card.winter ? '❄️ ' : ''}${need} ${plural(need, 'hole')} ${need === 1 ? 'signs' : 'sign'} it`,
    }
  }
  const head = `${CARD_LINE_LABEL} ${thruText(card)}`
  if (!card.signed) {
    const need = Math.max(1, signNeeded(card) - thru)
    return { head, step: `${need} more ${need === 1 ? 'signs' : 'sign'} it` }
  }
  const rules = rulesOf(card)
  const toPar = Math.trunc(Number(card.to_par)) || 0
  if (card.tier === 'lights_out') return { head, step: 'Lights out ★' }
  if (card.tier === 'red') {
    const more = toPar - rules.lights_out_at
    return { head, step: more > 0 ? `${more} to Lights out` : 'in the red' }
  }
  const more = toPar - rules.red_at
  return { head, step: more > 0 ? `${more} more for red` : 'signed' }
}

// Line 1 on Monday to Wednesday after a signed week: last week's result,
// short ({ emoji, head }). The full headline is in the sheet's reveal.
export function revealFeedLine(card) {
  const lastWeek = card?.last_week
  if (!lastWeek || !isTier(lastWeek.tier)) return null
  if (lastWeek.tier === 'lights_out') return { emoji: '★', head: `Last week: Lights out, ${formatToPar(lastWeek.to_par)}` }
  if (lastWeek.tier === 'red') return { emoji: '🔴', head: `Last week: ${thruText(lastWeek)}, in the red` }
  return { emoji: '✍️', head: `Last week: ${thruText(lastWeek)}, card signed` }
}

// When a "This week" card hidden now shows again: the end of this card
// week (the card's ends_at, else the Cup's), or next Monday 00:00 local time
export function thisWeekHiddenUntil({ card = null, cup = null, now = new Date() } = {}) {
  const time = now instanceof Date ? now.getTime() : Number(now)
  for (const endsAt of [card?.ends_at, cup?.ends_at]) {
    const end = new Date(endsAt || NaN).getTime()
    if (Number.isFinite(end) && end > time) return end
  }
  const today = new Date(time)
  const daysToMonday = ((8 - today.getDay()) % 7) || 7
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysToMonday).getTime()
}

// ---- Remembered in this browser (per user) --------------------------
//   dogleg_weekly_card_open:<userId>    '1' while the feed-mode strip is
//                                       expanded (nothing draws it now)
//   dogleg_weekly_card_reveal:<userId>  the week_start of the reveal dismissed
//   dogleg_weekly_card_intro:<userId>   '1' once the intro has shown
//   dogleg_weekly_card_seen:<userId>    what the chip's sheet last showed this
//                                       week (JSON, cardSeenFrom), for its dot
//   dogleg_this_week_hidden:<userId>    the time (ms) the Feed's "This week"
//                                       card hidden with its × shows again
// Storage can be blocked (private browsing, or full): then each one is
// kept in memory instead, for this page load only, so a × or a dismissed
// reveal still lasts until a reload (the "This week" card and the sheet's
// strip are drawn afresh often, and would otherwise forget at once).

export const cardOpenKey = (userId) => `dogleg_weekly_card_open:${userId}`
export const cardRevealKey = (userId) => `dogleg_weekly_card_reveal:${userId}`
export const cardIntroKey = (userId) => `dogleg_weekly_card_intro:${userId}`
export const cardSeenKey = (userId) => `dogleg_weekly_card_seen:${userId}`
export const thisWeekHiddenKey = (userId) => `dogleg_this_week_hidden:${userId}`

// What couldn't be saved in storage, for this page load: key -> value
const memory = new Map()
// The reveals already counted as shown this page load ('<userId>:<week>')
const revealsShown = new Set()

// For the tests: forget what this page load remembered
export function forgetCardMemory() {
  memory.clear()
  revealsShown.clear()
}

function readStorage(key) {
  let value = null
  try {
    value = localStorage.getItem(key)
  } catch {
    // Storage blocked: what this page load remembered, if anything
  }
  return value ?? (memory.has(key) ? memory.get(key) : null)
}

function writeStorage(key, value) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    memory.delete(key)
  } catch {
    // Storage blocked: remembered until the page reloads
    if (value === null) memory.delete(key)
    else memory.set(key, value)
  }
}

// card_reveal_shown counts a reveal once per golfer and week on each page
// load, however often the sheet opens (the old Feed strip showed it once):
// true the first time it's asked about
export function firstRevealShow(userId, weekStart) {
  if (!userId || !weekStart) return false
  const key = `${userId}:${weekStart}`
  if (revealsShown.has(key)) return false
  revealsShown.add(key)
  return true
}

export function readCardOpen(userId) {
  return !!userId && readStorage(cardOpenKey(userId)) === '1'
}

export function writeCardOpen(userId, open) {
  if (userId) writeStorage(cardOpenKey(userId), open ? '1' : null)
}

export function readRevealSeen(userId) {
  return userId ? readStorage(cardRevealKey(userId)) : null
}

export function writeRevealSeen(userId, weekStart) {
  if (userId && weekStart) writeStorage(cardRevealKey(userId), String(weekStart))
}

export function readIntroSeen(userId) {
  return !!userId && readStorage(cardIntroKey(userId)) === '1'
}

export function markIntroSeen(userId) {
  if (userId) writeStorage(cardIntroKey(userId), '1')
}

// What the chip's sheet last showed this week (cardSeenFrom), or null
export function readCardSeen(userId) {
  if (!userId) return null
  try {
    const value = JSON.parse(readStorage(cardSeenKey(userId)) || 'null')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

export function writeCardSeen(userId, seen) {
  if (userId && seen) writeStorage(cardSeenKey(userId), JSON.stringify(seen))
}

// The time (ms) a hidden "This week" card shows again, or 0
export function readThisWeekHidden(userId) {
  if (!userId) return 0
  const n = Number(readStorage(thisWeekHiddenKey(userId)))
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function writeThisWeekHidden(userId, until) {
  if (userId && Number.isFinite(until)) writeStorage(thisWeekHiddenKey(userId), String(Math.trunc(until)))
}
