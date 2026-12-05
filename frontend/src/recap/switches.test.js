// ONE FILM (founder, 2026-12-05: "No one's video should be different from
// what they see"): the golfer's four switches are the only thing between
// the film's data and its plan (switches.js withSwitches, applied by
// planFilm). Every persona, the photo variants and some years made private,
// under all 16 switch sets: each switch takes off exactly what it says,
// everywhere, and nothing else; private rounds are in the film like any
// other round; the to-par limit and other golfers stay out.

import { cleanToggles, listSwitches, withSwitches } from './switches'
import { planFilm } from './plan'
import { buildFilmData } from './derive'
import { normalizeRecap } from '../services/recapService'
import { normalizeWrap } from './normalizeWrap'
import { CELL, TAG_COURSE_BEST, TAG_PERSONAL_BEST, tagFirstUnder } from './copy'
import { DEFAULT_TOGGLES } from './contracts'
import { PERSONA_IDS, YEAR, buildPersona } from './__fixtures__/personas'
import { ALL_TOGGLES, filmOf, privateVariant } from './__fixtures__/films'
import { filmFromRaw, rawWithPhotos } from './__fixtures__/photos'

const OFF = (k) => ({ ...DEFAULT_TOGGLES, [k]: false })
const ids = (plan) => plan.beats.map((b) => b.id)
const beatOf = (plan, id) => plan.beats.find((b) => b.id === id) || null
const strip = ({ start, ...b }) => b

const PHOTO_VARIANTS = ['typical', 'richPrivate', 'allPrivate', 'homeCourse', 'mapMixed', 'big', 'nineTwice']
const PRIVATE_VARIANTS = {
  thinHbhPrivate: () => privateVariant('thinHbh', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  typicalHbhPrivate: () => privateVariant('typical', (raw) => { raw.wrap.rounds.forEach((r) => { if (Array.isArray(r.scores)) r.private = true }) }),
  richHalfPrivate: () => privateVariant('rich', (raw) => { raw.wrap.rounds.forEach((r, i) => { if (i % 2) r.private = true }) }),
  twoClubsOnePrivate: () => privateVariant('twoClubs', (raw) => { raw.wrap.rounds.forEach((r) => { if (r.club_key === 'club-grayhawk') r.private = true }) }),
  nineTwicePrivate: () => privateVariant('nineTwice', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
}
const SUBJECTS = [
  ...PERSONA_IDS.map((id) => [id, () => filmOf(id)]),
  ...PHOTO_VARIANTS.map((id) => [`${id}+photos`, () => filmFromRaw(rawWithPhotos(id), id)]),
  ...Object.entries(PRIVATE_VARIANTS),
]

// Every course and club name the film's data has (private rounds' too)
function namesOf(film) {
  const out = new Set()
  const add = (...n) => n.forEach((x) => x && out.add(x))
  for (const r of film.rounds) add(r.courseName, r.clubName, r.displayName, r.clubShort)
  for (const c of film.clubs) add(c.name, c.short)
  const h = film.best?.hero
  if (h) add(h.courseName, h.clubName, h.displayName, h.clubShort)
  return [...out]
}

// What a beat shows or says (its caption and view model), without the keys
// and facts that only identify things (a club or course key can hold a
// typed name: 'course:name:<name>|...')
function shown(beat) {
  const omit = new Set(['facts', 'heroFact', 'clubKey', 'courseKey', 'roundId', 'fromKey', 'endKeys', 'tour'])
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !omit.has(k)).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return JSON.stringify({ caption: beat.caption, data: walk(beat.data) })
}

// The leaf keys whose values differ between two beats' view models
function changedKeys(a, b, key = '', out = new Set()) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    if (Array.isArray(a)) {
      if (a.length !== b.length) out.add(key)
      for (let i = 0; i < Math.min(a.length, b.length); i++) changedKeys(a[i], b[i], key, out)
      return out
    }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) changedKeys(a[k], b[k], k, out)
    return out
  }
  out.add(key)
  return out
}

// What "Course names" may change in a part: its words that name a course
// or club (and the facts that say so), the birdie cells' months, the map's
// labels, dated captions and end line, a one-club part's title
const NAME_KEYS = new Set([
  'course', 'caption', 'facts', 'heroFact', 'club', 'month', 'label', 'line', 'line1', 'line2', 'line3', 'yardsSuffix',
  'name', 'title', 'titleIsState', 'stateLine', 'endLine', 'endParts', 'endKeys',
])

describe.each(SUBJECTS)('%s', (id, make) => {
  test('every switch on: the film\'s own data; the same switches twice: the same film', () => {
    const film = make()
    const { toggles, ...rest } = withSwitches(film, DEFAULT_TOGGLES)
    expect(toggles).toEqual(DEFAULT_TOGGLES)
    const { toggles: none, ...data } = film
    expect(none).toBeNull()
    expect(rest).toEqual(data)
    for (const t of ALL_TOGGLES) {
      expect(withSwitches(withSwitches(film, t), t)).toEqual(withSwitches(film, t))
      expect(planFilm(withSwitches(film, t), { toggles: t })).toEqual(planFilm(film, { toggles: t }))
    }
  })

  test('each switch takes off exactly what it says, everywhere, and nothing else', () => {
    const film = make()
    const names = namesOf(film)
    for (const t of ALL_TOGGLES) {
      const plan = planFilm(film, { toggles: t })
      expect(plan.toggles).toEqual(cleanToggles(t))
      for (const key of ['audience', 'reducedMotion', 'signature']) expect(plan).not.toHaveProperty(key)
      for (const b of plan.beats) {
        expect(b).not.toHaveProperty('private')
        expect(b).not.toHaveProperty('appOnly')
      }
      const where = `${id} ${JSON.stringify(t)}`
      const bad = []
      // Course names off: no name in anything shown or said, private
      // rounds' included; birdie cells by their hole number only; the map
      // with no labels, dated captions or end line
      if (!t.courseNames) {
        const said = plan.beats.map(shown).join('\n')
        names.filter((n) => said.includes(n)).forEach((n) => bad.push(`name ${n}`))
        const cells = beatOf(plan, 'birdies')?.data.cells || []
        if (cells.some((c) => !c.more && (c.club || c.month))) bad.push('a birdie cell with its club or month')
        const map = beatOf(plan, 'map')
        if (map && (map.data.pins.some((p) => p.label !== null) || map.data.stops.some((x) => x.caption !== null))) bad.push('a map label or caption')
        if (map && (map.data.endLine !== null || map.data.endParts !== null)) bad.push('a map end line')
      }
      if (!t.map && ids(plan).includes('map')) bad.push('the map')
      if (!t.handicap && (ids(plan).includes('handicap') || beatOf(plan, 'end').data.cells.some((c) => c.label === CELL.HANDICAP))) bad.push('the handicap')
      if (!t.photos && ids(plan).includes('photos')) bad.push('the photos')
      expect([where, bad]).toEqual([where, []])
    }
  })

  test('one switch at a time: only its own part (and the end card\'s cell) changes; the other parts keep their data, only their starts move', () => {
    const film = make()
    const all = planFilm(film)
    for (const key of Object.keys(DEFAULT_TOGGLES)) {
      const plan = planFilm(film, { toggles: OFF(key) })
      const where = `${id} ${key} off`
      const bad = []
      const names = key === 'courseNames'
      // Course names: the same parts (but a one-club part left with neither
      // a name nor a US state), each changed only where it names a course;
      // any other switch: its own part goes, the rest keep their data
      const part = { map: 'map', handicap: 'handicap', photos: 'photos' }[key]
      const gone = ids(all).filter((b) => !ids(plan).includes(b))
      const mayGo = (b) => (names ? b === 'courses' && beatOf(all, b).variant === 'one' : b === part)
      gone.filter((b) => !mayGo(b)).forEach((b) => bad.push(`${b} gone`))
      for (const b of plan.beats) {
        const was = beatOf(all, b.id)
        if (!was) {
          bad.push(`${b.id} added`)
          continue
        }
        const labels = (p) => p.data.cells.map((c) => c.label)
        if (b.id === 'end' && !names) {
          // Your handicap off: no HANDICAP cell; the card may fill the
          // room with ROUNDS or the best round's DOGLEG SCORE
          const added = labels(b).filter((l) => !labels(was).includes(l))
          added.filter((l) => l !== CELL.ROUNDS && l !== CELL.DOGLEG_SCORE).forEach((l) => bad.push(`${l} cell added`))
          const kept = labels(was).filter((l) => !(key === 'handicap' && l === CELL.HANDICAP))
          if (JSON.stringify(labels(b).filter((l) => !added.includes(l))) !== JSON.stringify(kept)) bad.push('end cells')
          continue
        }
        const changed = [...changedKeys(strip(was), strip(b))].filter((k) => !(names && NAME_KEYS.has(k)))
        changed.forEach((k) => bad.push(`${b.id}.${k}`))
      }
      expect([where, bad]).toEqual([where, []])
    }
  })
})

// ---- Private rounds in full ------------------------------------------------------

describe('private rounds are in the film like any other round', () => {
  test('allPrivate: its best round with its course, day, card and marks', () => {
    const film = filmOf('allPrivate')
    expect(film.rounds.every((r) => r.private)).toBe(true)
    const best = beatOf(planFilm(film), 'best')
    expect(best.data).toEqual(expect.objectContaining({ course: 'Papago Golf Club', date: 'Oct 3', chip: 'Dogleg Score 6.7' }))
    expect(best.data.card.flatMap((bl) => bl.holes.map((h) => h.note)).filter(Boolean).length).toBeGreaterThan(0)
    expect(ids(planFilm(film))).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'map', 'handicap', 'end'])
  })

  test('richPrivate: the private round\'s birdie cells keep their club and the hole as played', () => {
    const film = filmOf('richPrivate')
    const priv = film.rounds.find((r) => r.private)
    const holes = film.holes.underPar.filter((h) => h.roundId === priv.id)
    expect(holes.length).toBeGreaterThan(0)
    const birdies = beatOf(planFilm(film), 'birdies')
    for (const h of holes) expect(birdies.facts).toContain(`hole:${h.roundId}:${h.slot}`)
    expect(birdies.data.cells.filter((c) => c.club === priv.clubShort).map((c) => c.hole)).toEqual(expect.arrayContaining(holes.map((h) => String(h.hole))))
  })

  test('mapMixed: a club played only in private rounds is a pin, a tile, and counted in COURSES', () => {
    const plan = planFilm(filmOf('mapMixed'))
    expect(beatOf(plan, 'map').data.pins.map((p) => p.clubKey)).toContain('club-coyote')
    expect(beatOf(plan, 'courses').data.tiles.map((t) => t.name)).toContain('Coyote Hills')
    expect(beatOf(plan, 'end').data.cells.find((c) => c.label === CELL.COURSES).value).toBe('4')
  })

  test('a private round\'s photo is in the photos part', () => {
    const film = filmFromRaw(rawWithPhotos('allPrivate'), 'allPrivate')
    const photos = beatOf(planFilm(film), 'photos')
    expect(photos.data.items.map((i) => i.id)).toEqual(expect.arrayContaining(film.rounds.map((r) => r.id)))
  })
})

// ---- What the share-safe rule used to keep out -------------------------------------

const yearOf = (specs, extra = {}) => {
  const p = buildPersona('60000001', specs, { tenure: { joined_on: '2024-06-01', rounds_before_year: 12 }, ...extra })
  return buildFilmData({ recap: normalizeRecap(p.raw, YEAR), wrap: normalizeWrap(p.raw.wrap), username: p.username, today: p.today })
}

describe('Dogleg Scores and badge milestones are in the film, with Your handicap on or off', () => {
  test('the Dogleg Score chip (rich, thinHbh), a private best round\'s too (allPrivate)', () => {
    for (const id of ['rich', 'thinHbh', 'allPrivate']) {
      for (const t of [DEFAULT_TOGGLES, OFF('handicap'), OFF('courseNames')]) {
        expect([id, beatOf(planFilm(filmOf(id), { toggles: t }), 'best').data.chip]).toEqual([id, expect.stringMatching(/^Dogleg Score \d\.\d/)])
      }
    }
  })

  test('badge tags: First time under 80, Personal best, Course best', () => {
    const tag = (film, t) => beatOf(planFilm(film, { toggles: t }), 'best').data.tag
    for (const t of [DEFAULT_TOGGLES, OFF('handicap')]) {
      expect(tag(filmOf('rich'), t)).toBe(tagFirstUnder(80))
      expect(tag(filmOf('richPrivate'), t)).toBe(tagFirstUnder(80))
      const pb = yearOf([
        { c: 'papago', on: `${YEAR}-03-01`, score: 99 },
        { c: 'encanto', on: `${YEAR}-05-01`, score: 92, badges: ['personal_best'], private: true },
      ])
      expect(tag(pb, t)).toBe(TAG_PERSONAL_BEST)
      const cb = yearOf([{ c: 'papago', on: `${YEAR}-03-01`, score: 99 }, { c: 'encanto', on: `${YEAR}-05-01`, score: 93, badges: ['course_pr'] }],
        { tenure: { joined_on: `${YEAR}-01-01`, rounds_before_year: 0 } })
      expect(tag(cb, t)).toBe(TAG_COURSE_BEST)
    }
  })

  test('the DOGLEG SCORE end cell: a one-round year with Dogleg Score 7.4 and no birdies', () => {
    const film = yearOf([{ c: 'papago', on: `${YEAR}-06-01`, score: 84, dog: 7.4, private: true }])
    for (const t of [DEFAULT_TOGGLES, OFF('handicap'), OFF('courseNames')]) {
      const cells = beatOf(planFilm(film, { toggles: t }), 'end').data.cells
      expect(cells.map((c) => [c.label, c.value])).toEqual([[CELL.MY_ROUND, '84'], [CELL.DOGLEG_SCORE, '7.4']])
    }
  })

  // Review of the one-film spec: the cell fills a nearly empty end card, so
  // in the same year with a handicap reading the HANDICAP cell takes its
  // place, and "Your handicap" off brings it (the one thing a switch adds)
  test('the DOGLEG SCORE end cell in a one-round year with a handicap: only with Your handicap off', () => {
    const film = yearOf([{ c: 'papago', on: `${YEAR}-06-01`, score: 84, dog: 7.4, private: true }], {
      handicap: { start: 14.2, end: 13.6 },
      series: [{ on: `${YEAR}-06-01`, index: 13.6 }],
    })
    expect(film.handicap.kind).not.toBeNull()
    const labels = (t) => beatOf(planFilm(film, { toggles: t }), 'end').data.cells.map((c) => c.label)
    expect(labels(DEFAULT_TOGGLES)).toEqual([CELL.MY_ROUND, CELL.HANDICAP])
    expect(labels(OFF('courseNames'))).toEqual([CELL.MY_ROUND, CELL.HANDICAP])
    expect(labels(OFF('handicap'))).toEqual([CELL.MY_ROUND, CELL.DOGLEG_SCORE])
    expect(beatOf(planFilm(film, { toggles: OFF('handicap') }), 'end').data.cells[1].value).toBe('7.4')
    // (the best part's chip is there either way)
    for (const t of [DEFAULT_TOGGLES, OFF('handicap')]) expect(beatOf(planFilm(film, { toggles: t }), 'best').data.chip).toMatch(/^Dogleg Score 7\.4/)
  })
})

test('the to-par past +9 and its par totals never appear (thinHbh, 88 on par 72), whatever the switches', () => {
  for (const t of ALL_TOGGLES) {
    const best = beatOf(planFilm(filmOf('thinHbh'), { toggles: t }), 'best')
    expect(best.data.toPar).toBeNull()
    expect(best.data.card.map((bl) => bl.parTotal)).toEqual([null, null])
    expect(best.caption).not.toMatch(/to par/)
  }
})

// ---- Which switches the end screen lists ---------------------------------------------

describe('listSwitches', () => {
  const listed = (film) => Object.entries(listSwitches(film)).filter(([, v]) => v).map(([k]) => k)
  test('per persona', () => {
    expect(listed(filmOf('allPrivate'))).toEqual(['courseNames', 'map', 'handicap'])
    expect(listed(filmOf('thinTotal'))).toEqual(['courseNames'])
    expect(listed(filmOf('onlyNines'))).toEqual(['courseNames', 'handicap'])
    expect(listed(filmOf('typical'))).toEqual(['courseNames', 'map', 'handicap'])
    expect(listed(filmFromRaw(rawWithPhotos('allPrivate'), 'allPrivate'))).toEqual(['courseNames', 'map', 'handicap', 'photos'])
    // the lite film (v1's best round has a course): it makes no video and
    // its poster has no names, so "Course names" would change nothing sent
    expect(filmOf('v1Only').best.hero.courseName).toBeTruthy()
    expect(listed(filmOf('v1Only'))).toEqual(['handicap'])
    expect(listed(filmOf('v1Bare'))).toEqual([])
    expect(listSwitches(null)).toEqual({ courseNames: false, map: false, handicap: false, photos: false })
  })
})

// ---- Other golfers -------------------------------------------------------------------

test('no other golfer: v1\'s biggest fan, top partner and most played course never reach a plan', () => {
  for (const [id, make] of SUBJECTS) {
    const film = make()
    for (const t of ALL_TOGGLES) {
      const json = JSON.stringify(planFilm(film, { toggles: t }))
      expect([id, /fan_should_not_show|partner_should_not_show|Should Not Show|most_played|biggest_fan|top_partner/i.test(json)]).toEqual([id, false])
    }
  }
})
