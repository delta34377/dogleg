// The privacy test: draw the SHARE plan (what the video, the poster and
// "Preview what friends see" show) every 0.25 s on a recording ctx and check
// every string that reaches the canvas.

import { DEFAULT_TOGGLES } from '../contracts'
import { dayLabel, shortName } from '../format'
import { stateName } from '../states'
import { forAudience } from '../audience'
import { planFilm } from '../plan'
import { createRecordingCtx, installCanvasMock } from '../__fixtures__/recordingCtx'
import { decodeBars, drawAll, filmOf, planOf, prepOf, privateVariant } from '../__fixtures__/films'
import { drawFilm } from './drawFilm'
import { stillTime } from './timeline'
import { BEATS } from './beats'

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())

const WEEKDAYS = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/i
const DAY_RE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/g
const TOPAR_RE = /^\+(\d+)$/

// Names that only private rounds or private-only clubs carry
function privateOnlyNames(film) {
  const pub = new Set()
  const priv = new Set()
  const add = (set, ...names) => names.forEach((n) => n && set.add(n))
  for (const r of film.rounds) {
    const names = [r.courseName, r.clubName, r.displayName, r.clubShort, shortName(r.courseName)]
    add(r.private ? priv : pub, ...names)
  }
  for (const c of film.clubs) add(c.privateOnly ? priv : pub, c.name, c.short)
  return [...priv].filter((n) => !pub.has(n))
}

const PERSONAS = ['allPrivate', 'richPrivate', 'typical', 'thinTotal', 'mapMixed', 'homeCourse']
const SWITCHES = [
  DEFAULT_TOGGLES,
  { courseNames: false, map: true, handicap: true },
  { courseNames: true, map: true, handicap: false },
  { courseNames: false, map: false, handicap: false },
]

describe.each(PERSONAS)('%s, share plan', (id) => {
  test.each(SWITCHES.map((s) => [JSON.stringify(s), s]))('switches %s', async (_, toggles) => {
    const app = filmOf(id)
    const plan = planOf(id, 'share', toggles)
    expect(plan.audience).toBe('share')
    const prep = await prepOf(plan)
    const { texts, errors, calls } = drawAll(prep)
    expect(errors).toEqual([])
    expect(calls.has('roundRect')).toBe(false)
    const strings = texts.map((x) => x.text)
    const all = strings.join('\n')

    // No private course or club name, short or long, in any case (cell
    // labels are upper case: 'HOLE 6 · PAPAGO')
    const lower = all.toLowerCase()
    for (const name of privateOnlyNames(app)) expect(lower).not.toContain(name.toLowerCase())

    // No other golfer; the golfer's own handle only
    expect(all).not.toMatch(/fan_should_not_show|partner_should_not_show|Should Not Show/i)
    const handles = strings.flatMap((s) => s.match(/@\w+/g) || [])
    expect(handles.filter((h) => h !== '@alex_fairway')).toEqual([])

    // No "home", "most played", "go-to", weekdays or times of day
    expect(all).not.toMatch(/\bhome\b|most played|go-to/i)
    for (const s of strings) {
      expect(s).not.toMatch(WEEKDAYS)
      expect(s).not.toMatch(/\b(AM|PM)\b/)
    }

    // Day-level dates: the public hero's, and with names on the map's public stops
    const hero = app.best && app.best.hero
    const allowed = new Set()
    if (hero && !hero.private && hero.on) allowed.add(dayLabel(hero.on))
    if (toggles.courseNames && toggles.map) {
      for (const r of app.rounds) if (!r.private && r.on) allowed.add(dayLabel(r.on))
    }
    const drawnDays = strings.flatMap((s) => s.match(DAY_RE) || [])
    expect(drawnDays.filter((d) => !allowed.has(d))).toEqual([])
    const privateDays = new Set(app.rounds.filter((r) => r.private && r.on).map((r) => dayLabel(r.on)))
    const publicDays = new Set(app.rounds.filter((r) => !r.private && r.on).map((r) => dayLabel(r.on)))
    expect(drawnDays.filter((d) => privateDays.has(d) && !publicDays.has(d))).toEqual([])
    // The end card: "So far in 2026", never a date
    const endStart = plan.beats.find((b) => b.id === 'end').start
    for (const x of texts.filter((y) => y.t >= endStart + 0.36)) expect(x.text).not.toMatch(DAY_RE)

    // No to par above +9
    const toPars = strings.map((s) => TOPAR_RE.exec(s)).filter(Boolean).map((m) => Number(m[1]))
    expect(toPars.filter((v) => v > 9)).toEqual([])

    // The switch "Your handicap" off: no handicap anywhere
    const handicapDrawn = plan.beats.some((b) => b.id === 'handicap') || /handicap/i.test(all)
    expect(handicapDrawn && !toggles.handicap).toBe(false)

    // Names off: no course or club name at all
    const names = app.rounds.flatMap((r) => [r.courseName, r.clubName, r.displayName, r.clubShort]).filter(Boolean)
    const namesDrawn = names.filter((n) => all.includes(n))
    expect(toggles.courseNames ? [] : namesDrawn).toEqual([])

    // The chip (and the DOGLEG SCORE cell) is the hero's own Dogleg Score
    const chips = strings.map((s) => /^Dogleg Score (\d+\.\d)/.exec(s)).filter(Boolean).map((m) => Number(m[1]))
    expect(chips.filter((v) => !hero || hero.private || v !== hero.dog)).toEqual([])
    const cellValues = texts.map((x, i) => (x.text === 'DOGLEG SCORE' && i > 0 ? Number(texts[i - 1].text) : null)).filter((v) => v !== null)
    expect(cellValues.filter((v) => v !== hero.dog)).toEqual([])
  })
})

test('a private hero shows only its score and tag', async () => {
  const plan = planOf('allPrivate', 'share')
  const best = plan.beats.find((b) => b.id === 'best')
  expect(best.data).toEqual(expect.objectContaining({ score: '87', tag: 'Broke 90', course: null, date: null, chip: null, card: null, toPar: null }))
})

test('mapMixed: the CA private-only club never reaches the shared map', async () => {
  const plan = planOf('mapMixed', 'share')
  const map = plan.beats.find((b) => b.id === 'map')
  expect(map.data.pins.map((p) => p.label).sort()).toEqual(['Papago', 'Starr Pass'])
  expect(map.data.endLine).toBe('Farthest apart: Papago and Starr Pass, 101 miles')
})

test('lateRise draws its chart in both audiences (a rising end is stated neutrally)', async () => {
  for (const audience of ['app', 'share']) {
    const plan = planOf('lateRise', audience)
    const b = plan.beats.find((x) => x.id === 'handicap')
    expect(b.data.chart).not.toBeNull()
    expect(b.data.line).toBe('Down 0.1 since January')
  }
})

test('exportFilm and renderPoster refuse an app plan', async () => {
  const { renderPoster } = require('./poster')
  const { exportFilm } = require('./exportFilm')
  const plan = planOf('allPrivate', 'app')
  const prep = await prepOf(plan)
  await expect(renderPoster(plan, prep)).rejects.toMatchObject({ name: 'NotSharePlan' })
  await expect(exportFilm({ plan, prep, year: 2026 })).rejects.toMatchObject({ name: 'NotSharePlan' })
})

// ---- Private rounds: only their numbers ------------------------------------

// Adversarial variants: the personas with some or all rounds made private
const VARIANTS = {
  thinTotalPrivate: () => privateVariant('thinTotal', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  thinHbhPrivate: () => privateVariant('thinHbh', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  backfillPrivate: () => privateVariant('backfill', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  typicalHbhPrivate: () => privateVariant('typical', (raw) => { raw.wrap.rounds.forEach((r) => { if (Array.isArray(r.scores)) r.private = true }) }),
  richHalfPrivate: () => privateVariant('rich', (raw) => { raw.wrap.rounds.forEach((r, i) => { if (i % 2) r.private = true }) }),
  twoClubsOnePrivate: () => privateVariant('twoClubs', (raw) => { raw.wrap.rounds.forEach((r) => { if (r.club_key === 'club-grayhawk') r.private = true }) }),
  nineTwicePrivate: () => privateVariant('nineTwice', (raw) => { raw.wrap.rounds.forEach((r) => { r.private = true }) }),
  parsOnlyPrivate: () => privateVariant('parsOnly', (raw) => { raw.wrap.rounds.forEach((r, i) => { if (i === 0) r.private = true }) }),
}

// A private round's card as a stroke run ('4,5,3,...'), as decodeBars reads one
const cardOf = (r) => r.scores.filter((x) => Number.isInteger(x)).join(',')

// The bars of the poster (the share plan's last frame at x3, what
// renderPoster draws) and of B2's still frame, decoded back into strokes
async function decodedFrames(plan) {
  const prep = await prepOf(plan)
  const rects = (t) => {
    const ctx = createRecordingCtx()
    drawFilm(ctx, t, prep, 3)
    return ctx.__log.filter((e) => e[0] === 'fillRect').map(([, x, y, w, h]) => ({ x, y, w, h }))
  }
  const out = []
  const end = plan.beats.find((b) => b.id === 'end')
  // (the end card has no season print any more: founder feedback round 1;
  // every narrow bar on the poster is still read back, in case one returns)
  expect(end.data.print).toBeUndefined()
  out.push(decodeBars(rects(plan.total - 0.001)
    .filter((r) => r.y > 150 && r.y < 540 && r.w > 0.3 && r.w < 20 && r.h > 0.5)
    .map((r) => r.w)))
  const shots = plan.beats.find((b) => b.id === 'shots')
  if (shots) {
    out.push(decodeBars(rects(stillTime(shots)).filter((r) => r.y > 150 && r.y < 520 && r.w > 0.3 && r.w < 40 && r.h > 0.5).map((r) => r.w)))
  }
  return out
}

describe('a private round\'s scorecard never reaches the video or the poster', () => {
  test.each(['allPrivate', 'richPrivate', 'typicalHbhPrivate', 'richHalfPrivate', 'thinHbhPrivate'])('%s', async (id) => {
    const app = VARIANTS[id] ? VARIANTS[id]() : filmOf(id)
    const hasCard = (r) => Array.isArray(r.scores) && r.scores.some(Number.isInteger)
    // a public round may have played the same card (the fixtures repeat
    // some): only cards no public round could have drawn count
    const publicRuns = app.rounds.filter((r) => !r.private && hasCard(r)).map((r) => `,${cardOf(r)},`)
    const cards = app.rounds.filter((r) => r.private && hasCard(r)).map(cardOf)
      .filter((card) => !publicRuns.some((run) => run.includes(`,${card},`)))
    expect(cards.length).toBeGreaterThan(0)
    for (const toggles of [DEFAULT_TOGGLES, { courseNames: false, map: false, handicap: false }]) {
      const share = forAudience(app, 'share', toggles)
      // no private round carries a card into the share film
      expect(share.rounds.filter((r) => r.private && (r.scores || r.pars || r.yards || r.f9 !== null || r.b9 !== null))).toEqual([])
      const plan = planFilm(share, { audience: 'share' })
      // the plan's own data: the end card carries no round at all
      const end = plan.beats.find((b) => b.id === 'end')
      expect(JSON.stringify(end.data)).not.toMatch(/"scores"|"rounds"/)
      // and what a viewer could measure off the frames
      for (const decoded of await decodedFrames(plan)) {
        for (const card of cards) expect({ card, found: `,${decoded},`.includes(`,${card},`) }).toEqual({ card, found: false })
      }
    }
  })
})

// Private-only clubs: not even their state; with names off nothing else
describe.each(Object.keys(VARIANTS))('%s, share plan', (id) => {
  test.each([DEFAULT_TOGGLES, { courseNames: false, map: true, handicap: true }, { courseNames: true, map: false, handicap: false }].map((t) => [JSON.stringify(t), t]))('switches %s', async (_, toggles) => {
    const app = VARIANTS[id]()
    const plan = planFilm(forAudience(app, 'share', toggles), { audience: 'share' })
    const prep = await prepOf(plan)
    const { texts, errors } = drawAll(prep)
    expect(errors).toEqual([])
    const strings = [...texts.map((x) => x.text), ...plan.captions]
    const all = strings.join('\n')
    const lower = all.toLowerCase()
    // names only private rounds or private-only clubs carry, in any case
    const pub = new Set()
    const priv = new Set()
    for (const r of app.rounds) [r.courseName, r.clubName, r.displayName, r.clubShort, shortName(r.courseName)].forEach((n) => n && (r.private ? priv : pub).add(n))
    for (const c of app.clubs) [c.name, c.short].forEach((n) => n && (c.privateOnly ? priv : pub).add(n))
    expect([...priv].filter((n) => !pub.has(n) && lower.includes(n.toLowerCase()))).toEqual([])
    // no private round's day
    const pubDays = new Set(app.rounds.filter((r) => !r.private).map((r) => dayLabel(r.on)))
    const privDays = app.rounds.filter((r) => r.private).map((r) => dayLabel(r.on)).filter((d) => !pubDays.has(d))
    const drawnDays = strings.flatMap((x) => x.match(DAY_RE) || [])
    expect(drawnDays.filter((d) => privDays.includes(d))).toEqual([])
    // no private-only club's state (Privacy 3.6: "only its numbers")
    const pubStates = new Set(app.clubs.filter((c) => !c.privateOnly && c.state).map((c) => stateName(c.state)))
    const privStates = app.clubs.filter((c) => c.privateOnly && c.state).map((c) => stateName(c.state)).filter((x) => x && !pubStates.has(x))
    // (in any case: a map close-up names its state in caps in a corner)
    expect(privStates.filter((x) => lower.includes(x.toLowerCase()))).toEqual([])
    // nor its code, where a busy close-up names its states by code ("OR · WA")
    const privCodes = new Set(app.clubs.filter((c) => c.privateOnly && c.state && !pubStates.has(stateName(c.state))).map((c) => c.state))
    const codes = strings.filter((x) => /^[A-Z]{2}( · [A-Z]{2})?$/.test(x)).flatMap((x) => x.split(' · '))
    expect(codes.filter((c) => privCodes.has(c))).toEqual([])
  })
})

// ---- The handicap chart never gives back a day (verify round 2) ------------
//
// The share film's B6 chart used to place each dot by date, one per rated
// day, private rounds included: a viewer who knew the post date could read
// every dot back into its day (and so the golfer's weekdays). The share
// chart now knows only months (audience.js, plan.js chartXs).

const dayNo = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5 }
const isoDay = (n) => new Date(n * 864e5).toISOString().slice(0, 10)

// allPrivate, optionally with every private day moved to another day of the
// same month (order kept) and optionally with v1's end off the last series
// point (so the {today, end} point is appended and the chart runs Jan 1 to
// the film's day)
function hcpVariant({ moved = false, todayPoint = false } = {}) {
  const MOVES = { '2026-04-04': '2026-04-21', '2026-05-16': '2026-05-03', '2026-06-27': '2026-06-09', '2026-08-08': '2026-08-25', '2026-10-03': '2026-10-20' }
  return privateVariant('allPrivate', (raw) => {
    if (todayPoint) raw.handicap = { ...raw.handicap, end: 18.0, change: -2.1 }
    if (!moved) return
    const json = Object.entries(MOVES).reduce((s, [a, b]) => s.split(a).join(b), JSON.stringify(raw))
    Object.assign(raw, JSON.parse(json))
  })
}

async function shareLog(app, times) {
  const plan = planFilm(forAudience(app, 'share', DEFAULT_TOGGLES), { audience: 'share' })
  const prep = await prepOf(plan)
  const ctx = createRecordingCtx()
  for (const t of times(plan)) drawFilm(ctx, t, prep, 3)
  return { plan, log: ctx.__log.map((e) => JSON.stringify(e)) }
}

describe('the share film\'s handicap chart never gives back a day', () => {
  test.each([[false], [true]])('allPrivate (today point %s): dots read back into days never land within 3 days of a private round', async (todayPoint) => {
    const app = hcpVariant({ todayPoint })
    const plan = planFilm(forAudience(app, 'share', DEFAULT_TOGGLES), { audience: 'share' })
    const b = plan.beats.find((x) => x.id === 'handicap')
    expect(b.data.chart).not.toBeNull()
    const prep = await prepOf(plan)
    const ctx = createRecordingCtx()
    drawFilm(ctx, stillTime(b), prep, 3)
    const xs = ctx.__log.filter((e) => e[0] === 'arc').map((e) => e[1])
    expect(xs.length).toBe(app.handicap.series.length)
    // The attacker's best guess: the box spans 1 January to the last point's
    // real day (the film's day, or the last rated day)
    const d0 = dayNo('2026-01-01')
    const d1 = dayNo(app.handicap.series[app.handicap.series.length - 1].on)
    const decoded = xs.map((x) => d0 + ((x - 24) / 312) * (d1 - d0))
    const privateDays = app.rounds.filter((r) => r.private).map((r) => dayNo(r.on))
    const lastSeriesDay = d1
    const near = decoded.flatMap((d) => privateDays.filter((p) => p !== lastSeriesDay && Math.abs(d - p) <= 3).map(isoDay))
    expect(near).toEqual([])
  })

  test.each([[false], [true]])('allPrivate (today point %s): moving every private round to another day of its month changes nothing drawn', async (todayPoint) => {
    const every = (plan) => Array.from({ length: Math.floor(plan.total / 0.25) + 1 }, (_, i) => Math.min(i * 0.25, plan.total - 0.001))
    const a = await shareLog(hcpVariant({ todayPoint }), every)
    const b = await shareLog(hcpVariant({ todayPoint, moved: true }), every)
    expect(b.plan.beats.map((x) => x.id)).toEqual(a.plan.beats.map((x) => x.id))
    expect(b.plan.captions).toEqual(a.plan.captions)
    expect(b.log.length).toBe(a.log.length)
    const diff = a.log.findIndex((e, i) => e !== b.log[i])
    expect(diff === -1 ? null : { at: diff, was: a.log[diff], now: b.log[diff] }).toBeNull()
  })

  test('the same move does show in the golfer\'s own (app) chart, so the test can see one', async () => {
    const draw = async (app) => {
      const plan = planFilm(app, { audience: 'app' })
      const b = plan.beats.find((x) => x.id === 'handicap')
      const prep = await prepOf(plan)
      const ctx = createRecordingCtx()
      drawFilm(ctx, stillTime(b), prep, 3)
      return ctx.__log.filter((e) => e[0] === 'arc').map((e) => e[1])
    }
    expect(await draw(hcpVariant({ moved: true }))).not.toEqual(await draw(hcpVariant()))
  })

  test('the share film keeps each chart point\'s month and index, never its day; the low has no date', () => {
    const app = hcpVariant({ todayPoint: true })
    const share = forAudience(app, 'share', DEFAULT_TOGGLES)
    expect(share.handicap.series).toEqual(app.handicap.series.map((p, i) => ({ on: null, month: p.on.slice(0, 7), index: p.index, start: i === 0 })))
    expect(share.handicap.lowOn).toBeNull()
    expect(JSON.stringify(share.handicap)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    const off = forAudience(app, 'share', { ...DEFAULT_TOGGLES, handicap: false })
    expect(JSON.stringify(off.handicap)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(off.handicap.kind).toBeNull()
  })
})

// ---- The birdie count's unit never points at a private eagle ---------------
//
// B4 counts up one cell at a time and names what has landed so far ("1
// birdie", "2 birdies", then "3 birdies & eagles"): in the share film the
// moment the unit changed told a viewer which private hole was the eagle.
// Shared, a private cell counts as a birdie on the way up and the true unit
// comes with the last cell. Moving an eagle from a private round to the
// last (public) cell must change nothing drawn before that cell lands.

// The persona with `privateIf` rounds made private and each move applied:
// { roundId, slot, delta } changes that hole by delta strokes (-1: a birdie
// made an eagle, +1: an eagle made a birdie) and another hole of the same
// nine, at par or worse either way, by -delta, so the round's total and
// nines don't move
function eagleVariant(id, privateIf, moves = []) {
  return privateVariant(id, (raw) => {
    raw.wrap.rounds.forEach((r, i) => { if (privateIf(r, i)) r.private = true })
    for (const { roundId, slot, delta } of moves) {
      const r = raw.wrap.rounds.find((x) => x.id === roundId)
      const i = slot - 1
      const nine = i < 9 ? [0, 9] : [9, 18]
      let j = -1
      for (let k = nine[0]; k < nine[1] && j < 0; k++) {
        if (k !== i && Number.isInteger(r.scores[k]) && r.scores[k] >= r.pars[k] && r.scores[k] - delta >= r.pars[k]) j = k
      }
      if (j < 0) throw new Error('no hole to move the stroke to')
      r.scores[i] += delta
      r.scores[j] -= delta
    }
  })
}

// Every frame of B4 before its last cell lands, at 30 fps, on a recording ctx
async function framesBeforeLastCell(app, audience) {
  const film = audience === 'share' ? forAudience(app, 'share', DEFAULT_TOGGLES) : app
  const plan = planFilm(film, { audience })
  const beat = plan.beats.find((b) => b.id === 'birdies')
  const prep = await prepOf(plan)
  const lastLands = prep.byBeat.birdies.timing.starts[beat.data.cells.length - 1] + 0.3
  const log = []
  const ctx = createRecordingCtx()
  for (let t = 0; t < lastLands - 1e-6; t += 1 / 30) {
    ctx.__log.length = 0
    BEATS.birdies.draw(ctx, t, beat, prep)
    log.push(...ctx.__log.map((e) => JSON.stringify(e)))
  }
  const settled = createRecordingCtx()
  BEATS.birdies.draw(settled, beat.dur - 0.5, beat, prep)
  return { beat, log, settledTexts: settled.__log.filter((e) => e[0] === 'fillText').map((e) => e[1]) }
}

describe('the share film\'s birdie count never tells which private hole was an eagle', () => {
  // typical: two birdies, May (made private) and July (public, the last
  // cell). rich: every other round private but the last cell's (an eagle in
  // August), 14 holes under par with a public ace among them
  const CASES = {
    typical: (r) => r.on === '2026-05-03',
    rich: (r, i) => i % 2 === 1 && r.on !== '2026-08-29',
  }
  test.each(Object.keys(CASES))('%s', async (id) => {
    const privateIf = CASES[id]
    const cells = eagleVariant(id, privateIf).holes.underPar
    const last = cells[cells.length - 1]
    // the last cell is public; an earlier private birdie to move the eagle to or from
    expect(last.private).toBe(false)
    expect(last.par).toBeGreaterThanOrEqual(4)
    const from = cells.find((h) => h.private && h.kind === 'birdie' && h.par >= 4)
    expect(from).toBeTruthy()
    const at = (h, delta) => ({ roundId: h.roundId, slot: h.slot, delta })
    // the eagle on the private hole, the last cell a birdie; or the other way round
    const onPrivate = eagleVariant(id, privateIf, last.kind === 'eagle' ? [at(from, -1), at(last, +1)] : [at(from, -1)])
    const onPublic = eagleVariant(id, privateIf, last.kind === 'eagle' ? [] : [at(last, -1)])
    const kindOf = (film, h) => film.holes.underPar.find((x) => x.roundId === h.roundId && x.slot === h.slot).kind
    expect([kindOf(onPrivate, from), kindOf(onPrivate, last)]).toEqual(['eagle', 'birdie'])
    expect([kindOf(onPublic, from), kindOf(onPublic, last)]).toEqual(['birdie', 'eagle'])

    const a = await framesBeforeLastCell(onPrivate, 'share')
    const b = await framesBeforeLastCell(onPublic, 'share')
    expect(b.beat.data.cells.map((c) => c.hole)).toEqual(a.beat.data.cells.map((c) => c.hole))
    expect(a.log.length).toBeGreaterThan(0)
    expect(b.log.length).toBe(a.log.length)
    const diff = a.log.findIndex((e, i) => e !== b.log[i])
    expect(diff === -1 ? null : { at: diff, was: a.log[diff], now: b.log[diff] }).toBeNull()
    // the true unit is there once the last cell has landed
    expect(a.settledTexts).toContain('birdies & eagles')
    expect(b.settledTexts).toContain('birdies & eagles')

    // (the golfer's own film names each cell as it lands, so the same move
    // shows there: the test can see one)
    const appA = await framesBeforeLastCell(onPrivate, 'app')
    const appB = await framesBeforeLastCell(onPublic, 'app')
    expect(appA.log).not.toEqual(appB.log)
  })
})
