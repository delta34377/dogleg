import { forAudience, listShareToggles } from './audience'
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
    // courses in Arizona" would be false, so the shared film names no state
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
    for (const id of ['typical', 'upIndex', 'twoClubs', 'steadyIndex', 'onlyNines']) {
      expect(share(id).handicap.kind).toBe(filmOf(id).handicap.kind)
    }
    expect(share('twoClubs').handicap.kind).toBe('first')
    const off = share('upIndex', OFF('handicap'))
    expect(off.handicap.kind).toBeNull()
    expect(off.handicap.chart).toBe(false)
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
