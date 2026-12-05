// The one film, as drawn (founder, 2026-12-05: "No one's video should be
// different from what they see"): what the golfer watches is what the video
// and the poster show, private rounds included like any other round. Every
// film below is drawn every 0.25 s on a recording ctx, under all 16 switch
// sets, and every string that reaches the canvas is checked against the
// rules that remain: the golfer's own golf only, no weekday or time, no
// to-par past +9 (+5 on a nine), and each switch takes off exactly what it
// says.

import { DEFAULT_TOGGLES } from '../contracts'
import { dayLabel, shortName } from '../format'
import { planFilm } from '../plan'
import { withSwitches } from '../switches'
import { createRecordingCtx, installCanvasMock } from '../__fixtures__/recordingCtx'
import { ALL_TOGGLES, drawAll, filmOf, prepOf, privateVariant } from '../__fixtures__/films'
import { fakePhoto, filmFromRaw, rawWithPhotos } from '../__fixtures__/photos'
import { loadPhotos } from './photoLoader'
import { drawFilm } from './drawFilm'

jest.mock('./photoLoader', () => ({
  ...jest.requireActual('./photoLoader'),
  loadPhotos: jest.fn(),
}))

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())
beforeEach(() => {
  loadPhotos.mockImplementation(async (items) => items.map(() => fakePhoto(480, 360)))
})

const WEEKDAYS = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/i
const DAY_RE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/g
const HAS_DAY = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/
const TOPAR_RE = /^\+(\d+)$/
const OTHERS = /fan_should_not_show|partner_should_not_show|Should Not Show/i

// Every course and club name the film's data has (private rounds' too)
function namesOf(film) {
  const out = new Set()
  for (const r of film.rounds) [r.courseName, r.clubName, r.displayName, r.clubShort, shortName(r.courseName)].forEach((n) => n && out.add(n))
  for (const c of film.clubs) [c.name, c.short].forEach((n) => n && out.add(n))
  const h = film.best?.hero
  if (h) [h.courseName, h.clubName, h.displayName, h.clubShort].forEach((n) => n && out.add(n))
  return [...out]
}

// The years drawn: personas with private rounds and without, and the
// personas with some or all rounds made private
const SUBJECTS = {
  allPrivate: () => filmOf('allPrivate'),
  richPrivate: () => filmOf('richPrivate'),
  typical: () => filmOf('typical'),
  thinTotal: () => filmOf('thinTotal'),
  mapMixed: () => filmOf('mapMixed'),
  homeCourse: () => filmOf('homeCourse'),
  thinTotalPrivate: () => privateVariant('thinTotal', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  thinHbhPrivate: () => privateVariant('thinHbh', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  backfillPrivate: () => privateVariant('backfill', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  typicalHbhPrivate: () => privateVariant('typical', (raw) => { raw.wrap.rounds.forEach((r) => { if (Array.isArray(r.scores)) r.private = true }) }),
  richHalfPrivate: () => privateVariant('rich', (raw) => { raw.wrap.rounds.forEach((r, i) => { if (i % 2) r.private = true }) }),
  twoClubsOnePrivate: () => privateVariant('twoClubs', (raw) => { raw.wrap.rounds.forEach((r) => { if (r.club_key === 'club-grayhawk') r.private = true }) }),
  nineTwicePrivate: () => privateVariant('nineTwice', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  parsOnlyPrivate: () => privateVariant('parsOnly', (raw) => { raw.wrap.rounds.forEach((r, i) => { if (i === 0) r.private = true }) }),
  // (with a photo on every round, private ones too)
  richPrivatePhotos: () => filmFromRaw(rawWithPhotos('richPrivate'), 'richPrivate'),
  allPrivatePhotos: () => filmFromRaw(rawWithPhotos('allPrivate'), 'allPrivate'),
}

// A club played only in private rounds, and its name: drawn whenever course
// names are on (one film: private rounds like any other)
const PRIVATE_ONLY_CLUB = { mapMixed: 'Coyote Hills', twoClubsOnePrivate: 'Grayhawk' }

const isPhoto = (img) => !!img && img.fake === true

describe.each(Object.keys(SUBJECTS))('%s', (id) => {
  test('every switch set: drawn as the rules say', async () => {
    const film = SUBJECTS[id]()
    expect(film.rounds.length).toBeGreaterThan(0)
    const names = namesOf(film)
    const drawnPlans = new Set()
    for (const toggles of ALL_TOGGLES) {
      const plan = planFilm(film, { toggles })
      const key = JSON.stringify(plan.beats)
      if (drawnPlans.has(key)) continue
      drawnPlans.add(key)
      const where = `${id} ${JSON.stringify(toggles)}`
      const prep = await prepOf(plan)
      const { texts, errors, calls } = drawAll(prep)
      expect([where, errors]).toEqual([where, []])
      expect(calls.has('roundRect')).toBe(false)
      const strings = texts.map((x) => x.text)
      const all = strings.join('\n')
      const said = [all, ...plan.captions].join('\n')

      // No other golfer; the golfer's own handle only
      expect(said).not.toMatch(OTHERS)
      const handles = strings.flatMap((s) => s.match(/@\w+/g) || [])
      expect(handles.filter((h) => h !== '@alex_fairway')).toEqual([])

      // No weekday, no time of day
      for (const s of [...strings, ...plan.captions]) {
        expect([where, s, WEEKDAYS.test(s)]).toEqual([where, s, false])
        expect(s).not.toMatch(/\b(AM|PM)\b/)
      }

      // No to-par past +9 on an 18 (+5 on a nine), and no par total that
      // would give a hidden one away
      const toPars = strings.map((s) => TOPAR_RE.exec(s)).filter(Boolean).map((m) => Number(m[1]))
      expect(toPars.filter((v) => v > 9)).toEqual([])
      const bad = []
      const best = plan.beats.find((b) => b.id === 'best')
      if (best && best.data.eyebrow === 'Best nine' && toPars.some((v) => v > 5)) bad.push('a nine past +5')
      if (best && best.data.toPar === null && best.data.card && best.data.card.some((bl) => bl.parTotal !== null)) bad.push('par totals with no to-par')

      // Course names off: no course or club name anywhere (private rounds'
      // included), no dated map caption; the days drawn are only the best
      // round's (its part, its photo). On: a club played only in private
      // rounds is named like any other
      const lowerSaid = said.toLowerCase()
      const bestDay = film.best?.hero?.on ? dayLabel(film.best.hero.on) : null
      const drawnDays = strings.flatMap((s) => s.match(DAY_RE) || [])
      if (!toggles.courseNames) {
        names.filter((n) => lowerSaid.includes(n.toLowerCase())).forEach((n) => bad.push(`name ${n}`))
        drawnDays.filter((d) => d !== bestDay).forEach((d) => bad.push(`day ${d}`))
        strings.filter((s) => / · /.test(s) && HAS_DAY.test(s)).forEach((s) => bad.push(`caption ${s}`))
      } else if (PRIVATE_ONLY_CLUB[id] && !all.includes(PRIVATE_ONLY_CLUB[id])) {
        bad.push(`${PRIVATE_ONLY_CLUB[id]} not named`)
      }
      // every day drawn is one of the golfer's own rounds' days
      const roundDays = new Set(film.rounds.map((r) => dayLabel(r.on)))
      drawnDays.filter((d) => !roundDays.has(d)).forEach((d) => bad.push(`not a round's day: ${d}`))

      // Your handicap off: no handicap part, cell or word; Map off: no map
      // part; Photos off: no photos part
      const has = (part) => plan.beats.some((b) => b.id === part)
      if (!toggles.handicap && (has('handicap') || /handicap/i.test(said))) bad.push('the handicap')
      if (!toggles.map && has('map')) bad.push('the map')
      if (!toggles.photos && has('photos')) bad.push('the photos')
      expect([where, bad]).toEqual([where, []])

      // The last frame is the end card: "So far in 2026" (the year isn't
      // over), never a date
      const ctx = createRecordingCtx()
      drawFilm(ctx, plan.total - 0.001, prep, 1, (beatId, e) => { throw e })
      const last = ctx.__log.filter((e) => e[0] === 'fillText').map((e) => String(e[1]))
      expect(last).toEqual(expect.arrayContaining(['So far in 2026', ...plan.beats.find((b) => b.id === 'end').data.cells.map((c) => c.label)]))
      expect(last.filter((s) => HAS_DAY.test(s))).toEqual([])
    }
  })
})

// Photos: a private round's photo is drawn like any other's; none with
// Photos off
test('a photo is drawn only with Photos on, private rounds\' photos too', async () => {
  const film = SUBJECTS.allPrivatePhotos()
  for (const photosOn of [true, false]) {
    const plan = planFilm(film, { toggles: { ...DEFAULT_TOGGLES, photos: photosOn } })
    const prep = await prepOf(plan)
    let drawn = 0
    for (let t = 0; t <= plan.total; t += 0.25) {
      const ctx = createRecordingCtx()
      drawFilm(ctx, Math.min(t, plan.total - 0.001), prep, 1, (beatId, e) => { throw e })
      drawn += ctx.__log.filter((e) => e[0] === 'drawImage' && isPhoto(e[1])).length
    }
    expect([photosOn, drawn > 0]).toEqual([photosOn, photosOn])
  }
})

// One film: a private best round in full (allPrivate's every round is private)
test('a private best round: its course, day, card and marks, its Dogleg Score', () => {
  const plan = planFilm(filmOf('allPrivate'))
  const best = plan.beats.find((b) => b.id === 'best')
  expect(best.data).toEqual(expect.objectContaining({ score: '87', tag: 'Broke 90', course: 'Papago Golf Club', date: 'Oct 3', chip: 'Dogleg Score 6.7', toPar: null }))
  expect(best.data.card.flatMap((bl) => bl.holes.map((h) => h.note))).toContain('square')
  // with course names off: the course goes, the day, card and chip stay
  const off = planFilm(filmOf('allPrivate'), { toggles: { courseNames: false } }).beats.find((b) => b.id === 'best')
  expect(off.data).toEqual(expect.objectContaining({ course: null, date: 'Oct 3', chip: 'Dogleg Score 6.7', card: best.data.card }))
})

test('lateRise draws its chart (a rising end is stated neutrally)', () => {
  const b = planFilm(filmOf('lateRise')).beats.find((x) => x.id === 'handicap')
  expect(b.data.chart).not.toBeNull()
  expect(b.data.line).toBe('Down 0.1 since January')
})

// The film as the switches leave it never reaches a beat with a name in it
test('withSwitches: names off leaves no name in the film data a beat reads', () => {
  for (const id of ['mapMixed', 'allPrivate', 'richPrivate']) {
    const film = filmOf(id)
    const off = withSwitches(film, { courseNames: false })
    const json = JSON.stringify({ rounds: off.rounds, best: off.best, holes: off.holes, clubs: off.clubs, map: off.map })
    for (const n of namesOf(film)) expect([id, n, json.includes(`"${n}"`)]).toEqual([id, n, false])
  }
})
