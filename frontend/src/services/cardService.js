import { supabase } from './supabase'
import { isMissingFunction } from './growthService'
import { browserTimeZone } from './leaderboardService'
import {
  HOLES, HOLE_RULE_KEYS, MARK_STROKES, CARD_UPDATED_EVENT, CARD_PROGRESS_EVENT, DEFAULT_RULES,
  isMark, isTier, isTitle, isWinterMonth, isWinterWeek, parseWeekDate, progressDelta, seasonOfWeek,
  tierFor, tierRank,
} from '../utils/weeklyCard'

// The Weekly Card (docs/weekly_card.md): this week's six-hole social card,
// the Card Book on profiles, and the avatar rings on round cards. The
// database side is database/weekly_card.sql (get_weekly_card, get_card_book,
// get_card_flair). The copy and the pure helpers are in utils/weeklyCard.js.
//
// That SQL is pasted into Supabase by hand, so the app ships before it. Every
// call here resolves to { data, error } and never throws; error.missing is
// true when the functions don't exist yet, and then every card surface simply
// doesn't show. The first "missing" answer is remembered until the page
// reloads, so the Feed doesn't keep asking.
//
// The database's answers are checked field by field before the app sees
// them (the normalize* functions below), so a half-installed or older
// version of the SQL can never break a page: six holes always, in order,
// marks only par/birdie/eagle/ace, and numbers as numbers.

// get_card_flair reads at most this many golfers per call
const FLAIR_PER_CALL = 100
// checkProgress asks again at most this often (a burst of comments is one read)
const CHECK_GAP_MS = 3000

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value)

// ---- Module state -------------------------------------------------------

// Set once a call finds the functions missing (see the top)
let featureMissing = false
// The newest card read this session, once the shared read (the top-bar
// chip's, services/weeklyStore.js) has read one (getWeeklyCard with
// remember: true), so checkProgress can tell whether a comment just
// improved a hole
let lastCard = null
// Every read of the card gets the next number; lastCard came from read
// number lastCardRead, so a slow older read can't replace a newer card
let reads = 0
let lastCardRead = 0
// When checkProgress last asked
let lastCheckAt = 0
// The read number of the newest check that has come back and been
// announced. A slower, older check that lands after it says nothing: the
// newer one already redrew the chip and showed any toast, and the older
// card would put a hole just earned back to blank.
let lastCheckRead = 0
// Bumped by forgetCard, so a check that was already on its way when the
// golfer signed out can't bring the old card back
let generation = 0

// For the tests: forget everything
export function resetCardService() {
  featureMissing = false
  lastCard = null
  lastCardRead = 0
  lastCheckAt = 0
  lastCheckRead = 0
  generation += 1
}

const missingReply = () => ({
  message: 'The weekly card is not set up in the database yet',
  code: 'PGRST202', details: null, hint: null, status: null, missing: true,
})

// A plain copy of a Supabase error (its message may not be enumerable)
function describeError(error, missing) {
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
    status: error?.status ?? null,
    missing,
  }
}

async function callRpc(name, args) {
  if (featureMissing) return { data: null, error: missingReply() }
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) {
      const missing = isMissingFunction(error)
      if (missing) featureMissing = true
      else console.error(`${name} failed:`, error)
      return { data: null, error: describeError(error, missing) }
    }
    return { data: data ?? null, error: null }
  } catch (error) {
    console.error(`${name} failed:`, error)
    return { data: null, error: describeError(error, false) }
  }
}

function announce(name, detail) {
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }))
  } catch {
    // no window (never in the browser)
  }
}

// ---- Checking the database's answers ----------------------------------

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

// A whole number, or fallback (true/false and '' are not numbers here)
const int = (value, fallback = 0) => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : fallback
}
const count = (value) => Math.max(0, int(value, 0))
const clamp = (n, low, high) => Math.min(high, Math.max(low, n))
// A card is only ever level or under par (there are no bogeys)
const toPar = (value, fallback = 0) => Math.min(0, int(value, fallback))
const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null)
// "2026-11-30" (the first 10 characters of a date or timestamp), or null
const dateText = (value) => {
  const day = String(value ?? '').slice(0, 10)
  return parseWeekDate(day) ? day : null
}
const month = (value) => {
  const m = int(isObject(value) ? value.month : value, 0)
  return m >= 1 && m <= 12 ? m : null
}

// A username from the database: a string, or { username }
const nameOf = (value) => (isObject(value) ? text(value.username) : text(value))
const nameList = (list, max = Infinity) => (Array.isArray(list) ? list.map(nameOf).filter(Boolean).slice(0, max) : [])

function normalizeNext(next) {
  if (!isObject(next) || !isMark(next.mark)) return null
  const need = count(next.need)
  return need > 0 ? { mark: next.mark, need } : null
}

function normalizeHole(raw, def) {
  const hole = isObject(raw) ? raw : {}
  const isTee = def.key === 'tee'
  return {
    key: def.key,
    number: def.number,
    name: def.name,
    together: def.together,
    mark: isMark(hole.mark) ? hole.mark : null,
    n: count(hole.n),
    // (Tee It Up only: the different days played, and whether one had a photo)
    days: isTee && hole.days !== null && hole.days !== undefined ? count(hole.days) : null,
    photo: isTee && hole.photo === true,
    who: nameList(hole.who, 3),
    next: normalizeNext(hole.next),
  }
}

// The six holes in hole order, matched by key (or by position when the
// answer has no keys at all)
function holesFrom(list) {
  const items = Array.isArray(list) ? list.filter(isObject) : []
  const byKey = new Map(items.filter((h) => typeof h.key === 'string').map((h) => [h.key, h]))
  return HOLES.map((def, i) => normalizeHole(byKey.get(def.key) || (byKey.size === 0 ? items[i] : null), def))
}

// The numbers the app's copy shows (the founder can tune them in
// dogleg_card_rules()). Each one the answer leaves out is the default, so
// the copy always has every number.
function normalizeRules(raw, winter) {
  const rules = isObject(raw) ? raw : {}
  const signNeeded = int(rules.sign_needed, 0)
  const redAt = int(rules.red_at, 0)
  const lightsOutAt = int(rules.lights_out_at, 0)
  const out = {
    sign_needed: signNeeded > 0 ? signNeeded : (winter ? DEFAULT_RULES.sign_needed_winter : DEFAULT_RULES.sign_needed),
    red_at: redAt < 0 ? redAt : DEFAULT_RULES.red_at,
    lights_out_at: lightsOutAt < 0 ? lightsOutAt : DEFAULT_RULES.lights_out_at,
  }
  // The per-hole bars ("3 friends for a birdie"), when the answer has them
  for (const key of HOLE_RULE_KEYS) {
    const n = int(rules[key], 0)
    out[key] = n > 0 ? n : DEFAULT_RULES[key]
  }
  // How many days after a game its round may be posted and still count
  // (the post-round screen's "can this round count?")
  const postedWithin = int(rules.posted_within_days, 0)
  out.posted_within_days = postedWithin > 0 ? postedWithin : DEFAULT_RULES.posted_within_days
  // How many holes sign a card under winter rules, only when the answer
  // has it (no default: the How-it-works sheet promises fewer holes in
  // winter only when the database says so)
  const signWinter = int(rules.sign_needed_winter, 0)
  if (signWinter > 0) out.sign_needed_winter = signWinter
  return out
}

// { to_par, week_start } (a season's best card, or the lifetime card PR)
function normalizeBest(raw) {
  if (!isObject(raw)) return null
  const weekStart = dateText(raw.week_start)
  const n = int(raw.to_par, null)
  return weekStart && n !== null ? { to_par: Math.min(0, n), week_start: weekStart } : null
}

function normalizeNextTitle(raw) {
  if (!isObject(raw) || !isTitle(raw.key)) return null
  const at = count(raw.at)
  const toGo = count(raw.to_go)
  return at > 0 && toGo > 0 ? { key: raw.key, at, to_go: toGo } : null
}

// Bag tags: one per month earned, in month order, each with the month's
// best tier
function normalizeTags(list) {
  const byMonth = new Map()
  for (const raw of Array.isArray(list) ? list : []) {
    if (!isObject(raw)) continue
    const m = month(raw.month)
    if (!m) continue
    const tier = isTier(raw.tier) ? raw.tier : 'signed'
    const seen = byMonth.get(m)
    if (seen && tierRank(seen.tier) >= tierRank(tier)) continue
    byMonth.set(m, { month: m, tier, winter: typeof raw.winter === 'boolean' ? raw.winter : isWinterMonth(m) })
  }
  return [...byMonth.values()].sort((a, b) => a.month - b.month)
}

function normalizeSeason(raw, weekStart) {
  if (!isObject(raw)) return null
  const year = int(raw.year, 0)
  return {
    year: year > 0 ? year : seasonOfWeek(weekStart),
    signed: count(raw.signed),
    red: count(raw.red),
    lights_out: count(raw.lights_out),
    best: normalizeBest(raw.best),
    title: isTitle(raw.title) ? raw.title : null,
    next_title: normalizeNextTitle(raw.next_title),
    tags: normalizeTags(raw.tags),
  }
}

function normalizeLastWeek(raw) {
  if (!isObject(raw)) return null
  const weekStart = dateText(raw.week_start)
  // Only a signed, unvoided week comes back; anything else is "no result"
  if (!weekStart || !isTier(raw.tier)) return null
  const holes = holesFrom(raw.holes).map((hole) => ({ key: hole.key, mark: hole.mark }))
  const news = isObject(raw.news) ? raw.news : {}
  return {
    week_start: weekStart,
    thru: clamp(int(raw.thru, holes.filter((h) => h.mark).length), 0, 6),
    to_par: toPar(raw.to_par, holes.reduce((sum, h) => sum + (h.mark ? MARK_STROKES[h.mark] : 0), 0)),
    tier: raw.tier,
    holes,
    news: {
      card_pr: news.card_pr === true,
      new_tag: month(news.new_tag),
      new_title: isTitle(news.new_title) ? news.new_title : null,
    },
  }
}

function normalizeFriendInRed(raw) {
  if (!isObject(raw)) return null
  const userId = text(raw.user_id)
  const username = text(raw.username)
  if (!userId || !username || (raw.tier !== 'red' && raw.tier !== 'lights_out')) return null
  return { user_id: userId, username, avatar_url: text(raw.avatar_url), to_par: toPar(raw.to_par), tier: raw.tier }
}

// A round to point a button at: { round_id, short_code, username }
function normalizeRoundHint(raw) {
  if (!isObject(raw)) return null
  const roundId = text(raw.round_id)
  const shortCode = text(raw.short_code)
  if (!roundId && !shortCode) return null
  return { round_id: roundId, short_code: shortCode, username: text(raw.username) }
}

function normalizeNewGolferRound(raw) {
  const hint = normalizeRoundHint(raw)
  if (!hint || !hint.username) return null
  return { ...hint, user_id: text(raw.user_id), avatar_url: text(raw.avatar_url), commenters: count(raw.commenters) }
}

function normalizeHints(raw) {
  const hints = isObject(raw) ? raw : {}
  return {
    // null when the database didn't say (then nobody is told "follow golfers")
    follows: hints.follows === null || hints.follows === undefined ? null : count(hints.follows),
    friend_round: normalizeRoundHint(hints.friend_round),
    new_golfer_rounds: (Array.isArray(hints.new_golfer_rounds) ? hints.new_golfer_rounds : [])
      .map(normalizeNewGolferRound)
      .filter(Boolean)
      .slice(0, 3),
  }
}

// get_weekly_card's answer, checked. null when it isn't a card, or when the
// feature is switched off ({"enabled": false}).
export function normalizeWeeklyCard(data) {
  if (!isObject(data) || data.enabled === false) return null
  const weekStart = dateText(data.week_start)
  const winter = typeof data.winter === 'boolean' ? data.winter : isWinterWeek(weekStart)
  const rules = normalizeRules(data.rules, winter)
  const holes = holesFrom(data.holes)
  const markedThru = holes.filter((h) => h.mark).length
  const markedToPar = holes.reduce((sum, h) => sum + (h.mark ? MARK_STROKES[h.mark] : 0), 0)
  const thru = clamp(int(data.thru, markedThru), 0, 6)
  const cardToPar = toPar(data.to_par, markedToPar)
  const signed = typeof data.signed === 'boolean' ? data.signed : thru >= rules.sign_needed
  const friends = (Array.isArray(data.friends_in_red) ? data.friends_in_red : [])
    .map(normalizeFriendInRed)
    .filter(Boolean)
    .slice(0, 5)
  return {
    enabled: true,
    week_start: weekStart,
    ends_at: text(data.ends_at),
    tz: text(data.tz),
    winter,
    rules,
    holes,
    thru,
    to_par: cardToPar,
    signed,
    tier: signed ? (isTier(data.tier) ? data.tier : tierFor(cardToPar, true, rules)) : null,
    last_week: normalizeLastWeek(data.last_week),
    friends_in_red: friends,
    friends_in_red_count: Math.max(count(data.friends_in_red_count), friends.length),
    season: normalizeSeason(data.season, weekStart),
    hints: normalizeHints(data.hints),
  }
}

// A ring: { tier: 'red' | 'lights_out', to_par } or null
function normalizeFlairEntry(raw) {
  if (!isObject(raw) || (raw.tier !== 'red' && raw.tier !== 'lights_out')) return null
  const n = int(raw.to_par, null)
  return { tier: raw.tier, to_par: n === null ? null : Math.min(0, n) }
}

function normalizeThisWeek(raw) {
  if (!isObject(raw)) return null
  return { thru: clamp(count(raw.thru), 0, 6), to_par: toPar(raw.to_par), tier: isTier(raw.tier) ? raw.tier : null }
}

// get_card_book's answer, checked. null when it isn't a book, or when the
// feature is switched off. (season is the year here; the season's numbers
// sit next to it. A nested season object is read too, just in case.)
export function normalizeCardBook(data) {
  if (!isObject(data) || data.enabled === false) return null
  const nested = isObject(data.season) ? data.season : {}
  const pick = (key) => (data[key] !== undefined ? data[key] : nested[key])
  const seasonYear = int(isObject(data.season) ? data.season.year : data.season, 0) || null
  const tags = normalizeTags(pick('tags'))
  const pastTitles = (Array.isArray(data.past_titles) ? data.past_titles : [])
    .filter((p) => isObject(p) && isTitle(p.title) && int(p.season, 0) > 0)
    .map((p) => ({ season: int(p.season, 0), title: p.title }))
    // (only seasons before this one: this season's title is the pill)
    .filter((p) => !seasonYear || p.season < seasonYear)
    .sort((a, b) => b.season - a.season)
  return {
    enabled: true,
    is_me: data.is_me === true,
    season: seasonYear,
    signed: count(pick('signed')),
    red: count(pick('red')),
    lights_out: count(pick('lights_out')),
    best: normalizeBest(pick('best')),
    title: isTitle(pick('title')) ? pick('title') : null,
    past_titles: pastTitles,
    tags,
    full_bag: data.full_bag === true || tags.length >= 12,
    card_pr: normalizeBest(data.card_pr),
    aces: count(data.aces),
    welcomes: count(data.welcomes),
    foursomes: count(data.foursomes),
    lights_out_total: count(data.lights_out_total),
    last_week: normalizeFlairEntry(data.last_week),
    // Your own book only (the database leaves these out for anyone else)
    ace_names: nameList(data.ace_names),
    next_title: normalizeNextTitle(pick('next_title')),
    this_week: normalizeThisWeek(data.this_week),
  }
}

// get_card_flair's answer, checked: { "<user id>": { tier, to_par } } with
// only real user ids and real rings. (A list of { user_id, tier, to_par }
// rows is read too.)
export function normalizeFlair(data) {
  const out = {}
  let entries = []
  if (Array.isArray(data)) entries = data.filter(isObject).map((row) => [row.user_id, row])
  else if (isObject(data)) entries = Object.entries(data)
  for (const [userId, raw] of entries) {
    const flair = isUuid(userId) ? normalizeFlairEntry(raw) : null
    if (flair) out[userId] = flair
  }
  return out
}

// ---- The calls --------------------------------------------------------

// Remember this card for checkProgress, unless a newer read already gave one
function keepCard(card, read) {
  if (read < lastCardRead) return
  lastCard = card
  lastCardRead = read
}

async function readWeeklyCard(timeZone) {
  const zone = timeZone === undefined ? browserTimeZone() : timeZone
  const { data, error } = await callRpc('get_weekly_card', zone ? { p_tz: zone } : {})
  if (error) return { data: null, error }
  return { data: normalizeWeeklyCard(data), error: null }
}

export const cardService = {
  // This week's card for the signed-in golfer, worked out live (and last
  // week's finished card settled on the way). data: the card, or null when
  // the feature is off. remember: true keeps it for checkProgress (the
  // shared read in services/weeklyStore.js does this). A one-off read (the
  // post-round screen) never starts the checks, but once the card has been
  // remembered, every newer read replaces the remembered one. Otherwise a comment made after posting a
  // round would be measured against the card from before the round, and
  // its toast would announce the round's Tee It Up mark a second time
  // (and hide the hole the comment really improved).
  // A read that was on its way when the golfer signed out (or another
  // golfer signed in) is never kept: the shared read forgets the last
  // golfer's card (forgetCard) before the new golfer's first read starts,
  // so the last golfer's card can't become the new golfer's "before" card.
  // A one-off read that is kept also announces 'dogleg:card-updated' (with
  // the newest card read so far), so the top-bar chip and its sheet show the
  // round just posted straight away.
  async getWeeklyCard({ timeZone = browserTimeZone(), remember = false } = {}) {
    const asked = generation
    const read = ++reads
    const reply = await readWeeklyCard(timeZone)
    if (!reply.error && asked === generation && (remember || lastCard)) {
      keepCard(reply.data, read)
      if (!remember) announce(CARD_UPDATED_EVENT, lastCard)
    }
    return reply
  },

  // A golfer's Card Book (no id: your own). data: the book, or null when the
  // feature is off. Someone else's book never has ace_names, next_title or
  // this_week.
  async getCardBook(userId = null) {
    const { data, error } = await callRpc('get_card_book', userId ? { p_user_id: userId } : {})
    if (error) return { data: null, error }
    return { data: normalizeCardBook(data), error: null }
  },

  // The avatar rings for these golfers (the Feed asks once per page):
  // { data: { "<user id>": { tier, to_par } }, error }. Golfers without a
  // ring are left out. data is {} on any error: a ring is never worth
  // breaking the Feed for.
  async getCardFlair(userIds) {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : []).filter(isUuid))]
    if (ids.length === 0) return { data: {}, error: null }
    if (featureMissing) return { data: {}, error: missingReply() }
    const chunks = []
    for (let i = 0; i < ids.length; i += FLAIR_PER_CALL) chunks.push(ids.slice(i, i + FLAIR_PER_CALL))
    const replies = await Promise.all(chunks.map((chunk) => callRpc('get_card_flair', { p_user_ids: chunk })))
    const failed = replies.find((reply) => reply.error)
    if (failed) return { data: {}, error: failed.error }
    return { data: Object.assign({}, ...replies.map((reply) => normalizeFlair(reply.data))), error: null }
  },

  // Called after the golfer posts a comment (fire and forget): reads the
  // card again and tells the app what changed.
  //   'dogleg:card-updated'  every time, with the newest card read so far
  //                          (the chip, the sheet and the Feed's
  //                          "This week" card redraw)
  //   'dogleg:card-progress' only when a hole's mark actually improved
  //                          (AppShell shows the toast)
  // Does nothing until the card has been read this session (the top-bar
  // chip reads it when the app opens), while the feature is missing, or
  // within 3 seconds of the last check. A slow
  // check that comes back after a newer one says nothing at all.
  // Resolves to the progress (progressDelta) or null; never throws.
  async checkProgress() {
    if (featureMissing || !lastCard) return null
    const now = Date.now()
    if (now - lastCheckAt < CHECK_GAP_MS) return null
    lastCheckAt = now
    const prev = lastCard
    const asked = generation
    const read = ++reads
    const { data, error } = await readWeeklyCard(undefined)
    if (error || asked !== generation) return null
    // A newer check already came back (this one was slow): it has redrawn
    // the chip and shown the toast, so this older answer says nothing
    if (read < lastCheckRead) return null
    lastCheckRead = read
    keepCard(data, read)
    // The app always gets the newest card read so far: when a newer read
    // (the Feed's own re-read) came back first, that one, never this
    // older answer
    announce(CARD_UPDATED_EVENT, lastCard)
    // (The toast still compares this answer with the card from before the
    // comment, even when the Feed's re-read came back first: that re-read
    // doesn't show a toast)
    const delta = data ? progressDelta(prev, data) : null
    if (delta) announce(CARD_PROGRESS_EVENT, delta)
    return delta
  },

  // The newest card read this session (null until one has been remembered)
  getRememberedCard() {
    return lastCard
  },

  // A different golfer signed in on this browser, or the app shell closed
  // (services/weeklyStore.js calls this before the next golfer's first
  // read): forget the last one's card, and drop any read still on its way
  forgetCard() {
    lastCard = null
    lastCardRead = 0
    lastCheckAt = 0
    lastCheckRead = 0
    generation += 1
  },
}

export default cardService
