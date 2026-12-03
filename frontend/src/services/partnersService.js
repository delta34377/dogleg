import { supabase } from './supabase'
import { isMissingFunction } from './growthService'
import { roundsService } from './roundsService'
import { getDisplayName } from '../utils/courseNameUtils'
import { EARLIEST_DATE } from '../utils/scoreValidation'
import { buildRoundShareUrl } from '../utils/invite'

// "Who'd you play with?": playing partners on a round. The database side is
// PART 6 of database/social_growth.sql (set_round_partners,
// link_partner_round, get_round_partners, get_recent_partners).
//
// Golf is played in groups of up to four, so every round posted is a chance
// to pull the other three in: tagged Dogleg golfers get a notification that
// opens the Add Round page with the course, tees and date filled in, and
// friends who aren't on Dogleg yet get the round and an invite link.
//
// That SQL is pasted into Supabase by hand, so for a while the live database
// may not have these functions. Every call here resolves to { data, error }
// and never throws; error.missing is true when the functions don't exist
// yet. The first "missing" answer is remembered until the page reloads, so
// the Feed doesn't ask again for every page it loads.

// The database's limits (set_round_partners checks them too)
export const MAX_PARTNERS = 7
export const PARTNER_NAME_MAX = 40
// get_round_partners reads at most this many rounds per call
const ROUNDS_PER_CALL = 100

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

// Set once a call finds the functions missing (see the top)
let featureMissing = false

// For the tests: forget that the functions were missing
export function resetPartnersAvailability() {
  featureMissing = false
}

const missingReply = () => ({
  message: 'Playing partners are not set up in the database yet',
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

// rememberMissing: false for a call with a newer part an older database may
// not know (a "missing" answer then only means "try without it")
async function callRpc(name, args, { rememberMissing = true } = {}) {
  if (featureMissing) return { data: null, error: missingReply() }
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) {
      const missing = isMissingFunction(error)
      if (missing && rememberMissing) featureMissing = true
      else if (!missing) console.error(`${name} failed:`, error)
      return { data: null, error: describeError(error, missing) }
    }
    return { data: data ?? null, error: null }
  } catch (error) {
    console.error(`${name} failed:`, error)
    return { data: null, error: describeError(error, false) }
  }
}

// A name typed for a friend, tidied the way the database stores it: on one
// line, trimmed, runs of spaces made one
export function cleanPartnerName(name) {
  // eslint-disable-next-line no-control-regex
  return String(name ?? '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim()
}

// Dogleg never keeps the contact details of friends who aren't on it, so
// the name box takes a name, not an email address or a phone number: true
// for text with an "@" inside a word (dave@gmail.com; "@dave" alone is fine),
// an "@" before something like a web address ("dave @ gmail.com"; "Dave @
// work" and "Dave @ St. Andrews" are fine), an address spelled out ("dave
// at gmail dot com", "dave at gmail.com", also with "(at)", "[at]",
// "(dot)" or a full-width "＠"), or 7 or more digits. The pickers refuse it
// with CONTACT_NOT_NAME. It's a best guess, not a guarantee. (The database
// doesn't check this; set_round_partners is in social_growth.sql, which
// isn't being pasted again for this.)
export const CONTACT_NOT_NAME = 'Just their name, please (no email or phone number).'
const CONTACT_PATTERNS = [
  /\S@\S/,
  /@\s*[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/i,
  /\bat\s+[a-z0-9-]+\s+dot\s+[a-z]{2,}\b/i,
  /\bat\s+[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|edu|gov|io|co|us|uk|ca|me|info|biz)\b/i,
]
export function looksLikeContact(name) {
  const text = String(name ?? '')
    // Full-width and small "@" are an "@"
    .replace(/[\uff20\ufe6b]/g, '@')
    // "(at)", "[at]", "{at}", "<at>" and the same for "dot" are spelled out
    .replace(/[([{<]\s*(at|dot)\s*[)\]}>]/gi, ' $1 ')
  return CONTACT_PATTERNS.some((pattern) => pattern.test(text)) || (text.match(/\d/g) || []).length >= 7
}

const textOrNull = (value) => (typeof value === 'string' && value.trim() ? value : null)
const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// One partner from get_round_partners, checked and tidied, or null.
// A Dogleg golfer: { partner_id, username, full_name, avatar_url,
// partner_round_id, partner_score }. A friend who isn't on Dogleg:
// { partner_name } (the other fields null).
export function normalizePartner(entry) {
  if (!entry || typeof entry !== 'object') return null
  const partnerId = textOrNull(entry.partner_id)
  if (partnerId) {
    const username = textOrNull(entry.username)
    if (!username) return null
    const roundId = textOrNull(entry.partner_round_id)
    return {
      partner_id: partnerId,
      username,
      full_name: textOrNull(entry.full_name),
      avatar_url: textOrNull(entry.avatar_url),
      partner_name: null,
      partner_round_id: roundId,
      // A score only means something with the round it came from
      partner_score: roundId ? numberOrNull(entry.partner_score) : null,
    }
  }
  const name = textOrNull(entry.partner_name)
  if (!name) return null
  return {
    partner_id: null, username: null, full_name: null, avatar_url: null,
    partner_name: name.trim(), partner_round_id: null, partner_score: null,
  }
}

const normalizeList = (list) => (Array.isArray(list) ? list.map(normalizePartner).filter(Boolean) : [])

// { "<round id>": [partners] } from the database's answer, checked
function normalizeMap(data) {
  const map = {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) return map
  for (const [roundId, list] of Object.entries(data)) {
    if (Array.isArray(list)) map[roundId] = normalizeList(list)
  }
  return map
}

// The rounds with their partners added (round.partners), for the list pages.
// Rounds the map doesn't mention are left as they are, and the same array
// comes back when nothing changed (so React has nothing to redraw).
export function withPartners(rounds, partnersByRound) {
  if (!Array.isArray(rounds) || !partnersByRound || typeof partnersByRound !== 'object') return rounds
  let changed = false
  const next = rounds.map((round) => {
    const list = round && partnersByRound[round.id]
    if (!Array.isArray(list)) return round
    changed = true
    return { ...round, partners: list }
  })
  return changed ? next : rounds
}

// How a partner reads on a card: "@mike" for a Dogleg golfer, the name for
// a friend who isn't on Dogleg
export function partnerLabel(partner) {
  if (!partner) return ''
  return partner.partner_id ? `@${partner.username}` : partner.partner_name
}

// The round's partners with some more added: the ones already on it first,
// then the new ones, golfers by id and names in any case counted once. If
// that's over MAX_PARTNERS, new ones are left off from the end (the ones
// already on the round are never dropped). additions are partner entries
// ({ partner_id, ... } for a golfer, { partner_name } for a name).
// { list, added }: the merged list, and how many new ones made it in.
export function mergePartnerLists(current, additions) {
  const list = Array.isArray(current) ? [...current] : []
  let added = 0
  for (const entry of Array.isArray(additions) ? additions : []) {
    if (!entry) continue
    if (list.length >= MAX_PARTNERS) break
    if (entry.partner_id) {
      if (list.some((p) => p.partner_id === entry.partner_id)) continue
      list.push(entry)
    } else {
      const name = cleanPartnerName(entry.partner_name).slice(0, PARTNER_NAME_MAX).trim()
      if (!name) continue
      if (list.some((p) => !p.partner_id && String(p.partner_name || '').toLowerCase() === name.toLowerCase())) continue
      list.push({ ...entry, partner_name: name })
    }
    added += 1
  }
  return { list, added }
}

// ---- Share text for friends who aren't on Dogleg ---------------------

// The round's page, by its short code when it has one. options: { via,
// channel } add the sharer (utils/invite.js buildRoundShareUrl), so a
// friend who joins from it is credited to them.
export function roundShareUrl(round, options = {}) {
  return buildRoundShareUrl(round, options)
}

const UNKNOWN_COURSE_NAMES = ['', 'Unknown Course', 'Course Name N/A']

// Where a round was played, for sentences ("at Torrey Pines Golf Course"),
// or null. The club name, else the course name, the same choice the
// database makes for its notifications (dogleg_round_place in
// social_growth.sql), so the share text and the "played with you"
// notification name the same place. getDisplayName tidies ALL-CAPS names.
export function roundPlace(round) {
  const club = String(round?.club_name || '').replace(/\s+/g, ' ').trim()
  const course = String(round?.course_name || '').replace(/\s+/g, ' ').trim()
  const name = club || (UNKNOWN_COURSE_NAMES.includes(course) ? '' : course)
  return name ? getDisplayName({ course_name: name, club_name: '' }) : null
}

// "I logged our round at Torrey Pines on Dogleg. See the card and log your
// score: <round link> Join me: <invite link>"
export function partnerShareText({ place, roundUrl, inviteUrl }) {
  const parts = [`I logged our round${place ? ` at ${place}` : ''} on Dogleg.`]
  if (roundUrl) parts.push(`See the card and log your score: ${roundUrl}`)
  if (inviteUrl) parts.push(`Join me: ${inviteUrl}`)
  return parts.join(' ')
}

// ---- Logging your score from a round you were tagged on -------------

const dateOnly = (value) => {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value || ''))
  return match && match[1] >= EARLIEST_DATE ? match[1] : null
}

// What the Add Round page fills in from the round you were tagged on: the
// course (in the shape CourseSearch's results use), the tees, the date, and
// 9 or 18 holes (and which nine). null when the round has no course.
// options.score: your own score, when you typed it on a friend's claim link
// (a whole number from 1 to 200; anything else is left out).
export function prefillFromRound(round, { score = null } = {}) {
  if (!round || !round.course_id) return null
  const declared = Number(round.holes_declared ?? round.holes_played)
  const holes = declared === 9 || declared === 18 ? declared : null
  const hasFront = round.front9 !== null && round.front9 !== undefined
  const hasBack = round.back9 !== null && round.back9 !== undefined
  return {
    course: {
      course_id: round.course_id,
      course_name: round.course_name || '',
      club_name: round.club_name || '',
      city: round.city || '',
      state: round.state || '',
    },
    teeId: round.tee_id || null,
    date: dateOnly(round.played_at),
    holes,
    // A nine with only a back-nine score was the back nine
    nineSide: holes === 9 && hasBack && !hasFront ? 'back' : 'front',
    score: Number.isInteger(score) && score >= 1 && score <= 200 ? score : null,
  }
}

export const partnersService = {
  // The partners of these rounds, for the round cards:
  // { data: { "<round id>": [partners] }, error }. Rounds the signed-in user
  // can't see are left out. Never throws.
  async getRoundPartners(roundIds) {
    const ids = [...new Set((Array.isArray(roundIds) ? roundIds : []).filter(isUuid))]
    if (ids.length === 0) return { data: {}, error: null }
    const data = {}
    let firstError = null
    for (let i = 0; i < ids.length; i += ROUNDS_PER_CALL) {
      const { data: page, error } = await callRpc('get_round_partners', { p_round_ids: ids.slice(i, i + ROUNDS_PER_CALL) })
      if (error) {
        firstError = firstError || error
        if (error.missing) break
        continue
      }
      Object.assign(data, normalizeMap(page))
    }
    return { data, error: firstError }
  },

  // Replace the partners on your own round: partnerIds are Dogleg golfers
  // (people you follow or who follow you), names are friends who aren't on
  // Dogleg. Newly tagged golfers are notified by the database.
  // droppedIds: golfers the list showed and the golfer took off in this
  // edit. The database needs them for one case: a friend who claimed
  // "Jake" from a claim link, taken off with Jake typed again ("that
  // wasn't Jake"). Without them it would keep that golfer, because an app
  // that loaded the list before the claim also sends "Jake". A database
  // from before December 2026 doesn't know droppedIds and answers
  // "missing": then the list is saved without them, as before.
  // data: the round's partners as saved. error.message is written for the
  // golfer when error.code is 22023 or 42501.
  async setRoundPartners(roundId, { partnerIds = [], names = [], droppedIds = [] } = {}) {
    const ids = [...new Set((Array.isArray(partnerIds) ? partnerIds : []).filter(isUuid))]
    const cleanNames = (Array.isArray(names) ? names : []).map(cleanPartnerName).filter(Boolean)
    const dropped = [...new Set((Array.isArray(droppedIds) ? droppedIds : []).filter(isUuid))]
      .filter((id) => !ids.includes(id))
    const args = { p_round_id: roundId, p_partner_ids: ids, p_names: cleanNames }
    let reply = null
    if (dropped.length > 0) {
      reply = await callRpc('set_round_partners', { ...args, p_dropped: dropped }, { rememberMissing: false })
      if (reply.error?.missing) reply = null
    }
    const { data, error } = reply || await callRpc('set_round_partners', args)
    if (error) return { data: null, error }
    return { data: normalizeMap(data)[roundId] || [], error: null }
  },

  // Add golfers and names to your own round, keeping everyone already on it.
  // For the picks made in the score form ("Who'd you play with?" above
  // Save Round), saved right after the round: set_round_partners REPLACES
  // the list, so saving just the picks would take off anyone already there
  // (the friend a round logged from their tag was tagged back to by
  // link_partner_round, say, and their note with them). Reads the round's
  // partners, adds the new ones after them (up to MAX_PARTNERS) and saves
  // the whole list. Nothing new: nothing is written.
  // stopped: an optional () => boolean, asked once the list has been read.
  // When it answers true (the caller has given up on this try), nothing is
  // written: a list read long ago may be out of date by then.
  // { data: the round's partners as saved, error }. Never throws.
  async addRoundPartners(roundId, { partnerIds = [], names = [] } = {}, { stopped = null } = {}) {
    const current = await partnersService.getRoundPartners([roundId])
    if (current.error) return { data: null, error: current.error }
    if (typeof stopped === 'function' && stopped()) {
      return { data: null, error: { code: 'stopped', message: 'Stopped before saving', missing: false } }
    }
    const list = current.data?.[roundId] || []
    const additions = [
      ...[...new Set((Array.isArray(partnerIds) ? partnerIds : []).filter(isUuid))]
        .map((id) => ({ partner_id: id })),
      ...(Array.isArray(names) ? names : []).map((name) => ({ partner_id: null, partner_name: name })),
    ]
    const merged = mergePartnerLists(list, additions)
    if (merged.added === 0) return { data: list, error: null }
    return partnersService.setRoundPartners(roundId, {
      partnerIds: merged.list.filter((p) => p.partner_id).map((p) => p.partner_id),
      names: merged.list.filter((p) => !p.partner_id).map((p) => p.partner_name),
    })
  },

  // A tagged golfer logged their own score from that game: link the two
  // rounds (the golfer who tagged them is tagged back and hears about it).
  // data: { status: 'linked' | 'already_linked' | 'relinked', taggedBack,
  // partners: { "<round id>": [partners] } }
  async linkPartnerRound(taggedRoundId, myRoundId) {
    if (!isUuid(taggedRoundId) || !isUuid(myRoundId)) {
      return { data: null, error: describeError({ message: 'Not a round id', code: '22023' }, false) }
    }
    const { data, error } = await callRpc('link_partner_round', {
      p_tagged_round_id: taggedRoundId,
      p_my_round_id: myRoundId,
    })
    if (error) return { data: null, error }
    return {
      data: {
        status: typeof data?.status === 'string' ? data.status : 'linked',
        taggedBack: data?.tagged_back === true,
        partners: normalizeMap(data?.partners),
      },
      error: null,
    }
  },

  // Who you played with lately, newest game first, for the picker's chips:
  // [{ id, username, full_name, avatar_url }]
  // A tagged golfer takes themselves off someone's round ("Remove me").
  // { data: { status: 'removed' | 'not_tagged' }, error }
  async removeMeFromRound(roundId) {
    if (!isUuid(roundId)) return { data: null, error: { message: 'Not a round id', missing: false } }
    return callRpc('remove_me_from_round', { p_round_id: roundId })
  },

  async getRecentPartners(limit = 8) {
    const { data, error } = await callRpc('get_recent_partners', { p_limit: limit })
    const list = Array.isArray(data)
      ? data.filter((p) => p && isUuid(p.id) && textOrNull(p.username)).map((p) => ({
          id: p.id,
          username: p.username,
          full_name: textOrNull(p.full_name),
          avatar_url: textOrNull(p.avatar_url),
        }))
      : []
    return { data: list, error }
  },

  // The round behind a "played with you" notification (/add?with=<id>),
  // for logging your own score from it. Resolves to { data, reason }:
  //   reason null: data is { round, tagger, place, prefill }
  //   'has_own_round': you already posted a round at that course around that
  //     date (before you were tagged); data is { round, tagger, place,
  //     prefill, candidates: [{ id, total_score, date }] } so the page can
  //     offer to link it instead of logging the same game twice
  //   'already_linked': you already logged yours; data is { round,
  //     myRoundId }
  //   'not_tagged': you aren't on it (any more); data is { round }
  //   'invalid' (not a round id), 'missing' (the SQL isn't installed),
  //   'unavailable' (gone, private, or not loaded), 'own' (your round),
  //   'no_course' (nothing to fill in)
  // options.score: your own score from a friend's claim link, filled in too
  async loadTaggedRound(roundId, userId, { score = null } = {}) {
    if (!isUuid(roundId) || !userId) return { data: null, reason: 'invalid' }

    let roundReply
    let partnersReply
    try {
      ;[roundReply, partnersReply] = await Promise.all([
        roundsService.getRound(roundId),
        partnersService.getRoundPartners([roundId]),
      ])
    } catch (error) {
      console.error('Could not open the tagged round:', error)
      return { data: null, reason: 'unavailable' }
    }

    if (partnersReply?.error?.missing) return { data: null, reason: 'missing' }
    const round = roundReply?.data
    if (!round || roundReply.error || partnersReply?.error) return { data: null, reason: 'unavailable' }
    if (round.user_id === userId) return { data: null, reason: 'own' }

    const mine = (partnersReply.data?.[round.id] || []).find((p) => p.partner_id === userId)
    if (!mine) return { data: { round }, reason: 'not_tagged' }
    if (mine.partner_round_id) return { data: { round, myRoundId: mine.partner_round_id }, reason: 'already_linked' }

    const prefill = prefillFromRound(round, { score })
    if (!prefill) return { data: null, reason: 'no_course' }
    const data = { round, tagger: round.profiles || null, place: roundPlace(round), prefill }

    // Posted your own round of that game before they tagged you? Logging it
    // again would count the same holes twice (handicap, stats, the Dogleg
    // Cup, the year in review, the feed)
    const candidates = await findOwnRoundsOfGame(userId, round.course_id, prefill.date)
    if (candidates.length > 0) return { data: { ...data, candidates }, reason: 'has_own_round' }
    return { data, reason: null }
  },
}

// One day either side of the tagged round's date (a round saved on another
// time zone's date still matches). The golfer chooses on the page, so a
// different round at the same course the next day is never linked by itself.
const shiftDate = (isoDate, days) => {
  const day = new Date(`${isoDate}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + days)
  return day.toISOString().slice(0, 10)
}

// Your own rounds at that course around that date, newest first:
// [{ id, total_score, date }]. Your own rows only (Row Level Security lets
// you read them anyway). A failed look-up is just "none found": the page
// then opens the score form as before.
async function findOwnRoundsOfGame(userId, courseId, isoDate) {
  if (!userId || !courseId || !isoDate) return []
  try {
    const { data, error } = await supabase
      .from('rounds')
      .select('id, total_score, played_at')
      .eq('user_id', userId)
      .eq('course_id', courseId)
      .gte('played_at', shiftDate(isoDate, -1))
      .lt('played_at', shiftDate(isoDate, 2))
      .or('is_deleted.is.null,is_deleted.eq.false')
      .order('played_at', { ascending: false })
      .limit(3)
    if (error) {
      console.error('Could not look for your own round of that game:', error)
      return []
    }
    return (Array.isArray(data) ? data : [])
      .filter((r) => r && isUuid(r.id))
      .map((r) => ({ id: r.id, total_score: numberOrNull(r.total_score), date: dateOnly(r.played_at) }))
  } catch (error) {
    console.error('Could not look for your own round of that game:', error)
    return []
  }
}

export default partnersService
