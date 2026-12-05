// The photos part, "My year in photos" (recap/photos.js, plan.js
// planPhotos / fitPhotos, film/beats/photos.js): which photos, the Photos
// switch, the share-safe rule for photos, and the 60 s cap.

import { BEAT_DURATIONS, CAPS, PHOTOS, SETTLE_MARGIN, XF } from './contracts'
import { PHOTO_PACE, photoPool, photosCaption, photosTiming, pickPhotos } from './photos'
import { forAudience, listShareToggles } from './audience'
import { planFilm, notInVideo } from './plan'
import { normalizeWrap, photoBase, photoUrlOf } from './normalizeWrap'
import { PERSONA_IDS, YEAR } from './__fixtures__/personas'
import { ALL_TOGGLES, TEST_FONTS, drawAll } from './__fixtures__/films'
import { fakePhoto, filmFromRaw, photoUrl, rawWithPhotos, withoutPhotos } from './__fixtures__/photos'
import { calls, createRecordingCtx, installCanvasMock, texts } from './__fixtures__/recordingCtx'
import { prepareFilm } from './film/prepare'
import { createLayerCache } from './film/layers'
import { validatePlan } from './film/validate'
import { OUT_FADE, ZONE, heroMinWidth, pileLayout } from './film/beats/photos'
import { loadPhotos, photoRequests } from './film/photoLoader'
import { withLoadedCaptions } from '../components/recap/FilmView'

jest.mock('./film/photoLoader', () => ({
  ...jest.requireActual('./film/photoLoader'),
  loadPhotos: jest.fn(),
}))

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())
beforeEach(() => {
  // every photo "loads": landscape and portrait in turn
  loadPhotos.mockImplementation(async (items) => items.map((_, i) => (i % 2 ? fakePhoto(360, 480) : fakePhoto(480, 360))))
})

const sharePlan = (film, toggles = {}, opts = {}) => planFilm(forAudience(film, 'share', toggles), { audience: 'share', ...opts })
const appPlan = (film, opts = {}) => planFilm(forAudience(film, 'app'), { audience: 'app', ...opts })
// (what is drawn and when: every part, its timing and view model, the
// length; the plan's `toggles` and its cache key say which switches made it)
const planText = (plan) => JSON.stringify({ beats: plan.beats, total: plan.total, captions: plan.captions })
const photosOf = (plan) => plan.beats.find((b) => b.id === 'photos') || null
// (with the Photos switch, all four switches)
const ALL_FOUR = ALL_TOGGLES.flatMap((t) => [{ ...t, photos: true }, { ...t, photos: false }])

// ---- Which photos ----------------------------------------------------------------

let seq = 0
const round = (on, score, over = {}) => ({
  id: `r${String(++seq).padStart(3, '0')}`, on, month: Number(on.slice(5, 7)), score, par: 72, holes: 18, private: false, photo: `https://x/${seq}.jpg`, ...over,
})

describe('which photos', () => {
  test('the best round\'s photo always, then one a month spread over the year, oldest first, at most 9', () => {
    const rounds = []
    for (let m = 1; m <= 10; m++) {
      rounds.push(round(`${YEAR}-${String(m).padStart(2, '0')}-10`, 95))
      rounds.push(round(`${YEAR}-${String(m).padStart(2, '0')}-20`, 90))
    }
    const best = round(`${YEAR}-06-14`, 79)
    rounds.push(best)
    const film = { rounds, best: { hero: best, eyebrow: 'Best round' } }
    const pool = photoPool(film)
    expect(pool.bestId).toBe(best.id)
    const nine = pickPhotos(pool)
    expect(nine).toHaveLength(9)
    expect(nine).toContain(best)
    expect(nine.map((r) => r.on)).toEqual(nine.map((r) => r.on).slice().sort())
    // one a month (the month's best round, the 90 on the 20th), ten months
    // for nine places: only one month is left out
    expect(new Set(nine.map((r) => r.month)).size).toBe(9)
    expect(nine.filter((r) => r !== best).every((r) => r.score === 90)).toBe(true)
    // the year's first and last months are in
    expect(nine[0].month).toBe(1)
    expect(nine[8].month).toBe(10)
    // fewer places: still the best round's, and the months still spread
    const six = pickPhotos(pool, { max: 6 })
    expect(six).toContain(best)
    expect(six.map((r) => r.month)).toEqual([1, 3, 4, 6, 8, 10])
    expect(pickPhotos(pool, { max: 3 }).map((r) => r.month)).toEqual([1, 6, 10])
  })

  test('a month with many photos gives more only once every month has one, from the longest stretches', () => {
    const rounds = [round(`${YEAR}-05-01`, 90), round(`${YEAR}-05-03`, 91), round(`${YEAR}-05-28`, 92), round(`${YEAR}-06-15`, 93)]
    const picked = pickPhotos(photoPool({ rounds, best: null }), { max: 3 })
    expect(picked.map((r) => r.on)).toEqual([`${YEAR}-05-01`, `${YEAR}-05-28`, `${YEAR}-06-15`])
  })

  test('fewer than 3 photos: no part; the best round without a photo: no big score', () => {
    const two = [round(`${YEAR}-03-01`, 90), round(`${YEAR}-04-01`, 90), round(`${YEAR}-05-01`, 80, { photo: null })]
    expect(photoPool({ rounds: two, best: { hero: two[2] } })).toBeNull()
    const three = [...two.slice(0, 2), round(`${YEAR}-06-01`, 91)]
    const pool = photoPool({ rounds: three, best: { hero: round(`${YEAR}-07-01`, 80, { photo: null }) } })
    expect(pool.bestId).toBeNull()
    expect(pickPhotos(pool)).toHaveLength(3)
    expect(photoPool({ lite: true, rounds: three })).toBeNull()
  })

  test('its clock: nothing moves before the cross-fade into it is over, prints land about 0.2 s apart, the finished page holds still 2.3 s', () => {
    expect(PHOTO_PACE.start).toBeGreaterThanOrEqual(XF)
    for (let n = PHOTOS.min; n <= PHOTOS.max; n++) {
      for (const scored of [true, false]) {
        const t = photosTiming(n, scored)
        expect(t.start).toBeGreaterThanOrEqual(XF)
        expect(t.step).toBeGreaterThanOrEqual(0.2)
        expect(t.dur - XF - t.settle).toBeGreaterThanOrEqual(2.3 - 1e-9)
        expect(t.settle).toBeLessThanOrEqual(t.dur - SETTLE_MARGIN)
        // the middle stays empty a moment before the big print drops on
        expect(t.heroAt - (t.start + t.step * (n - 2) + t.fly)).toBeGreaterThanOrEqual(0.2 - 1e-9)
        expect(t.dur).toBeLessThanOrEqual(BEAT_DURATIONS.photos.pile)
      }
    }
    expect(photosTiming(9).dur).toBe(BEAT_DURATIONS.photos.pile)
  })

  test('its caption: from the photos it shows, the best round\'s line only on its photo', () => {
    const items = [{ monthName: 'January' }, { monthName: 'June' }, { monthName: 'October' }]
    expect(photosCaption(items, { label: 'Best round', score: '79', dateLong: 'June 14' }))
      .toBe('My year in photos: 3 photos from my rounds, January to October. Best round: 79 on June 14.')
    expect(photosCaption(items.slice(1, 2).concat(items.slice(1, 2)), null)).toBe('My year in photos: 2 photos from my rounds, in June.')
  })
})

// ---- The film --------------------------------------------------------------------

describe('in the film', () => {
  // Founder, 2026-12-04 ("Why only 5 photos?"): with the best-ball card gone
  // the page never makes room: every other part exactly as without it
  test('every persona: the part never pushes another part out or shortens one, every part keeps its place, the film stays at or under 60 s', () => {
    for (const id of PERSONA_IDS) {
      const raw = rawWithPhotos(id)
      const film = filmFromRaw(raw, id)
      const bare = filmFromRaw(withoutPhotos(raw), id)
      const runs = [
        [appPlan(film), appPlan(bare)],
        ...ALL_TOGGLES.map((t) => [sharePlan(film, t), sharePlan(bare, t)]),
      ]
      for (const [withP, without] of runs) {
        expect([id, withP.total <= 60 + 1e-9]).toEqual([id, true])
        const ids = withP.beats.map((b) => b.id).filter((b) => b !== 'photos')
        expect([id, ids]).toEqual([id, without.beats.map((b) => b.id)])
        const ph = photosOf(withP)
        if (!ph) continue
        // just before the end card, with every photo it can have (up to 9)
        expect(withP.beats[withP.beats.length - 2].id).toBe('photos')
        expect([id, ph.variant, ph.data.items.length]).toEqual([id, 'pile', Math.min(PHOTOS.max, photoPool(withP.audience === 'share' ? forAudience(film, 'share', withP.toggles) : film).rounds.length)])
        // every other part exactly as it was, the map and the end card too
        for (const b of withP.beats) {
          if (b.id === 'photos') continue
          const was = without.beats.find((x) => x.id === b.id)
          const at = b.id === 'end' ? Math.round((was.start + ph.dur - XF) * 1000) / 1000 : was.start
          expect([id, b.id, b.start, b.dur, JSON.stringify(b.data)]).toEqual([id, b.id, at, was.dur, JSON.stringify(was.data)])
        }
      }
    }
  })

  test('the busiest film (richPrivate, 51.85 s without it) gets all nine photos; the map at 11.5 s and the end card at 5 s', () => {
    const raw = rawWithPhotos('richPrivate')
    const film = filmFromRaw(raw, 'richPrivate')
    const bare = filmFromRaw(withoutPhotos(raw), 'richPrivate')
    expect(appPlan(bare).total).toBe(51.85)
    const plan = appPlan(film)
    expect(plan.total).toBe(57.35)
    expect(plan.beats.map((b) => b.id)).not.toContain('bestball')
    const ph = photosOf(plan)
    expect([ph.variant, ph.data.items.length, ph.dur]).toEqual(['pile', 9, 5.85])
    expect(plan.beats.find((b) => b.id === 'map').dur).toBe(11.5)
    expect(plan.beats.find((b) => b.id === 'end').dur).toBe(BEAT_DURATIONS.end.default)
    // a light film: the same page
    const light = appPlan(filmFromRaw(rawWithPhotos('typical'), 'typical'))
    expect([photosOf(light).variant, photosOf(light).data.items.length]).toEqual(['pile', 9])
    expect(light.beats.find((b) => b.id === 'end').dur).toBe(BEAT_DURATIONS.end.default)
  })

  test('the end card is always 5 s, with or without the part', () => {
    for (const id of PERSONA_IDS) {
      const raw = rawWithPhotos(id)
      for (const film of [filmFromRaw(raw, id), filmFromRaw(withoutPhotos(raw), id)]) {
        for (const plan of [appPlan(film), ...ALL_FOUR.map((t) => sharePlan(film, t))]) {
          const end = plan.beats.find((b) => b.id === 'end')
          expect([id, end.dur]).toEqual([id, BEAT_DURATIONS.end.default])
        }
      }
    }
  })

  // The fewer-photos steps never run with today's lengths (the busiest film
  // has 2.65 s to spare); with a smaller cap they keep it, and never touch
  // another part
  test('under a smaller cap: fewer photos first, then no part; never another part shortened', () => {
    const raw = rawWithPhotos('richPrivate')
    const film = filmFromRaw(raw, 'richPrivate')
    const bare = appPlan(filmFromRaw(withoutPhotos(raw), 'richPrivate'))
    expect(CAPS.app - 57.35).toBeCloseTo(2.65, 6)
    const capped = (cap) => {
      let plan = null
      jest.isolateModules(() => {
        jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAPS: Object.freeze({ share: cap, app: cap }) }))
        const { planFilm: plan2 } = require('./plan')
        const { forAudience: aud2 } = require('./audience')
        plan = plan2(aud2(film, 'app'), { audience: 'app' })
      })
      jest.dontMock('./contracts')
      return plan
    }
    // 9 photos: 57.35 s, 8: 57.1 s, 7: 56.9 s (about 0.22 s a photo)
    const fewer = capped(56.95)
    expect(photosOf(fewer).data.items.length).toBe(7)
    expect(fewer.total).toBe(56.9)
    const none = capped(55)
    expect(photosOf(none)).toBeNull()
    for (const plan of [fewer, none]) {
      for (const b of plan.beats.filter((x) => x.id !== 'photos' && x.id !== 'end')) {
        const was = bare.beats.find((x) => x.id === b.id)
        expect([b.id, b.start, b.dur]).toEqual([b.id, was.start, was.dur])
      }
      expect(plan.beats.find((b) => b.id === 'end').dur).toBe(BEAT_DURATIONS.end.default)
    }
  })

  test('Photos off: the shared film is exactly as it is without photos (every part at the same time), and the part is marked "Not in your video"', () => {
    for (const id of PERSONA_IDS) {
      const raw = rawWithPhotos(id)
      const film = filmFromRaw(raw, id)
      const bare = filmFromRaw(withoutPhotos(raw), id)
      for (const t of ALL_TOGGLES) {
        expect([id, planText(sharePlan(film, { ...t, photos: false }))]).toEqual([id, planText(sharePlan(bare, t))])
      }
      const app = appPlan(film)
      expect([id, !photosOf(app) || notInVideo(app, sharePlan(film, { photos: false })).has('photos')]).toEqual([id, true])
    }
  })

  test('a part that can\'t be drawn (its photos didn\'t load) leaves the film exactly as without photos', () => {
    for (const id of ['richPrivate', 'rich', 'typical']) {
      const raw = rawWithPhotos(id)
      expect(planText(appPlan(filmFromRaw(raw, id), { exclude: ['photos'] }))).toEqual(planText(appPlan(filmFromRaw(withoutPhotos(raw), id))))
      expect(planText(sharePlan(filmFromRaw(raw, id), {}, { exclude: ['photos'] }))).toEqual(planText(sharePlan(filmFromRaw(withoutPhotos(raw), id))))
    }
  })

  test('the shared part only ever has photos of rounds that aren\'t private; the golfer\'s own film has them all, marked', () => {
    const raw = rawWithPhotos('richPrivate')
    const film = filmFromRaw(raw, 'richPrivate')
    const privateIds = new Set(film.rounds.filter((r) => r.private).map((r) => r.id))
    const privateUrls = new Set(film.rounds.filter((r) => r.private).map((r) => r.photo))
    expect(privateIds.size).toBeGreaterThan(0)
    for (const t of ALL_FOUR) {
      const share = forAudience(film, 'share', t)
      expect(share.rounds.filter((r) => r.photo && r.private)).toEqual([])
      const ph = photosOf(planFilm(share, { audience: 'share' }))
      if (!ph) continue
      expect(JSON.stringify(ph).split('"').filter((s) => privateUrls.has(s))).toEqual([])
      expect(ph.data.items.some((i) => privateIds.has(i.id))).toBe(false)
    }
    // a year where the app's part takes a private round's photo
    const allPhotosPrivateBest = rawWithPhotos('richPrivate', {
      mutate: (x) => { x.wrap.rounds.filter((r) => r.private).forEach((r) => { r.photo = photoUrl(`priv-${r.id}`) }) },
    })
    const f2 = filmFromRaw(allPhotosPrivateBest, 'richPrivate')
    const app = appPlan(f2)
    const share = sharePlan(f2)
    const tookPrivate = photosOf(app).data.items.some((i) => privateIds.has(i.id))
    expect(!tookPrivate || (app.beats.find((b) => b.id === 'photos').private === true && notInVideo(app, share).has('photos'))).toBe(true)
    // every photo public and the same in both: no mark
    const pub = filmFromRaw(rawWithPhotos('typical'), 'typical')
    expect(notInVideo(appPlan(pub), sharePlan(pub)).has('photos')).toBe(false)
  })

  test('a private round\'s day moved within its month, or its photo taken away, changes nothing in the shared part', () => {
    const base = rawWithPhotos('richPrivate')
    const mirrored = rawWithPhotos('richPrivate', {
      mutate: (x) => x.wrap.rounds.filter((r) => r.private).forEach((r) => {
        r.on = `${r.on.slice(0, 8)}${String(29 - Number(r.on.slice(8, 10))).padStart(2, '0')}`
      }),
    })
    const noPrivatePhotos = rawWithPhotos('richPrivate', { mutate: (x) => x.wrap.rounds.filter((r) => r.private).forEach((r) => { delete r.photo }) })
    for (const t of ALL_FOUR) {
      const want = JSON.stringify(photosOf(sharePlan(filmFromRaw(base, 'richPrivate'), t)))
      expect(JSON.stringify(photosOf(sharePlan(filmFromRaw(mirrored, 'richPrivate'), t)))).toBe(want)
      expect(JSON.stringify(photosOf(sharePlan(filmFromRaw(noPrivatePhotos, 'richPrivate'), t)))).toBe(want)
    }
  })

  test('no course name anywhere on the part: "Course names" changes nothing there', () => {
    for (const id of ['typical', 'rich', 'roadTrip']) {
      const film = filmFromRaw(rawWithPhotos(id), id)
      const names = new Set(film.rounds.flatMap((r) => [r.courseName, r.clubName, r.displayName, r.clubShort]).filter(Boolean))
      const on = photosOf(sharePlan(film, { courseNames: true }))
      const off = photosOf(sharePlan(film, { courseNames: false }))
      expect(JSON.stringify(off)).toBe(JSON.stringify(on))
      const text = JSON.stringify([on.caption, on.data])
      for (const n of names) expect([n, text.includes(n)]).toEqual([n, false])
    }
  })

  // The SQL ships after the app: until the new year_wrap.sql is pasted,
  // the get_year_wrap pasted on 2026-12-03 sends no `photo` on any round.
  // Every persona's film then plays as it did before the part: no part, no
  // Photos switch, every part drawable, no photo asked for
  test('a get_year_wrap from before the part (no `photo` on any round): no part, no switch, every part draws, no photo loaded', async () => {
    loadPhotos.mockClear()
    for (const id of PERSONA_IDS) {
      const raw = withoutPhotos(rawWithPhotos(id))
      expect([id, !!raw.wrap && raw.wrap.rounds.some((r) => 'photo' in r)]).toEqual([id, false])
      const film = filmFromRaw(raw, id)
      expect([id, listShareToggles(film).photos]).toEqual([id, false])
      for (const plan of [appPlan(film), ...ALL_FOUR.map((t) => sharePlan(film, t))]) {
        expect([id, photosOf(plan), plan.total <= 60 + 1e-9]).toEqual([id, null, true])
      }
      for (const plan of [appPlan(film), sharePlan(film)]) {
        const prep = await prepOf(plan)
        expect([id, plan.audience, validatePlan(plan, prep)]).toEqual([id, plan.audience, []])
      }
    }
    expect(loadPhotos).not.toHaveBeenCalled()
  })

  test('the Photos switch is listed when the shared film has 3 photos of rounds that aren\'t private, whatever its own value', () => {
    const film = filmFromRaw(rawWithPhotos('richPrivate'), 'richPrivate')
    expect(listShareToggles(film).photos).toBe(true)
    // two public photos (and any number of private ones): not listed
    const two = filmFromRaw(rawWithPhotos('richPrivate', {
      mutate: (x) => {
        let kept = 0
        x.wrap.rounds.forEach((r) => {
          if (!r.private && r.photo && kept++ >= 2) delete r.photo
        })
      },
    }), 'richPrivate')
    expect(listShareToggles(two).photos).toBe(false)
    expect(photosOf(sharePlan(two))).toBeNull()
    expect(listShareToggles(filmFromRaw(withoutPhotos(rawWithPhotos('typical')), 'typical')).photos).toBe(false)
    expect(listShareToggles(null).photos).toBe(false)
  })
})

// ---- The page --------------------------------------------------------------------

async function prepOf(plan) {
  return prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: createLayerCache(3) })
}

describe('the page', () => {
  test('it draws at every moment, its words at 13 u or more, the months and the best round\'s score and day, nothing else', async () => {
    for (const id of ['typical', 'richPrivate', 'backfill', 'onlyNines']) {
      const plan = sharePlan(filmFromRaw(rawWithPhotos(id), id))
      const ph = photosOf(plan)
      const prep = await prepOf(plan)
      expect([id, prep.failed]).toEqual([id, []])
      expect(validatePlan(plan, prep)).toEqual([])
      const { texts, errors } = drawAll(prep, { step: 0.05 })
      expect(errors).toEqual([])
      const mine = texts.filter((x) => x.t > ph.start + XF && x.t < ph.start + ph.dur - XF)
      for (const x of mine) expect(x.px).toBeGreaterThanOrEqual(13)
      const words = new Set(mine.map((x) => x.text))
      const allowed = new Set([ph.data.title, ...ph.data.items.map((i) => i.month), ph.data.watermark.left, ph.data.watermark.right,
        ...(ph.data.best ? [ph.data.best.score, ph.data.best.label, ph.data.best.date] : [])])
      for (const w of words) expect([id, w, allowed.has(w)]).toEqual([id, w, true])
      // every month is written (the big print's too, when it isn't the best round)
      const unwritten = ph.data.items.filter((i) => !(i.best && ph.data.best) && !words.has(i.month)).map((i) => i.month)
      expect([id, unwritten]).toEqual([id, []])
    }
  })

  test('every print stays on the page, and the big one is the best round\'s, for 3 to 9 photos', () => {
    for (let n = 3; n <= 9; n++) {
      const photos = Array.from({ length: n }, (_, i) => (i % 3 ? { w: 360, h: 480 } : { w: 480, h: 360 }))
      const prints = pileLayout(photos, Math.floor(n / 2), photosTiming(n), { scored: true })
      expect(prints).toHaveLength(n)
      const hero = prints[prints.length - 1]
      expect(hero.hero).toBe(true)
      expect(hero.index).toBe(Math.floor(n / 2))
      for (const pr of prints) {
        const hx = (Math.abs(Math.cos(pr.rot)) * pr.W + Math.abs(Math.sin(pr.rot)) * pr.H) / 2
        const hy = (Math.abs(Math.sin(pr.rot)) * pr.W + Math.abs(Math.cos(pr.rot)) * pr.H) / 2
        // (a bottom corner may come 4 u nearer the frame's side, never past it)
        expect(pr.bleed || 0).toBeLessThanOrEqual(4)
        expect([pr.spot, !pr.bleed || ['BL', 'BR'].includes(pr.spot)]).toEqual([pr.spot, true])
        expect(pr.cx - hx).toBeGreaterThanOrEqual(ZONE.left - (pr.bleed || 0) - 0.5)
        expect(pr.cx + hx).toBeLessThanOrEqual(ZONE.right + (pr.bleed || 0) + 0.5)
        expect(pr.cy - hy).toBeGreaterThanOrEqual(ZONE.top - 0.5)
        expect(pr.cy + hy).toBeLessThanOrEqual(ZONE.bottom + 0.5)
      }
      // the small ones land one after another, the big one last, none
      // before the cross-fade into the part is over
      for (let k = 1; k < prints.length; k++) expect(prints[k].at).toBeGreaterThan(prints[k - 1].at)
      expect(prints[0].at).toBeGreaterThanOrEqual(XF)
      // a pile, not a mirrored page: the turns vary, one print 10 degrees or more
      const turns = prints.filter((pr) => !pr.hero).map((pr) => Math.round((pr.rot * 180) / Math.PI))
      expect([n, turns.length < 4 || Math.max(...turns.map(Math.abs)) >= 10]).toEqual([n, true])
    }
  })

  test('a scored big print is never too narrow for its caption: a portrait best-round photo is cut wider', () => {
    const need = heroMinWidth(48, 80)
    for (let n = 3; n <= 9; n++) {
      const photos = Array.from({ length: n }, () => ({ w: 360, h: 480 }))
      const hero = pileLayout(photos, Math.floor(n / 2), photosTiming(n), { scored: true, minHeroW: need }).pop()
      expect([n, hero.W >= need]).toEqual([n, true])
    }
  })

  test('the page comes in after the cross-fade and goes out in the first 0.15 s of the next one', async () => {
    const plan = sharePlan(filmFromRaw(rawWithPhotos('typical'), 'typical'))
    const ph = photosOf(plan)
    const prep = await prepOf(plan)
    const { BEATS } = jest.requireActual('./film/beats')
    const drawn = (t) => {
      const ctx = createRecordingCtx()
      BEATS.photos.draw(ctx, t, ph, prep)
      return ctx
    }
    // (before XF: the watermark only, no title, no photo)
    for (const t of [0, 0.1, 0.2, XF - 0.01]) {
      const ctx = drawn(t)
      expect([t, texts(ctx).filter((x) => x === ph.data.title)]).toEqual([t, []])
      expect([t, calls(ctx, 'drawImage').length]).toEqual([t, 0])
    }
    // the title and the first print just after it
    const after = drawn(XF + 0.2)
    expect(texts(after)).toContain(ph.data.title)
    expect(calls(after, 'drawImage').length).toBeGreaterThan(0)
    // gone once the end card is OUT_FADE into its cross-fade
    const gone = drawn(ph.dur - XF + OUT_FADE + 0.001)
    expect([texts(gone), calls(gone, 'drawImage')]).toEqual([[], []])
    // whole just before it starts
    expect(calls(drawn(ph.dur - XF - 0.01), 'drawImage').length).toBe(ph.data.items.length)
  })

  test('a photo that didn\'t load is left out; under 3 the part drops out quietly (no error reported)', async () => {
    const plan = sharePlan(filmFromRaw(rawWithPhotos('typical'), 'typical'))
    const ph = photosOf(plan)
    loadPhotos.mockImplementation(async (items) => items.map((it, i) => (i === 0 || it.best ? null : fakePhoto())))
    const some = await prepOf(plan)
    expect(some.failed).toEqual([])
    const shown = ph.data.items.filter((it, i) => !(i === 0 || it.best))
    expect(some.byBeat.photos.list).toHaveLength(shown.length)
    // the best round's photo didn't load: the big print is an ordinary one, with no score
    expect(some.byBeat.photos.caption).toBeNull()
    // and the part's caption says what it shows (FilmView puts it in the plan)
    expect(some.byBeat.photos.said).toBe(photosCaption(shown, null))
    expect(some.byBeat.photos.said).not.toBe(ph.caption)
    const fixed = withLoadedCaptions(plan, some)
    expect(photosOf(fixed.plan).caption).toBe(some.byBeat.photos.said)
    expect(fixed.plan.captions).toEqual(fixed.plan.beats.map((b) => b.caption))
    expect(fixed.prep.plan).toBe(fixed.plan)
    expect(fixed.plan.beats.map((b) => [b.id, b.start, b.dur])).toEqual(plan.beats.map((b) => [b.id, b.start, b.dur]))
    // every photo loaded: the plan as it is
    loadPhotos.mockImplementation(async (items) => items.map(() => fakePhoto()))
    const all = await prepOf(plan)
    expect(all.byBeat.photos.said).toBe(ph.caption)
    expect(withLoadedCaptions(plan, all).plan).toBe(plan)
    loadPhotos.mockImplementation(async (items) => items.map((_, i) => (i < 2 ? fakePhoto() : null)))
    const few = await prepOf(plan)
    expect(few.failed).toEqual(['photos'])
    expect(few.quiet).toEqual(['photos'])
  })

  test('the loading order: the big print\'s photo first and bigger, then the rest oldest first', () => {
    const items = [{ url: 'a' }, { url: 'b' }, { url: 'c', best: true }, { url: 'd' }]
    expect(photoRequests(items)).toEqual([{ url: 'c', maxPx: 720 }, { url: 'a', maxPx: 480 }, { url: 'b', maxPx: 480 }, { url: 'd', maxPx: 480 }])
    expect(photoRequests([{ url: 'a' }, { url: 'b' }, { url: 'c' }]).map((r) => r.url)).toEqual(['b', 'a', 'c'])
  })
})

// ---- Photo URLs ------------------------------------------------------------------

test('a round\'s photo is kept only when it is one of the project\'s own round photos', () => {
  const base = photoBase()
  expect(base).toBe(`${process.env.REACT_APP_SUPABASE_URL}/storage/v1/object/public/round-photos/`)
  expect(photoUrlOf(`${base}0a1b/1760000000000.jpeg`)).toBe(`${base}0a1b/1760000000000.jpeg`)
  expect(photoUrlOf(`${base}u/x.jpg?v=2`)).toBe(`${base}u/x.jpg?v=2`)
  for (const bad of [
    'https://evil.example.com/round-photos/x.jpg',
    `${base}../avatars/x.jpg`,
    // ".." written as %-escapes, which a browser reads as ".." too
    `${base}%2e%2e/avatars/x.jpg`,
    `${base}.%2e/x.jpg`,
    `${base}%2E%2E/%2E%2E/%2E%2E/%2E%2E/%2E%2E/rest/v1/rounds`,
    `${base}u/%2e%2e/%2e%2e/avatars/x.jpg`,
    `${base}u%2f..%2f..%2favatars/x.jpg`,
    `${base}u//x.jpg`,
    `${base}`,
    `${base}u/x y.jpg`,
    'data:image/png;base64,AAAA',
    'blob:https://www.dogleg.io/1234',
    '/photos/x.jpg',
    `${base.replace('round-photos', 'avatars')}x.jpg`,
    42,
    null,
  ]) expect([bad, photoUrlOf(bad)]).toEqual([bad, null])
  const w = normalizeWrap({
    version: 2,
    rounds: [
      { id: 'a', on: `${YEAR}-03-01`, score: 90, photo: `${base}u/a.jpg` },
      { id: 'b', on: `${YEAR}-03-02`, score: 90, photo: 'https://elsewhere.example/b.jpg' },
      { id: 'c', on: `${YEAR}-03-03`, score: 90 },
    ],
  })
  expect(w.rounds.map((r) => r.photo)).toEqual([`${base}u/a.jpg`, null, null])
})
