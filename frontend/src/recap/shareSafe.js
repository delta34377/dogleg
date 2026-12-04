// THE SHARE-SAFE RULE (the founder, 2026-12-04): a shared output may only
// show numbers and text that a private round's DAY (moved anywhere within
// its month) or COURSE (swapped for another course, holding the round's own
// score, par, holes and hole scores fixed) cannot change. The one exception
// is the handicap index, which has its own "Your handicap" switch (and is
// named in the Privacy Policy, 3.6).
//
// Shared outputs: the share film (its video, its poster and "Preview what
// friends see"), the lite film's share and poster, every picture that
// stands in for the film's (the poster's fallback, the v1 story's picture
// after any engine failure), the simpler version's own picture on a phone
// that can't play the film, the save sheet, the share text and file names,
// and the /j/{username}/r landing and its link preview (those two read no
// year data at all). The film the golfer watches in the app is not shared
// and keeps everything.
//
// This module is the one place their data comes from:
//   shareSafeFilm(film)          the film data forAudience(film, 'share')
//                                starts from (audience.js), so a share plan,
//                                its poster and its video never see an
//                                unsafe value;
//   shareSafeRecap(recap, opts)  the only numbers a stand-in picture or the
//                                simpler version's picture draws
//                                (StoryFallback drawRecapImage /
//                                recapShareTiles).
// Its proof: shareSafe.invariance.test.js (seeded seasons; every unsafe
// value fuzzed, private rounds moved within their month and to another
// course; every shared output compared byte for byte).
//
// What moves with a private round's day or course (database/*.sql; checked
// against the real get_year_recap / get_year_wrap), and so never leaves:
// - every Dogleg Score (a round's is measured against the median of the 20
//   rounds before it, private ones included, and its course's rating), so
//   no "Dogleg Score" chip, no DOGLEG SCORE end cell, no BEST DOGLEG SCORE
//   tile, and never a hero taken from best_dogleg_round;
// - badges (worked out from every earlier round in date order, and per
//   course), so no BADGES tile and no milestone that comes from a badge
//   ("First time under 80", "Personal best", "Course best"): a shared best
//   round's tag is only what its own score says ("Broke 90");
// - weeks in a row (a private round's week), so no WEEK STREAK tile;
// - how many courses were played, counting private rounds (a private
//   round at another course is one more): the shared count is the clubs
//   with public rounds, and the states line is theirs; with no year's
//   rounds to count them from (the lite film, a year of more than 150
//   rounds) no count at all;
// - which round is the best when a private round ties it (the later one
//   wins), so the stand-in's to-par only when no private round ties it,
//   checked over the whole year's rounds;
// - get_year_wrap's own caps: the newest 150 rounds (a private round's day
//   moves a round across the cut) and the 40 most played clubs and courses
//   (ranked counting private rounds): a year over 150 rounds shares the
//   lite film made from its v1 numbers, and the club and course lists are
//   used only when they surely hold every club or course with a public
//   round (public ones plus private rounds, at most 40).

import { deriveStates, scoreTag, tiesBest } from './derive'

// get_year_wrap's caps (database/year_wrap.sql max_rounds, max_clubs,
// max_courses)
export const WRAP_CAPS = Object.freeze({ rounds: 150, clubs: 40, courses: 40 })

// A shared private best round's id: which of two tied private rounds is the
// best depends on their days
export const PRIVATE_BEST_ID = 'private-best'

const NO_STATES = Object.freeze({ count: 0, onlyCode: null, onlyName: null, abroad: 0 })

// The best round as it may be shared: a private one tied by a public round
// is that public round (derive.js publicTwin, the latest such); a private
// one keeps only its score and the tag its score gives; no Dogleg Score;
// no tag from a badge
function safeBest(best) {
  if (!best || !best.hero) return null
  const src = best.hero.private === true && best.shareTwin ? best.shareTwin : best
  const priv = src.hero.private === true
  const hero = { ...src.hero, dog: null, better: null, badges: [] }
  return {
    hero: priv ? { ...hero, id: PRIVATE_BEST_ID } : hero,
    eyebrow: src.eyebrow,
    hasCard: !priv && src.hasCard === true,
    toPar: priv ? null : src.toPar,
    notation: priv ? 'none' : src.notation,
    tag: scoreTag(src.hero),
    dogChip: null,
    outIn: !priv && src.outIn === true,
    shareTwin: null,
  }
}

// The lite film's share (no rounds, v1 numbers only): the best round's
// score alone (v1's best_round: the lowest counting 18, whichever round it
// is), never a round from best_dogleg_round; no course count (v1's counts
// private rounds' courses) and so no courses part
function safeLite(film) {
  const b = film.best
  const fromBestRound = !!(b && b.hero && b.source === 'best_round' && Number.isInteger(b.hero.score))
  const hero = fromBestRound ? {
    id: 'best', on: null, month: 1, courseKey: null, clubKey: null, courseName: null, clubName: null,
    displayName: null, clubShort: null, holes: 18, score: b.hero.score, f9: null, b9: null, par: null,
    scores: null, pars: null, yards: null, nineCourse: false, private: false, counts: true, rated: false,
    dog: null, better: null, badges: [], sameDay: 1,
  } : null
  return {
    ...film,
    firstSeason: false,
    best: hero ? {
      hero, eyebrow: b.eyebrow, hasCard: false, toPar: null, notation: 'none', tag: null,
      dogChip: null, outIn: false, shareTwin: null, source: 'best_round',
    } : null,
    clubs: [],
    clubsTotal: 0,
    states: { ...NO_STATES },
    map: null,
    shareSafe: true,
  }
}

// What the year's rounds say about the lists get_year_wrap caps, from the
// rounds alone (all of them: not a truncated year)
function publicCounts(rounds) {
  const pub = rounds.filter((r) => !r.private)
  const clubs = new Set(pub.map((r) => r.clubKey).filter(Boolean))
  const courses = new Set(pub.map((r) => r.courseKey).filter(Boolean))
  return { clubs: clubs.size, courses: courses.size, privateRounds: rounds.length - pub.length }
}

// shareSafeFilm(film) -> FilmData: the film forAudience(film, 'share')
// starts from. Pure. A film already made safe comes back as it is.
export function shareSafeFilm(film) {
  if (!film || film.shareSafe === true) return film
  if (film.lite) return safeLite(film)
  // More than 150 rounds: which rounds get_year_wrap returns moves with a
  // private round's day, so the share is the lite film of v1's numbers
  // (derive.js liteTwin), with its own v1 reading of the handicap
  if (film.truncated) {
    return film.liteTwin ? safeLite(film.liteTwin) : safeLite({ ...film, lite: true, rounds: [], best: null })
  }
  const rounds = film.rounds.map((r) => ({ ...r, dog: null, better: null, badges: [] }))
  const n = publicCounts(film.rounds)
  // The club and course lists are get_year_wrap's 40 most played, ranked
  // counting private rounds: only when every club (course) there can be
  // is surely in them do they hold every one with a public round, whatever
  // a private round's course (a private round can add one club at most)
  const clubsWhole = n.clubs + n.privateRounds <= WRAP_CAPS.clubs
  const coursesWhole = n.courses + n.privateRounds <= WRAP_CAPS.courses
  const clubs = clubsWhole ? film.clubs.filter((c) => !c.privateOnly && c.publicRounds > 0) : []
  return {
    ...film,
    rounds,
    best: safeBest(film.best),
    clubs,
    // clubs with public rounds (a private round can't add one or take one
    // away); the courses part, the map and the end card count these
    clubsTotal: n.clubs,
    states: clubs.length ? deriveStates(clubs, { publicOnly: true }) : { ...NO_STATES },
    courses: coursesWhole ? film.courses : {},
    liteTwin: undefined,
    shareSafe: true,
  }
}

// ---- The pictures (StoryFallback drawRecapImage) -----------------------------

const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0)

// Whether a picture may print the best round's to-par: only for a public
// best round that no private round ties (derive.js tiesBest), checked over
// the whole year's rounds; never without them (no film data: buildFilmData
// threw, or the lite film; nor a truncated year), since v1 gives a tie to
// the later round and a private round tied with it can't be seen then
export function pictureVsPar(film, recap) {
  const best = recap?.best_round
  if (!best || best.is_private === true) return false
  const hero = film?.best?.hero
  const rounds = Array.isArray(film?.rounds) ? film.rounds : []
  if (!hero || hero.private === true || film?.lite || film?.truncated === true || !rounds.length) return false
  const ties = tiesBest(hero, rounds)
  return !rounds.some((r) => r.private === true && r.id !== hero.id && ties(r))
}

// How many courses a picture may say: the clubs with public rounds, from
// the year's own rounds (not the lite film, not a truncated year)
export function pictureCourses(film) {
  if (!film || film.lite || film.truncated === true || !Array.isArray(film.rounds)) return null
  return publicCounts(film.rounds).clubs
}

// shareSafeRecap(recap, { film, handicap }) -> the only numbers a picture
// that stands in for the film's, or the simpler version's own picture, may
// draw: the year, rounds, holes, strokes, the courses with public rounds
// (when the year's rounds are known), the best round's score (its to-par
// only when pictureVsPar), the handicap (the exception; `handicap`: a
// ready tile from the film's reading, false when "Your handicap" is off,
// undefined for v1's own reading), birdies and eagles, and reactions.
// Never a Dogleg Score, badges, weeks in a row, a date, a course's name or
// another golfer.
export function shareSafeRecap(recap, { film = null, handicap } = {}) {
  const r = recap || {}
  const h = r.handicap || {}
  const bestScore = Number(r.best_round?.total_score)
  return Object.freeze({
    shareSafe: true,
    year: r.year,
    rounds: count(r.rounds),
    holes: count(r.holes),
    strokes: count(r.strokes),
    courses: pictureCourses(film),
    best: Number.isFinite(bestScore) ? Object.freeze({
      score: Math.round(bestScore),
      vsPar: pictureVsPar(film, r) && Number.isFinite(Number(r.best_round.vs_par)) ? Number(r.best_round.vs_par) : null,
    }) : null,
    handicap: Object.freeze({
      start: Number.isFinite(h.start) ? h.start : null,
      end: Number.isFinite(h.end) ? h.end : null,
      change: Number.isFinite(h.change) ? h.change : null,
    }),
    handicapTile: handicap === undefined ? undefined : handicap,
    birdies: count(r.birdies),
    eagles: count(r.eagles),
    holesWithScores: count(r.holes_with_scores),
    reactions: count(r.reactions_received),
  })
}

export default shareSafeFilm
