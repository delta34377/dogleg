import { forAudience, listShareToggles, shareHandicap } from './audience'
import { DEFAULT_TOGGLES } from './contracts'
import { ALL_TOGGLES, filmOf, privateVariant } from './__fixtures__/films'
import { planFilm } from './plan'
import { CLUBS, COURSES } from './__fixtures__/personas'

const share = (id, toggles = DEFAULT_TOGGLES) => forAudience(filmOf(id), 'share', toggles)
const OFF = (k) => ({ ...DEFAULT_TOGGLES, [k]: false })

const privateNames = (film) => {
  const names = new Set()
  for (const r of film.rounds) {
    if (r.private) [r.courseName, r.clubName, r.displayName, r.clubShort].forEach((n) => n && names.add(n))
  }
  for (const c of film.clubs) {
    if (c.privateOnly) [c.name, c.short].forEach((n) => n && names.add(n))
  }
  return [...names]
}

describe('forAudience', () => {
  test('app returns the film unchanged', () => {
    const film = filmOf('allPrivate')
    expect(forAudience(film, 'app', { courseNames: false, map: false, handicap: false })).toBe(film)
  })

  test('toggles are all on by default', () => {
    expect(DEFAULT_TOGGLES).toEqual({ courseNames: true, map: true, handicap: true })
    expect(share('typical').toggles).toEqual(DEFAULT_TOGGLES)
  })

  test('private rounds lose names, dates and keys but stay in the totals', () => {
    const app = filmOf('allPrivate')
    const s = share('allPrivate')
    expect(s.totals).toEqual(app.totals)
    for (const r of s.rounds) {
      expect(r).toEqual(expect.objectContaining({ on: null, courseName: null, clubName: null, displayName: null, clubShort: null, courseKey: null }))
      expect(r.month).toBeGreaterThanOrEqual(1)
    }
    expect(s.rounds.map((r) => r.score)).toEqual(app.rounds.map((r) => r.score))
  })

  test('a private hero keeps only its score and tag', () => {
    const s = share('allPrivate')
    expect(s.best.hero.score).toBe(87)
    expect(s.best.tag).toBe('Broke 90')
    expect(s.best).toEqual(expect.objectContaining({ toPar: null, notation: 'none', dogChip: null, hasCard: false, outIn: false }))
    expect(s.best.hero.displayName).toBeNull()
    expect(s.best.hero.on).toBeNull()
  })

  test('B4 cells from a private round keep only the hole number', () => {
    const s = share('allPrivate')
    expect(s.holes.underPar).toHaveLength(1)
    expect(s.holes.underPar[0]).toEqual(expect.objectContaining({ hole: 1, month: null, clubShort: null, si: null, yards: null }))
  })

  test('private-only clubs lose their tile details but still count; states from public clubs', () => {
    const s = share('allPrivate')
    expect(s.clubsTotal).toBe(2)
    expect(s.clubs.every((c) => c.privateOnly && c.name === null && c.skyline === null && c.lat === null)).toBe(true)
    expect(s.states.count).toBe(0)
    const mixed = share('mapMixed')
    expect(mixed.clubs.filter((c) => !c.privateOnly).map((c) => c.short)).toEqual(['Papago', 'Starr Pass', 'Dobson Ranch'])
    // (verify round 3) the hidden private-only club is in California: "4
    // courses in Arizona" would be false, so the shared film's states line
    // names no state
    expect(mixed.clubsTotal).toBe(4)
    expect(mixed.states).toEqual({ count: 0, onlyCode: null, onlyName: null, abroad: 0 })
    expect(filmOf('mapMixed').states.count).toBe(2)
    // (final pass round 1) a private-only club in a state the public clubs
    // already name: still no state, since keeping "In Arizona" here and
    // dropping it when the club is elsewhere told viewers where the private
    // rounds were played
    const azFilm = privateVariant('typical', (raw) => {
      raw.wrap.rounds.forEach((r) => { if (r.club_key === 'club-encanto') r.private = true })
    })
    expect(azFilm.clubs.find((c) => c.clubKey === 'club-encanto').privateOnly).toBe(true)
    expect(forAudience(azFilm, 'share').states).toEqual({ count: 0, onlyCode: null, onlyName: null, abroad: 0 })
    // with every club public, the public clubs' states are named
    expect(share('typical').states).toEqual(expect.objectContaining({ count: 1, onlyCode: 'AZ' }))
  })

  test('the share film never reads where a private-only club is (state or country)', () => {
    // Move only a private-only club (its state, its country): the share
    // plan must not change in any switch combination
    const cases = [
      ['typical', 'club-encanto', [{ state: 'NV', country: 'USA' }, { state: null, country: 'Mexico' }, { state: 'Utah', country: 'US' }]],
      ['twoClubs', 'club-grayhawk', [{ state: 'NV', country: 'USA' }, { state: null, country: 'Canada' }]],
      ['rich', 'club-cabo', [{ state: 'AZ', country: 'USA' }, { state: 'CA', country: 'USA' }, { state: 'FL', country: 'USA' }]],
      ['mapMixed', 'club-coyote', [{ state: 'AZ', country: 'USA' }, { state: null, country: 'Mexico' }]],
    ]
    for (const [id, clubKey, moves] of cases) {
      const variant = (move) => privateVariant(id, (raw) => {
        raw.wrap.rounds.forEach((r) => { if (r.club_key === clubKey) r.private = true })
        if (move) Object.assign(raw.wrap.clubs.find((c) => c.club_key === clubKey), move)
      })
      const base = variant(null)
      expect(base.clubs.find((c) => c.clubKey === clubKey).privateOnly).toBe(true)
      for (const t of ALL_TOGGLES) {
        const want = JSON.stringify(planFilm(forAudience(base, 'share', t), { audience: 'share' }))
        for (const move of moves) {
          const moved = variant(move)
          // the move is real: the app film sees it
          expect(JSON.stringify(moved.clubs)).not.toBe(JSON.stringify(base.clubs))
          expect(JSON.stringify(planFilm(forAudience(moved, 'share', t), { audience: 'share' }))).toBe(want)
        }
      }
    }
  })

  test('tile counts are public rounds', () => {
    const s = share('bestBall')
    const encanto = s.clubs.find((c) => c.clubKey === 'club-encanto')
    expect(encanto.rounds).toBe(3)
    expect(filmOf('bestBall').clubs.find((c) => c.clubKey === 'club-encanto').rounds).toBe(4)
  })

  test('a one-club film whose club is private-only keeps nothing of it, not even its state', () => {
    const film = filmOf('thinTotal')
    const priv = {
      ...film,
      rounds: film.rounds.map((r) => ({ ...r, private: true })),
      clubs: film.clubs.map((c) => ({ ...c, privateOnly: true, publicRounds: 0 })),
    }
    const s = forAudience(priv, 'share', DEFAULT_TOGGLES)
    expect(s.clubs).toHaveLength(1)
    expect(s.clubs[0]).toEqual(expect.objectContaining({ name: null, short: null, skyline: null, state: null, abroad: false, lat: null, lng: null }))
    // so the shared film has no courses part (its title would be the state)
    const plan = planFilm(s, { audience: 'share' })
    expect(plan.beats.map((b) => b.id)).not.toContain('courses')
    expect(JSON.stringify(plan)).not.toMatch(/Arizona|\bAZ\b/)
  })

  test('a private round keeps only its numbers: no card, so it is drawn as tally gates', () => {
    const app = filmOf('allPrivate')
    const s = forAudience(app, 'share', DEFAULT_TOGGLES)
    for (const r of s.rounds.filter((x) => x.private)) {
      expect(r).toEqual(expect.objectContaining({ on: null, scores: null, pars: null, yards: null, f9: null, b9: null }))
      expect(Number.isInteger(r.score)).toBe(true)
      expect(r.month).toBeGreaterThanOrEqual(1)
    }
    // the app film keeps the cards; the share film's totals are the app's
    expect(app.rounds.some((r) => r.private && Array.isArray(r.scores))).toBe(true)
    expect(s.totals).toEqual(app.totals)
    // the birdies were found from the app film: still there, by hole number
    expect(s.holes.underPar.length).toBe(app.holes.underPar.length)
  })

  test('handicap: every kind is shared by default; the switch removes it', () => {
    // with a 1 January index, the app film's kind and change
    for (const id of ['upIndex', 'lateRise', 'steadyIndex', 'rich']) {
      const app = filmOf(id).handicap
      expect(app.series[0].start).toBe(true)
      expect(share(id).handicap).toEqual(expect.objectContaining({ kind: app.kind, start: app.start, delta: app.delta, end: app.end }))
    }
    // without one, a first handicap: the index came this year
    for (const id of ['typical', 'twoClubs', 'onlyNines', 'firstBuilt']) {
      expect(filmOf(id).handicap.series.some((p) => p.start)).toBe(false)
      expect(share(id).handicap).toEqual(expect.objectContaining({ kind: 'first', chart: false, start: null, delta: null, series: [] }))
    }
    expect(filmOf('typical').handicap.kind).toBe('down')
    expect(share('firstBuilt').handicap.firstRounds).toBe(5)
    const off = share('upIndex', OFF('handicap'))
    expect(off.handicap.kind).toBeNull()
    expect(off.handicap.chart).toBe(false)
  })

  // Final pass round 3: a point per rated day (private rounds included)
  // told where a private round's day fell among the public rounds' days
  describe('shareHandicap: one point per month, its last', () => {
    const app = (series, extra = {}) => ({
      kind: 'down', chart: true, series, start: series[0].index, end: series[series.length - 1].index,
      delta: null, sinceMonth: 1, low: null, lowOn: 'x', showLow: false, firstRounds: null, builtFrom: null, ...extra,
    })
    // v1's 1 January index, as derive.js marks it
    const JAN1 = { on: '2026-01-01', index: 16.4, start: true }

    test('the 1 January start, then each month\'s last point; no low', () => {
      const h = shareHandicap(app([
        { on: '2026-01-01', index: 16.4, start: true }, { on: '2026-04-05', index: 15.0 }, { on: '2026-04-12', index: 16.0 },
        { on: '2026-07-05', index: 12.0 }, { on: '2026-07-12', index: 12.8 },
      ], { delta: 3.6, low: 12.0, showLow: true }), 2026, true)
      expect(h.series).toEqual([
        { on: null, month: '2026-01', index: 16.4, start: true },
        { on: null, month: '2026-04', index: 16.0, start: false },
        { on: null, month: '2026-07', index: 12.8, start: false },
      ])
      expect(h).toEqual(expect.objectContaining({ kind: 'down', start: 16.4, delta: 3.6, low: null, lowOn: null, chart: true, showLow: false }))
    })

    test('the same chart whatever the order of a month\'s rated days', () => {
      const a = shareHandicap(app([JAN1, { on: '2026-07-12', index: 12.8 }], { delta: 3.6 }), 2026, true)
      const b = shareHandicap(app([JAN1, { on: '2026-07-05', index: 12.0 }, { on: '2026-07-12', index: 12.8 }], { delta: 3.6 }), 2026, true)
      const c = shareHandicap(app([JAN1, { on: '2026-07-12', index: 15.5 }, { on: '2026-07-19', index: 12.8 }], { delta: 3.6 }), 2026, true)
      expect(b).toEqual(a)
      expect(c).toEqual(a)
    })

    // Final pass round 5: the lowest month end is not the season low (the
    // index can dip and come back within a month), so the shared film has
    // no "Low" at all, even when a month ends on the low
    test('no "Low" in the shared film, even when a month ends on the low', () => {
      const h = shareHandicap(app([
        JAN1, { on: '2026-05-03', index: 11.0 }, { on: '2026-09-13', index: 13.5 }, { on: '2026-12-14', index: 14.0 },
      ], { delta: 2.4, low: 11.0, lowOn: '2026-05-03', showLow: true }), 2026, true)
      expect(h).toEqual(expect.objectContaining({ low: null, lowOn: null, chart: true, showLow: false }))
      const dip = shareHandicap(app([
        JAN1, { on: '2026-05-03', index: 11.0 }, { on: '2026-05-24', index: 13.1 }, { on: '2026-12-14', index: 14.0 },
      ], { delta: 2.4, low: 11.0, lowOn: '2026-05-03', showLow: true }), 2026, true)
      expect(dip).toEqual(expect.objectContaining({ low: null, showLow: false }))
    })

    test('no 1 January index: a first handicap, with no chart, start or change (final pass round 4)', () => {
      // the first index (after the third rated round) came on Apr 8 or on
      // Apr 12; the app film says "Up 0.9 since April" from it
      const h = shareHandicap(app([
        { on: '2026-04-08', index: 15.4 }, { on: '2026-04-19', index: 21.1 }, { on: '2026-05-03', index: 16.3 },
      ], { kind: 'up', delta: 0.9, sinceMonth: 4, builtFrom: 4 }), 2026, true)
      expect(h).toEqual(expect.objectContaining({
        kind: 'first', series: [], start: null, delta: null, sinceMonth: null, low: null, lowOn: null, chart: false, showLow: false, firstRounds: 4, end: 16.3,
      }))
      // "Built from k rounds" only when every round behind it is this year's
      expect(shareHandicap(app([{ on: '2026-04-08', index: 15.4 }, { on: '2026-05-03', index: 16.3 }], { builtFrom: null }), 2026, true).firstRounds).toBeNull()
    })

    test('a point get_year_wrap dates 1 January is a day someone played, never the start (final pass round 4)', () => {
      // no 1 January index; the first index came after a private round on 1
      // January or on 3 January: the same shared handicap
      const later = [{ on: '2026-01-10', index: 11.0 }, { on: '2026-03-01', index: 11.5 }]
      const j1 = shareHandicap(app([{ on: '2026-01-01', index: 9.0 }, ...later], { kind: 'up', delta: 2.5 }), 2026, true)
      const j3 = shareHandicap(app([{ on: '2026-01-03', index: 9.0 }, ...later], { kind: 'up', delta: 2.5 }), 2026, true)
      expect(j1).toEqual(j3)
      expect(j1.kind).toBe('first')
      // with a 1 January index, that day's point goes into January
      const v = shareHandicap(app([JAN1, { on: '2026-01-01', index: 9.0 }, ...later], { kind: 'down', delta: 4.9 }), 2026, true)
      expect(v.series.map((p) => [p.month, p.index, p.start])).toEqual([['2026-01', 16.4, true], ['2026-01', 11.0, false], ['2026-03', 11.5, false]])
    })

    test('never another kind or change than the golfer\'s own film: the same, or a first handicap (final pass round 4)', () => {
      // random seasons, with and without a 1 January index, with movement
      // inside the first month, through derive's own kind and change
      let seed = 7
      const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
      const kindOf = (start, end, n) => {
        const d = Math.round((start - end) * 10) / 10
        return { d, kind: n >= 2 && d >= 0.1 ? 'down' : n >= 2 && d <= -0.1 ? 'up' : null }
      }
      for (let k = 0; k < 400; k++) {
        const withStart = rand() < 0.5
        const days = []
        let idx = 10 + rand() * 20
        const first = 1 + Math.floor(rand() * 10)
        for (let m = first; m <= 12; m++) {
          for (let j = 0; j < 1 + Math.floor(rand() * 4); j++) {
            idx = Math.round((idx + (rand() - 0.55) * 3) * 10) / 10
            days.push({ on: `2026-${String(m).padStart(2, '0')}-${String(2 + j * 6).padStart(2, '0')}`, index: idx })
          }
        }
        const series = withStart ? [{ ...JAN1, index: Math.round((10 + rand() * 20) * 10) / 10 }, ...days] : days
        const start = series[0].index
        const end = series[series.length - 1].index
        const { d, kind } = kindOf(start, end, series.length)
        const appKind = kind || (withStart ? 'steady' : 'first')
        const h = shareHandicap(app(series, { kind: appKind, start, end, delta: Math.abs(d), builtFrom: null, chart: kind !== null }), 2026, true)
        // the app film's own kind and change, or a first handicap with none
        const want = withStart
          ? { kind: appKind, start, delta: Math.abs(d), end }
          : { kind: 'first', start: null, delta: null, end }
        expect({ kind: h.kind, start: h.start, delta: h.delta, end: h.end }).toEqual(want)
        expect(h.chart).toBe(withStart && kind !== null)
      }
    })

    test('the film\'s day stands for its month; the switch still removes the beat', () => {
      const h = shareHandicap(app([JAN1, { on: '2026-10-18', index: 14.2 }, { on: '2026-12-14', index: 14.0 }], { delta: 2.4 }), 2026, false)
      expect(h.series.map((p) => p.month)).toEqual(['2026-01', '2026-10', '2026-12'])
      expect(h).toEqual(expect.objectContaining({ kind: null, chart: false, showLow: false }))
    })
  })

  test('map: public pins only, equal, no private stop; the Map switch removes it', () => {
    const s = share('mapMixed').map
    expect(s.pins.map((p) => p.clubKey).sort()).toEqual(['club-papago', 'club-starrpass'])
    expect(s.mostPlayedKey).toBeNull()
    expect(s.private).toBe(false)
    expect(s.pins.every((p) => p.privateOnly === false)).toBe(true)
    const privRound = filmOf('mapMixed').rounds.find((r) => r.private)
    expect(s.stops.some((st) => st.roundId === privRound.id)).toBe(false)
    // no centre in the shared map: the two courses farthest apart, no
    // "within 25 miles of" the most played one (verify round 3)
    expect(s.farthest).toEqual(expect.objectContaining({ apart: true, fromShort: 'Papago', toShort: 'Starr Pass', miles: 101 }))
    expect(share('typical').map.farthest).toEqual(expect.objectContaining({ apart: true, fromShort: 'Grayhawk', toShort: 'Ken McDonald' }))
    expect(share('typical').map.within25).toBeNull()
    expect(filmOf('typical').map.within25).toEqual({ k: 3, ofShort: 'Papago' })
    expect(share('typical', OFF('map')).map).toBeNull()
    expect(share('allPrivate').map).toBeNull()
  })

  // Final pass round 1: whether the shared map replays was judged from every
  // round's sameDay, private ones included
  test('map: whether it replays never depends on how private rounds were bunched on one day', () => {
    const PRIV = [0, 5, 9]
    const variant = (bunch) => privateVariant('typical', (raw) => {
      PRIV.forEach((i) => { raw.wrap.rounds[i].private = true })
      if (bunch) {
        PRIV.forEach((i) => { raw.wrap.rounds[i].on = '2026-06-14' })
        raw.wrap.rounds.forEach((r) => { r.same_day = raw.wrap.rounds.filter((x) => x.on === r.on).length })
      }
    })
    const spread = variant(false)
    const bunched = variant(true)
    // the app film can't trust its dates any more (3 of 11 rounds on one day)...
    expect(spread.datesReliable).toBe(true)
    expect(bunched.datesReliable).toBe(false)
    expect(bunched.map.stops).toEqual([])
    // ...but the shared map is the same, replay included
    const a = forAudience(spread, 'share', DEFAULT_TOGGLES)
    const b = forAudience(bunched, 'share', DEFAULT_TOGGLES)
    expect(a.map.stops.length).toBeGreaterThanOrEqual(2)
    expect(b.map).toEqual(a.map)
    expect(b.datesReliable).toBe(true)
  })

  test('names off: map labels, captions and end line go; pins and stops stay', () => {
    const s = share('typical', OFF('courseNames')).map
    expect(s.pins).toHaveLength(4)
    expect(s.labels).toBe(false)
    expect(s.captions).toBe(false)
    expect(s.farthest).toBeNull()
    expect(s.within25).toBeNull()
    expect(s.pins.every((p) => p.short === null)).toBe(true)
    expect(s.stops.length).toBeGreaterThanOrEqual(2)
    expect(s.stops.every((st) => st.short === null)).toBe(true)
  })

  test('names off nulls every course and club name', () => {
    const s = share('rich', OFF('courseNames'))
    expect(s.rounds.every((r) => !r.courseName && !r.clubName && !r.displayName && !r.clubShort)).toBe(true)
    expect(s.clubs.every((c) => !c.name && !c.short)).toBe(true)
    expect(s.holes.underPar.every((h) => h.clubShort === null && h.month === null)).toBe(true)
    expect(s.holes.parsRows.every((p) => p.label === null)).toBe(true)
    expect(s.best.hero.displayName).toBeNull()
    expect(s.best.hero.on).not.toBeNull()
    expect(s.bestBall.displayName).toBeNull()
    const json = JSON.stringify(s)
    for (const c of Object.values(CLUBS)) expect(json).not.toContain(c.name)
  })

  test('best-ball in share comes from public rounds only', () => {
    const app = filmOf('bestBall').bestBall
    const s = share('bestBall').bestBall
    expect(app.k).toBe(4)
    expect(s.k).toBe(3)
    expect(s.total).not.toBe(app.total)
    expect(s.private).toBe(false)
    expect(share('allPrivate').bestBall).toBeNull()
  })

  test('the share film never carries another golfer or a private course name', () => {
    for (const id of ['typical', 'rich', 'richPrivate', 'allPrivate', 'mapMixed', 'bestBall', 'thinTotal', 'v1Only']) {
      const app = filmOf(id)
      const s = forAudience(app, 'share', DEFAULT_TOGGLES)
      const json = JSON.stringify(s)
      expect(json).not.toMatch(/fan_should_not_show|partner_should_not_show|Should Not Show/)
      const usedPublicly = (name) => app.rounds.some((r) => !r.private && [r.courseName, r.clubName, r.displayName, r.clubShort].includes(name))
      const leaks = privateNames(app).filter((name) => !usedPublicly(name) && json.includes(name))
      expect(leaks).toEqual([])
    }
    const rp = JSON.stringify(share('richPrivate'))
    expect(rp).not.toContain(CLUBS.coyote.name)
    expect(rp).not.toContain('Coyote')
    expect(rp).not.toContain(COURSES.coyote.course_key)
  })
})

describe('listShareToggles', () => {
  test('typical: all three', () => {
    expect(listShareToggles(filmOf('typical'))).toEqual({ courseNames: true, map: true, handicap: true })
  })

  test('onlyNines: names and a first handicap, no map', () => {
    expect(listShareToggles(filmOf('onlyNines'))).toEqual({ courseNames: true, map: false, handicap: true })
  })

  test('allPrivate: no name in the share film (the switch would do nothing), no share map, handicap', () => {
    expect(listShareToggles(filmOf('allPrivate'))).toEqual({ courseNames: false, map: false, handicap: true })
  })

  test('mapMixed: names (from its public rounds) though one club is private-only', () => {
    expect(listShareToggles(filmOf('mapMixed')).courseNames).toBe(true)
  })

  test('thinTotal: names only', () => {
    expect(listShareToggles(filmOf('thinTotal'))).toEqual({ courseNames: true, map: false, handicap: false })
  })

  test('a switch stays listed when it is off', () => {
    const film = filmOf('typical')
    forAudience(film, 'share', { courseNames: false, map: false, handicap: false })
    expect(listShareToggles(film)).toEqual({ courseNames: true, map: true, handicap: true })
  })
})
