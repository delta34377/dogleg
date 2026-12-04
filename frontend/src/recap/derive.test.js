import {
  buildFilmData, classify, compareHoles, deriveBestBall, deriveHoles, deriveMap, mayCount, pickHero, pickShareHero, tagFor, toParFor,
} from './derive'
import { holeOfYearLine } from './copy'
import { haversineMiles } from './mapTour'
import { normalizeWrap } from './normalizeWrap'
import { normalizeRecap } from '../services/recapService'
import { loadPersona } from './__fixtures__/personas'
import { filmOf } from './__fixtures__/films'

const P72 = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]

// A FilmRound for the pure helpers
const fr = (over = {}) => ({
  id: over.id || 'r', on: '2026-06-01', month: 6, courseKey: 'c1', clubKey: 'k1', courseName: 'Papago', clubName: 'Papago Golf Club',
  displayName: 'Papago Golf Club', clubShort: 'Papago', holes: 18, score: 90, f9: null, b9: null, par: 72, scores: null, pars: null,
  yards: null, nineCourse: false, private: false, counts: true, rated: true, dog: null, better: null, badges: [], sameDay: 1, ...over,
})

// A minimal v2 film from raw wrap rounds
function filmFrom(rounds, { recap = {}, wrapOver = {}, today = '2026-12-14' } = {}) {
  const raw = {
    year: 2026, rounds: rounds.length, holes: 0, strokes: 0, courses: 1, handicap: { start: null, end: null, change: null },
    rounds_by_month: Array(12).fill(0), ...recap,
  }
  const wrap = normalizeWrap({
    version: 2, today, tz: 'America/Phoenix', settings: { video: false }, tenure: { joined_on: '2024-01-01', rounds_before_year: 10 },
    rounds, rounds_total: rounds.length, truncated: false, courses: [], courses_total: 0, clubs: [], clubs_total: 0, handicap_series: [],
    ...wrapOver,
  })
  return buildFilmData({ recap: normalizeRecap(raw, 2026), wrap, username: 'alex_fairway', today })
}
const raw = (id, on, score, over = {}) => ({ id, on, course_key: 'c1', club_key: 'k1', course: 'Papago', club: 'Papago Golf Club', holes: 18, score, par: 72, same_day: 1, ...over })

describe('B3: the hero round', () => {
  test('18-hole rounds come before nines, even unrated; ties go to the latest', () => {
    const nine = fr({ id: 'nine', holes: 9, score: 38, par: 36 })
    const unrated18 = fr({ id: 'u18', holes: 18, score: 99, rated: false })
    expect(pickHero([nine, unrated18])).toEqual({ hero: unrated18, eyebrow: 'Best round' })
    const a = fr({ id: 'a', score: 85, on: '2026-03-01' })
    const b = fr({ id: 'b', score: 85, on: '2026-04-01' })
    expect(pickHero([a, b]).hero.id).toBe('b')
  })

  test('v1 best_round wins when it is in the year', () => {
    const a = fr({ id: 'a', score: 80 })
    const b = fr({ id: 'b', score: 82 })
    expect(pickHero([a, b], 'b').hero.id).toBe('b')
    expect(pickHero([a, b], 'zzz').hero.id).toBe('a')
  })

  test('nines: lowest to par when every nine has a par, else lowest score; partials: My round', () => {
    const n1 = fr({ id: 'n1', holes: 9, score: 40, par: 34 })
    const n2 = fr({ id: 'n2', holes: 9, score: 41, par: 36 })
    expect(pickHero([n1, n2])).toEqual({ hero: n2, eyebrow: 'Best nine' })
    const n3 = fr({ id: 'n3', holes: 9, score: 41, par: null })
    expect(pickHero([n1, n3]).hero.id).toBe('n1')
    const p = fr({ id: 'p', holes: 14, score: 70 })
    const q = fr({ id: 'q', holes: 12, score: 60 })
    expect(pickHero([p, q])).toEqual({ hero: q, eyebrow: 'My round' })
  })

  test('one round of the year is always "My round"', () => {
    expect(pickHero([fr({ id: 'only' })]).eyebrow).toBe('My round')
    expect(filmOf('thinTotal').best.eyebrow).toBe('My round')
  })

  test('the card is always the hero\'s own', () => {
    const typical = filmOf('typical')
    expect(typical.best.hero.score).toBe(80)
    expect(typical.best.hasCard).toBe(false)
    expect(typical.rounds.some((r) => r.scores)).toBe(true)
    expect(filmOf('thinHbh').best.hasCard).toBe(true)
    expect(filmOf('rich').best.hasCard).toBe(true)
  })

  test('to par only from a real par and within +9 (18) / +5 (9)', () => {
    expect(toParFor(fr({ score: 80, par: 72 }))).toBe('+8')
    expect(toParFor(fr({ score: 81, par: 72 }))).toBe('+9')
    expect(toParFor(fr({ score: 82, par: 72 }))).toBeNull()
    expect(toParFor(fr({ score: 72, par: 72 }))).toBe('E')
    expect(toParFor(fr({ score: 70, par: 72 }))).toBe('-2')
    expect(toParFor(fr({ score: 80, par: null }))).toBeNull()
    expect(toParFor(fr({ holes: 9, score: 41, par: 36 }))).toBe('+5')
    expect(toParFor(fr({ holes: 9, score: 42, par: 36 }))).toBeNull()
    expect(toParFor(fr({ holes: 14, score: 60, par: 56 }))).toBeNull()
  })

  test('notation: full within the to-par limit, circles above, none without pars', () => {
    expect(filmOf('rich').best.notation).toBe('full')
    expect(filmOf('thinHbh').best.notation).toBe('circles')
    expect(filmOf('typical').best.notation).toBe('none')
  })

  test('a scored hole without a par gets no notation', () => {
    const scores = [...P72.map((p) => p + 1)]
    scores[0] = 3
    const pars = [null, ...P72.slice(1)]
    const film = filmFrom([raw('h', '2026-06-01', 89, { scores, pars, par: 72 })])
    const best = film.best
    expect(best.notation).toBe('circles')
    const { cardBlocks } = require('./plan')
    const blocks = cardBlocks(best.hero.scores, best.hero.pars, best.notation).blocks
    expect(blocks[0].holes[0].note).toBeNull()
  })

  test('tags', () => {
    const at = (score, badges = []) => fr({ score, badges })
    expect(tagFor(at(89, ['broke_90']), 5)).toBe('First time under 90')
    expect(tagFor(at(89, ['broke_90']), 4)).toBe('Broke 90')
    expect(tagFor(at(84, ['personal_best']), 5)).toBe('Personal best')
    expect(tagFor(at(84, ['personal_best']), 2)).toBeNull()
    expect(tagFor(at(88), 0)).toBe('Broke 90')
    expect(tagFor(at(85), 0)).toBe('Broke 90')
    expect(tagFor(at(97), 0)).toBe('Broke 100')
    expect(tagFor(at(79), 0)).toBe('Broke 80')
    for (const s of [80, 90, 84, 72]) expect(tagFor(at(s), 0)).toBeNull()
    expect(tagFor(at(84, ['course_pr']), 0)).toBe('Course best')
    expect(tagFor(fr({ holes: 9, score: 38 }), 9)).toBeNull()
    expect(filmOf('rich').best.tag).toBe('First time under 80')
  })

  test('the chip is the hero\'s own Dogleg Score, from 6.5', () => {
    expect(filmOf('thinHbh').best.dogChip).toBe('Dogleg Score 7.4')
    expect(filmOf('rich').best.dogChip).toBe('Dogleg Score 8.6 · Heater')
    expect(filmOf('typical').best.dogChip).toBeNull()
  })
})

// The shared best round (pickShareHero; final pass rounds 3 and 4, and the
// review of the share-safe rule, rounds 0 to 2): picked from the year's
// rounds without any round's records flag, a tie always to the latest
// public round, else to the lowest private score, never by day. (The
// shared film's tag is only what its score says: shareSafe.js,
// shareSafe.invariance.test.js.)
describe('pickShareHero', () => {
  const priv = (id, month, score, over = {}) => fr({ id, on: `2026-0${month}-20`, month, score, private: true, ...over })
  const id = (rounds) => pickShareHero(rounds).hero.id

  test('a tied private best round gives way to the latest public round with the same holes and score', () => {
    const p = priv('p', 6, 79)
    const rounds = [fr({ id: 'q1', month: 3, on: '2026-03-01', score: 79 }), fr({ id: 'q2', month: 6, on: '2026-06-07', score: 79 }), fr({ id: 'q3', month: 6, on: '2026-06-08', score: 80 }), p]
    expect(pickShareHero(rounds)).toEqual({ hero: rounds[1], eyebrow: 'Best round', standing: true })
    // wherever the private round falls, and whatever round v1 named
    expect(id([p, ...rounds.slice(0, 3)])).toBe('q2')
    expect(id(rounds.filter((r) => r.score !== 79 || r.private))).toBe('p')
    // two private rounds tie: one of them (shared with its score alone)
    expect(pickShareHero([fr({ id: 'z', score: 85 }), priv('p1', 2, 80), priv('p2', 3, 80)]).hero.private).toBe(true)
    // through the film: the app's best round is v1's (the private one), the
    // share's the public one
    const film = filmFrom([
      raw('pub', '2026-06-07', 79, { counts: true, rated: true }),
      raw('prv', '2026-06-21', 79, { counts: true, rated: true, private: true }),
    ], { recap: { best_round: { id: 'prv', total_score: 79, played_at: '2026-06-21', is_private: true } } })
    expect(film.best.hero.id).toBe('prv')
    expect(id(film.rounds)).toBe('pub')
  })

  // Whether an 18 counts for records needs a plausible differential: a
  // private round's moves with its course's rating and slope (real engine:
  // the same private 148 counted at one course and not at another, and
  // v1's best round was the private 148 or the public 152; a private 59:
  // the public 66 or it), and a public hole-by-hole round's with the
  // golfer's index on its day, which counts private rounds (real engine,
  // round 2: a public 126 on a par-54 course counted with a private 150 on
  // May 3, and not with it on May 28 or at another course)
  test('no round\'s records flag is read, public or private', () => {
    const year = (countsPriv) => [fr({ id: 'a', on: '2026-03-01', month: 3, score: 152 }), fr({ id: 'b', on: '2026-04-05', month: 4, score: 155 }),
      priv('p', 5, 148, { counts: countsPriv })]
    expect(id(year(true))).toBe(id(year(false)))
    expect(id(year(false))).toBe('p')
    // a public 18: the same pick whether it counts or not
    const pub = (counts) => [fr({ id: 'u', on: '2026-05-15', month: 5, score: 126, par: 54, counts }), priv('p', 5, 150, { counts: true }),
      fr({ id: 'v', on: '2026-06-20', month: 6, score: 155 })]
    expect([id(pub(true)), id(pub(false))]).toEqual(['u', 'u'])
    const rest = (rounds) => { const { hero, ...o } = pickShareHero(rounds); return o }
    expect(rest(pub(false))).toEqual(rest(pub(true)))
    expect(rest(pub(true))).toEqual({ eyebrow: 'Best round', standing: true })
    // every 18's flag flipped, one at a time and all together: the same pick
    const mixed = [fr({ id: 'a', on: '2026-03-08', month: 3, score: 85, par: 70 }), fr({ id: 'b', on: '2026-05-08', month: 5, score: 82, par: 54 }),
      priv('p', 6, 83), fr({ id: 'c', on: '2026-07-08', month: 7, score: 61 }), priv('q', 8, 44)]
    const want = pickShareHero(mixed)
    expect(want.hero.id).toBe('b')
    for (let mask = 0; mask < 32; mask++) {
      const flipped = mixed.map((r, k) => ({ ...r, counts: ((mask >> k) & 1) === 1 }))
      expect([mask, pickShareHero(flipped)]).toEqual([mask, { ...want, hero: flipped.find((r) => r.id === 'b') }])
    }
    // a public 18 that could never count (a nine typed in as an 18) stands
    // only when no 18 does, as a private one
    expect(id([fr({ id: 'u', score: 40, counts: false }), fr({ id: 'c', score: 88 })])).toBe('c')
    expect(id([fr({ id: 'u', score: 40, counts: true }), fr({ id: 'c', score: 88 })])).toBe('c')
    expect(id([fr({ id: 'u', score: 40 }), fr({ id: 'v', score: 44 })])).toBe('u')
    expect(pickShareHero([fr({ id: 'u', score: 40 })]).standing).toBe(false)
    // a public 18 the engine doesn't count but could on some course stands
    expect(id([fr({ id: 'u', score: 70, counts: false }), fr({ id: 'c', score: 88 })])).toBe('u')
    expect(pickShareHero([fr({ id: 'u', score: 70, counts: false })]).standing).toBe(true)
  })

  // Final pass round 4: a nines-only year ties nines on score against par
  // (pickHero), so the shared pick ties on that key too
  test('a tied private best nine gives way to the latest public nine with the same score against par', () => {
    const nine = (rid, month, score, par, over = {}) => fr({ id: rid, on: `2026-0${month}-09`, month, holes: 9, score, par, ...over })
    const p = nine('p', 5, 40, 35, { private: true, on: '2026-05-20' })
    const rounds = [nine('a', 4, 46, 35), nine('b', 5, 41, 36), p, nine('c', 6, 47, 35)]
    expect(pickHero(rounds).hero.id).toBe('p')
    expect(pickShareHero(rounds)).toEqual({ hero: rounds[1], eyebrow: 'Best nine', standing: false })
    // without a par on every nine, the score alone
    const noPar = rounds.map((r) => (r.id === 'a' ? { ...r, par: null } : r))
    expect(id(noPar)).toBe('p')
    expect(id([...noPar.slice(0, 1), nine('d', 5, 40, 36), p])).toBe('d')
    expect(pickShareHero([p]).eyebrow).toBe('My round')
  })

  // Review of the rule, round 1 (real engine): two private nines tied on
  // to-par with different pars (a 41 on a par-35 nine, a 42 on a par-36
  // one, both +6). The tie went to the later of them, so the shared score
  // told their days' order. Now: the lower score, then the lower id
  test('two private nines tied on to-par: the lower score, never the later day', () => {
    const nine = (rid, on, score, par, over = {}) => fr({ id: rid, on, month: Number(on.slice(5, 7)), holes: 9, score, par, ...over })
    const pub = [nine('a', '2026-03-04', 49, 36), nine('b', '2026-04-12', 48, 36), nine('c', '2026-08-02', 50, 36)]
    const p42 = nine('p42', '2026-06-15', 42, 36, { private: true })
    for (const on of ['2026-06-05', '2026-06-25']) {
      const p41 = nine('p41', on, 41, 35, { private: true })
      const rounds = [...pub, p41, p42].sort((x, y) => (x.on < y.on ? -1 : 1))
      expect(pickShareHero(rounds).hero.id).toBe('p41')
    }
    // the same score on both (the same par): the lower id, whatever the days
    const twin = (on) => nine('p0', on, 42, 36, { private: true })
    expect(id([twin('2026-06-01'), p42])).toBe('p0')
    expect(id([p42, twin('2026-06-28')])).toBe('p0')
    // a public nine in the tie still takes it
    expect(id([...pub, nine('p41', '2026-06-05', 41, 35, { private: true }), p42, nine('d', '2026-07-01', 42, 36)])).toBe('d')
  })

  // Review of the rule, round 1: a private 18 stands only when its own
  // score and par say it could count on some course (the engine's 45 to
  // 160 strokes, and a differential of -10 or more against its par at the
  // neutral slope): a nine typed in as an 18 never becomes the shared best
  // round over the golfer's own best (v1's, the lowest 18 that counts)
  // while another 18 stands (since round 2 the same for a public 18)
  test('a private 18 that could never count does not stand', () => {
    const pub = [fr({ id: 'a', on: '2026-03-08', month: 3, score: 85 }), fr({ id: 'b', on: '2026-05-08', month: 5, score: 88 })]
    for (const score of [18, 40, 44, 50, 61]) {
      const p = priv('p', 8, score, { counts: false })
      expect([score, mayCount(p), id([...pub, p])]).toEqual([score, false, 'a'])
    }
    for (const score of [62, 79, 148, 160]) {
      const p = priv('p', 8, score, { counts: false })
      expect([score, mayCount(p)]).toEqual([score, true])
    }
    expect(id([...pub, priv('p', 8, 62, { counts: false })])).toBe('p')
    expect(mayCount(priv('p', 8, 161))).toBe(false)
    // against its own par: a par-60 executive 18 of 52 could count, a par
    // of 27 to 40 (a nine-hole course's) is doubled, no par reads as 72
    expect(mayCount(priv('p', 8, 52, { par: 60 }))).toBe(true)
    expect(mayCount(priv('p', 8, 59, { par: 35 }))).toBe(false)
    expect(mayCount(priv('p', 8, 60, { par: 35 }))).toBe(true)
    expect(mayCount(priv('p', 8, 61, { par: null }))).toBe(false)
    // its records flag is still never read, nor whether it is private
    expect(mayCount(priv('p', 8, 79, { counts: true }))).toBe(mayCount(priv('p', 8, 79, { counts: false })))
    expect(mayCount(priv('p', 8, 61))).toBe(mayCount(fr({ id: 'p', score: 61, counts: true })))
    // with nothing else to stand, the lowest 18 (as the app film picks it)
    expect(pickShareHero([priv('p', 8, 40)])).toEqual({ hero: priv('p', 8, 40), eyebrow: 'My round', standing: false })
  })
})

describe('B4: holes of note', () => {
  test('classification: an ace is not an eagle; albatross; pars', () => {
    expect(classify(1, 3)).toBe('ace')
    expect(classify(1, 4)).toBe('ace')
    expect(classify(3, 5)).toBe('eagle')
    expect(classify(2, 5)).toBe('eagle')
    expect(classify(3, 4)).toBe('birdie')
    expect(classify(4, 4)).toBe('par')
    expect(classify(5, 4)).toBeNull()
    expect(classify(4, null)).toBeNull()
  })

  test('rich: 12 birdies, 1 eagle, 1 ace, the ace is the hole of the year', () => {
    const { holes } = filmOf('rich')
    expect(holes.counts).toEqual(expect.objectContaining({ birdies: 12, eagles: 1, aces: 1 }))
    expect(holes.underPar).toHaveLength(14)
    expect(holes.underPar[holes.heroIndex].kind).toBe('ace')
    expect(holeOfYearLine(holes.underPar[holes.heroIndex])).toBe('Hole in one')
  })

  test('a fake card (no pars) is never classified', () => {
    const film = filmFrom([raw('f', '2026-06-01', 85, { scores: P72.map((p) => p), pars: null })])
    expect(film.holes.underPar).toHaveLength(0)
    expect(film.holes.counts.pars).toBe(0)
  })

  test('a nine played twice gives holes 1-9', () => {
    const { holes } = filmOf('nineTwice')
    expect(holes.underPar.map((h) => [h.slot, h.hole])).toEqual([[3, 3], [12, 3]])
    expect(holes.underPar.every((h) => h.si === null)).toBe(true)
  })

  test('hero-hole ordering: ace, most under par, hardest, longest, latest, slot', () => {
    const h = (over) => ({ kind: 'birdie', par: 4, score: 3, si: null, yards: null, order: 0, slot: 1, ...over })
    expect(compareHoles(h({ kind: 'ace', score: 1, par: 3 }), h({ kind: 'eagle', score: 2, par: 5 }))).toBeLessThan(0)
    expect(compareHoles(h({ kind: 'eagle', score: 3, par: 5 }), h({}))).toBeLessThan(0)
    expect(compareHoles(h({ si: 1 }), h({ si: 4 }))).toBeLessThan(0)
    expect(compareHoles(h({ si: 9 }), h({ si: null }))).toBeLessThan(0)
    expect(compareHoles(h({ yards: 420 }), h({ yards: 380 }))).toBeLessThan(0)
    expect(compareHoles(h({ yards: 380 }), h({ yards: null }))).toBeLessThan(0)
    expect(compareHoles(h({ order: 5 }), h({ order: 2 }))).toBeLessThan(0)
    expect(compareHoles(h({ slot: 2 }), h({ slot: 7 }))).toBeLessThan(0)
  })

  test('every hole-of-year line', () => {
    const line = (over) => holeOfYearLine({ kind: 'birdie', par: 4, score: 3, si: null, yards: null, clubShort: 'Papago', ...over })
    expect(line({ kind: 'ace', score: 1, par: 3 })).toBe('Hole in one')
    expect(line({ kind: 'eagle', score: 2, par: 5 })).toBe('Albatross on a par 5')
    expect(line({ kind: 'eagle', score: 3, par: 5 })).toBe('Eagle on a par 5')
    expect(line({ si: 1 })).toBe('Birdie on the hardest hole at Papago')
    expect(line({ si: 1, clubShort: null })).toBe('Birdie on the hardest hole on the course')
    expect(line({ si: 2 })).toBe('Birdie on the 2nd-hardest hole at Papago')
    expect(line({ si: 3, clubShort: null })).toBe('Birdie on the 3rd-hardest hole on the course')
    expect(line({ si: 6 })).toBe('Birdie on the 6th-hardest hole at Papago')
    expect(line({ si: 7, yards: 412 })).toBe('Birdie on a 412-yard par 4')
    expect(line({})).toBe('Birdie on a par 4')
    const typical = filmOf('typical').holes
    expect(holeOfYearLine(typical.underPar[typical.heroIndex])).toBe('Birdie on the hardest hole at Papago')
    expect(typical.underPar[typical.heroIndex].yards).toBe(412)
  })

  test('pars: rows of pars only, latest 8, most in a round', () => {
    const { holes } = filmOf('parsOnly')
    expect(holes.underPar).toHaveLength(0)
    expect(holes.counts.pars).toBe(7)
    expect(holes.parsRows.map((r) => r.pars)).toEqual([2, 2, 3])
    expect(holes.mostParsInRound).toBe(3)
    const many = deriveHoles(Array.from({ length: 10 }, (_, i) => fr({ id: `r${i}`, scores: P72, pars: P72 })), new Map())
    expect(many.parsRows).toHaveLength(8)
    expect(many.parsRows[0].roundId).toBe('r2')
  })
})

describe('clubs, short names and states', () => {
  test('clubs are counted, not courses: a 27-hole club is one place', () => {
    const rich = filmOf('rich')
    expect(rich.clubsTotal).toBe(9)
    const kierland = rich.clubs.find((c) => c.clubKey === 'club-kierland')
    expect(kierland.rounds).toBe(8)
    expect(rich.clubs[0].clubKey).toBe('club-kierland')
  })

  // (B2 names no course any more: its towers are months)
  test('clubShort is the same string in B4 and B5 data', () => {
    const film = filmOf('typical')
    const papagoRound = film.rounds.find((r) => r.clubKey === 'club-papago')
    const papagoClub = film.clubs.find((c) => c.clubKey === 'club-papago')
    const hole = film.holes.underPar.find((h) => h.roundId === papagoRound.id || film.rounds.find((r) => r.id === h.roundId).clubKey === 'club-papago')
    expect(papagoRound.clubShort).toBe('Papago')
    expect(papagoClub.short).toBe('Papago')
    expect(hole.clubShort).toBe('Papago')
  })

  test('skylines from tee yards, else pars', () => {
    const typical = filmOf('typical')
    expect(typical.clubs.find((c) => c.clubKey === 'club-papago').skyline).toEqual(expect.objectContaining({ kind: 'yards', holes: 18 }))
    expect(typical.clubs.find((c) => c.clubKey === 'club-encanto').skyline.kind).toBe('pars')
    const nine = filmOf('nineTwice').clubs[0].skyline
    expect(nine.holes).toBe(9)
    expect(nine.values).toHaveLength(9)
  })

  test('states: US codes, abroad counted apart', () => {
    expect(filmOf('rich').states).toEqual({ count: 3, onlyCode: null, onlyName: null, abroad: 1 })
    expect(filmOf('typical').states).toEqual({ count: 1, onlyCode: 'AZ', onlyName: 'Arizona', abroad: 0 })
    const rich = filmOf('rich')
    expect(rich.clubs.find((c) => c.clubKey === 'club-cabo').abroad).toBe(true)
    expect(rich.clubs.find((c) => c.clubKey === 'club-rancho').state).toBe('CA')
  })
})

describe('B6: handicap', () => {
  const hcp = (start, end, series = [], over = {}) => {
    const film = filmFrom([raw('a', '2026-06-01', 90)], {
      recap: { handicap: { start, end, change: start !== null && end !== null ? Math.round((end - start) * 10) / 10 : null } },
      wrapOver: { handicap_series: series, ...over },
    })
    return film.handicap
  }

  test('kinds: down / up / first / steady; under 0.1 is steady', () => {
    expect(hcp(15.0, 14.0).kind).toBe('down')
    expect(hcp(12.0, 13.4).kind).toBe('up')
    expect(hcp(null, 22.6).kind).toBe('first')
    expect(hcp(14.0, 14.0).kind).toBe('steady')
    expect(hcp(14.0, 14.04).kind).toBe('steady')
    expect(hcp(null, null).kind).toBeNull()
  })

  test('tenths, never raw floats', () => {
    const a = hcp(15.0, 14.9)
    expect(a.kind).toBe('down')
    expect(a.delta).toBe(0.1)
    expect(hcp(15.0, 14.95).kind).toBe('down')
    expect(hcp(15.0, 15.1).kind).toBe('up')
  })

  test('end is always v1\'s; the series gets today when it ends elsewhere', () => {
    const h = hcp(16.0, 14.2, [{ on: '2026-05-01', index: 15.1 }, { on: '2026-08-01', index: 14.6 }])
    expect(h.end).toBe(14.2)
    // (v1's start index, marked as the year's start: a point get_year_wrap
    // dates 1 January is a day someone played)
    expect(h.series[0]).toEqual({ on: '2026-01-01', index: 16.0, start: true })
    expect(h.series.slice(1).some((p) => 'start' in p)).toBe(false)
    expect(h.series[h.series.length - 1]).toEqual({ on: '2026-12-14', index: 14.2 })
    expect(h.sinceMonth).toBe(1)
  })

  test('personas', () => {
    const typical = filmOf('typical').handicap
    expect(typical).toEqual(expect.objectContaining({ kind: 'down', chart: true, sinceMonth: 5, end: 14.0, delta: 2.1, showLow: false }))
    const lateRise = filmOf('lateRise').handicap
    expect(lateRise).toEqual(expect.objectContaining({ kind: 'down', chart: true, showLow: true, delta: 0.1, low: 12.0 }))
    const up = filmOf('upIndex').handicap
    expect(up).toEqual(expect.objectContaining({ kind: 'up', chart: true, showLow: true, start: 12.0, end: 13.4, low: 11.6 }))
    expect(filmOf('steadyIndex').handicap.kind).toBe('steady')
    const nines = filmOf('onlyNines').handicap
    expect(nines).toEqual(expect.objectContaining({ kind: 'first', firstRounds: null, end: 21.0, chart: false }))
    expect(filmOf('firstBuilt').handicap).toEqual(expect.objectContaining({ kind: 'first', firstRounds: 5 }))
    expect(filmOf('twoClubs').handicap).toEqual(expect.objectContaining({ kind: 'first', firstRounds: null }))
  })

  test('lite: from v1 change, never a chart', () => {
    expect(buildFilmData(loadPersona('v1Up')).handicap).toEqual(expect.objectContaining({ kind: 'up', chart: false, start: 12.3, delta: 1.1, sinceMonth: 1 }))
    expect(buildFilmData(loadPersona('v1Only')).handicap).toEqual(expect.objectContaining({ kind: 'down', chart: false, delta: 1.8 }))
    expect(buildFilmData(loadPersona('v1Bare')).handicap.kind).toBeNull()
  })
})

describe('best-ball card (A8)', () => {
  const card = (total, specials = {}) => {
    const s = P72.map((p) => p + 1)
    Object.entries(specials).forEach(([k, v]) => { s[Number(k) - 1] = v })
    let diff = total - s.reduce((a, b) => a + b, 0)
    for (let i = 0; diff !== 0 && i < 18; i++) {
      if (specials[i + 1] !== undefined) continue
      if (diff < 0) { s[i] -= 1; diff += 1 } else { s[i] += 1; diff -= 1 }
    }
    return s
  }
  const q = (id, on, total, over = {}) => fr({ id, on, score: total, scores: card(total, over.specials), pars: P72, ...over })

  test('needs 2 qualifying 18s at one course and must beat every 18 there', () => {
    expect(deriveBestBall([q('a', '2026-03-01', 88)], new Map())).toBeNull()
    const bb = deriveBestBall([q('a', '2026-03-01', 88, { specials: { 1: 3 } }), q('b', '2026-04-01', 86, { specials: { 2: 3 } })], new Map())
    expect(bb).toEqual(expect.objectContaining({ courseKey: 'c1', k: 2 }))
    expect(bb.total).toBe(bb.scores.reduce((x, y) => x + y, 0))
    expect(bb.total).toBeLessThan(86)
    const tooGood = fr({ id: 'z', score: 60, scores: null, pars: null })
    expect(deriveBestBall([q('a', '2026-03-01', 88), q('b', '2026-04-01', 86), tooGood], new Map())).toBeNull()
  })

  test('qualifying: 18 holes, not a nine played twice, every slot scored with a par', () => {
    const nine = q('n', '2026-03-01', 80, { nineCourse: true })
    const partial = q('p', '2026-03-02', 80, { scores: [...card(80).slice(0, 17), null] })
    const noPars = q('x', '2026-03-03', 80, { pars: null })
    expect(deriveBestBall([nine, partial, noPars, q('a', '2026-04-01', 88)], new Map())).toBeNull()
  })

  test('the course with the most qualifying rounds; ties: latest, then key', () => {
    const rounds = [
      q('a1', '2026-03-01', 88, { courseKey: 'A', specials: { 1: 3 } }), q('a2', '2026-03-02', 87, { courseKey: 'A', specials: { 2: 3 } }),
      q('b1', '2026-05-01', 88, { courseKey: 'B', specials: { 1: 3 } }), q('b2', '2026-05-02', 87, { courseKey: 'B', specials: { 2: 3 } }),
    ]
    expect(deriveBestBall(rounds, new Map()).courseKey).toBe('B')
    rounds.push(q('a3', '2026-01-01', 89, { courseKey: 'A', specials: { 3: 2 } }))
    expect(deriveBestBall(rounds, new Map()).courseKey).toBe('A')
  })

  test('pars from the course card when complete; notation by the total to par', () => {
    const course = { pars: P72.map((p) => (p === 3 ? 3 : p)) }
    const bb = deriveBestBall([q('a', '2026-03-01', 88, { specials: { 1: 3 } }), q('b', '2026-04-01', 86, { specials: { 2: 3 } })], new Map([['c1', course]]))
    expect(bb.pars).toEqual(course.pars)
    expect(bb.notation).toBe(bb.total - 72 <= 9 ? 'full' : 'circles')
    expect(filmOf('rich').bestBall).toEqual(expect.objectContaining({ courseKey: 'course-papago', k: 3, notation: 'full' }))
  })

  test('personas', () => {
    const bb = filmOf('bestBall').bestBall
    expect(bb.k).toBe(4)
    expect(bb.private).toBe(true)
    expect(filmOf('typical').bestBall).toBeNull()
  })
})

describe('map (A5-A7)', () => {
  const club = (key, lat, lng, over = {}) => ({ clubKey: key, short: key, lat, lng, rounds: 1, publicRounds: 1, privateOnly: false, abroad: false, ...over })

  test('lower 48 + DC only: abroad, Alaska, Hawaii and no coordinates are left off', () => {
    const map = deriveMap([], [
      club('phx', 33.45, -111.95), club('tus', 32.22, -110.97), club('hon', 21.3, -157.85), club('anc', 61.2, -149.9),
      club('tor', 43.65, -79.38, { abroad: true }), club('none', null, null),
    ])
    expect(map.pins.map((p) => p.clubKey)).toEqual(['phx', 'tus'])
    expect(deriveMap([], [club('phx', 33.45, -111.95), club('hon', 21.3, -157.85)])).toBeNull()
  })

  test('regional up to 900 miles, else national', () => {
    expect(deriveMap([], [club('phx', 33.45, -111.95), club('sd', 32.9, -117.25)]).scope).toBe('regional')
    expect(deriveMap([], [club('phx', 33.45, -111.95), club('fl', 27.33, -82.51)]).scope).toBe('national')
    expect(filmOf('typical').map.scope).toBe('regional')
    expect(filmOf('rich').map.scope).toBe('national')
  })

  test('stops: same-club runs collapse, at most 6, sampled evenly; none when dates are unreliable', () => {
    const clubs = Array.from({ length: 12 }, (_, i) => club(`c${i}`, 33 + i * 0.05, -112))
    const rounds = []
    for (let i = 0; i < 12; i++) {
      rounds.push(fr({ id: `r${i}a`, clubKey: `c${i}`, on: `2026-0${1 + Math.floor(i / 2)}-0${1 + (i % 2) * 2}` }))
      rounds.push(fr({ id: `r${i}b`, clubKey: `c${i}`, on: `2026-0${1 + Math.floor(i / 2)}-0${2 + (i % 2) * 2}` }))
    }
    const map = deriveMap(rounds, clubs)
    expect(map.stops).toHaveLength(6)
    expect(map.stops[0].roundId).toBe('r0a')
    expect(map.stops[5].roundId).toBe('r11a')
    expect(deriveMap(rounds, clubs, { datesReliable: false }).stops).toEqual([])
    expect(filmOf('backfill').datesReliable).toBe(false)
    expect(filmOf('typical').datesReliable).toBe(true)
  })

  // Founder feedback round 1: the evenly sampled stops were the same club
  // three times in a row (three stops, no line), and hops between two clubs
  // 1.3 miles apart drew lines too short to see
  test('stops: a trip to each group of courses, never the same place twice in a row, clubs a mile apart are one place', () => {
    const stops = filmOf('roadTrip').map.stops
    expect(stops.map((s) => `${s.on} ${s.clubKey}`)).toEqual([
      '2026-02-07 club-cypress', '2026-02-12 club-gulfpines', '2026-04-18 club-harbor', '2026-09-05 club-lantern',
      '2026-10-03 club-bluebonnet', '2026-11-07 club-orangegrove',
    ])
    // a year at two clubs 1.2 miles apart and one 15 miles away: the close pair never makes a stop after the other
    const clubs = [club('a', 42.25, -71.0, { rounds: 6 }), club('b', 42.265, -71.012, { rounds: 5 }), club('c', 42.47, -71.06)]
    const rounds = ['a', 'b', 'a', 'b', 'c', 'a', 'b', 'a', 'b', 'a'].map((k, i) => fr({ id: `x${i}`, clubKey: k, on: `2026-0${1 + Math.floor(i / 2)}-${i % 2 ? '20' : '06'}` }))
    const near = deriveMap(rounds, clubs).stops.map((s) => s.clubKey)
    expect(near).toEqual(['a', 'c', 'a'])
    // a metro of clubs 3.5 miles apart in a row is never one place (no chain)
    const metro = Array.from({ length: 12 }, (_, i) => club(`m${i}`, 33 + i * 0.05, -112))
    const visits = metro.map((c, i) => fr({ id: `m${i}`, clubKey: c.clubKey, on: `2026-${String(1 + i).padStart(2, '0')}-10` }))
    expect(new Set(deriveMap(visits, metro).stops.map((s) => s.clubKey)).size).toBe(6)
  })

  test('farthest from the most played club (10 miles or more), within 25 miles (4+ pins, k >= 2)', () => {
    const typical = filmOf('typical').map
    expect(typical.mostPlayedKey).toBe('club-papago')
    expect(typical.farthest).toEqual(expect.objectContaining({ fromShort: 'Papago', toShort: 'Grayhawk', miles: 16 }))
    expect(typical.within25).toEqual({ k: 3, ofShort: 'Papago' })
    const near = deriveMap([], [club('a', 33.45, -111.95, { rounds: 3 }), club('b', 33.46, -111.96)])
    expect(near.farthest).toBeNull()
    expect(near.within25).toBeNull()
  })

  // Review round 7: the shared film's end line named a club on the most
  // played club's spot (one spot on the whole map, sharing its name), a few
  // miles farther off than it, so the line named a pin with no name of its
  // own. Those clubs count as the most played club; across 40 seeded
  // seasons too (map.labels.test.js)
  test('the shared end line never names a club on the most played club\'s spot but that club', () => {
    const home = club('aaa-home', 40.08, -75.31, { publicRounds: 9, rounds: 9 })
    const next = club('aab-next', 40.1, -75.2, { publicRounds: 2, rounds: 2 })
    const far = club('zzz-far', 33.45, -111.95, { publicRounds: 1, rounds: 1 })
    const share = deriveMap([], [home, next, far], { audience: 'share' })
    expect(share.scope).toBe('national')
    expect(haversineMiles(next, far)).toBeGreaterThan(haversineMiles(home, far))
    expect(share.farthest).toEqual(expect.objectContaining({ apart: true, fromKey: 'aaa-home', clubKey: 'zzz-far', miles: Math.round(haversineMiles(home, far)) }))
    // (off its spot the farthest pair stands: a club 270 miles from home)
    const off = club('aab-off', 42.36, -71.06, { publicRounds: 2, rounds: 2 })
    expect(deriveMap([], [home, off, far], { audience: 'share' }).farthest).toEqual(expect.objectContaining({ fromKey: 'aab-off', clubKey: 'zzz-far' }))
    // (the app film's line is measured from the most played club anyway)
    expect(deriveMap([], [home, next, far]).farthest).toEqual(expect.objectContaining({ fromKey: 'aaa-home', clubKey: 'zzz-far' }))
  })

  test('the app map shows private-only clubs and says so', () => {
    const app = filmOf('mapMixed').map
    expect(app.pins.map((p) => p.clubKey)).toContain('club-coyote')
    expect(app.private).toBe(true)
    expect(app.farthest.toShort).toBe('Coyote Hills')
    expect(app.pins.find((p) => p.clubKey === 'club-dobson')).toBeUndefined()
  })
})

describe('the whole film', () => {
  test('complete from the local today; Dec 31 is not complete', () => {
    const p = loadPersona('typical')
    expect(buildFilmData({ ...p, wrap: { ...p.wrap, today: '2026-12-31' } }).complete).toBe(false)
    expect(buildFilmData({ ...p, wrap: { ...p.wrap, today: '2027-01-01' } }).complete).toBe(true)
    expect(buildFilmData({ ...p, wrap: { ...p.wrap, today: null }, today: '2026-12-31' }).complete).toBe(false)
  })

  test('firstSeason: joined this year with no earlier rounds', () => {
    expect(filmOf('thinTotal').firstSeason).toBe(true)
    expect(filmOf('typical').firstSeason).toBe(false)
    expect(buildFilmData(loadPersona('v1Only')).firstSeason).toBe(false)
  })

  test('totals; truncated years use v1\'s', () => {
    const typical = filmOf('typical')
    expect(typical.totals).toEqual({ rounds: 11, holes: 198, shots: 968 })
    const big = filmOf('big')
    expect(big.truncated).toBe(true)
    expect(big.rounds).toHaveLength(150)
    expect(big.totals.rounds).toBe(160)
    expect(big.totals.shots).toBe(loadPersona('big').recap.strokes)
  })

  test('username only when it is a valid invite username', () => {
    const p = loadPersona('typical')
    expect(buildFilmData({ ...p, username: 'bad name!' }).username).toBeNull()
    expect(buildFilmData(p).username).toBe('alex_fairway')
  })

  test('lite: v1 best rounds', () => {
    const noBest = buildFilmData(loadPersona('v1NoBest'))
    expect(noBest.lite).toBe(true)
    expect(noBest.best.eyebrow).toBe('My round')
    expect(noBest.best.hero.score).toBe(45)
    expect(buildFilmData(loadPersona('v1Bare')).best).toBeNull()
    const only = buildFilmData(loadPersona('v1Only'))
    expect(only.best.eyebrow).toBe('Best round')
    expect(only.best.toPar).toBeNull()
    expect(only.monthRounds.filter((n) => n > 0)).toEqual([1, 2, 1, 2, 2])
  })

  test('never copies other golfers or v1 extras', () => {
    for (const id of ['typical', 'v1Only', 'rich']) {
      const json = JSON.stringify(buildFilmData(loadPersona(id)))
      expect(json).not.toMatch(/fan_should_not_show|partner_should_not_show|Should Not Show/)
      expect(json).not.toMatch(/most_played|reactions|comments/)
    }
  })

  test('never throws on odd data', () => {
    expect(() => buildFilmData({ recap: normalizeRecap({}, 2026), wrap: normalizeWrap({ version: 2 }) })).not.toThrow()
    expect(() => buildFilmData({ recap: normalizeRecap(null, 2026), wrap: null })).not.toThrow()
    const odd = filmFrom([raw('x', '2026-02-02', 50, { holes: null, scores: [3, null, ...Array(16).fill(null)], pars: Array(18).fill(null), course: null, club: null })])
    expect(odd.best.hero.displayName).toBeNull()
    expect(odd.best.hasCard).toBe(false)
  })
})
