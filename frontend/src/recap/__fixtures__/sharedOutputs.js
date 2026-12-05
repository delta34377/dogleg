// Every shared output of one golfer's year, as text, for the share-safe
// invariance test (recap/shareSafe.invariance.test.js). `raw` is
// get_year_wrap's JSON: every v1 key plus `wrap`, or the v1 keys alone (the
// lite film). Returns { name: text } for:
// - plan:<switches>       the share plan of each of the 8 switch sets
//                         (every beat's id, variant, timing, caption, facts
//                         and view model; the total and the signature), with
//                         Photos on (its default), and plan:CMHp, every
//                         switch on but Photos;
// - poster:<switches>     the poster as drawn at x3 (the share film's last
//                         frame), every canvas call on a recording ctx;
// - end:<switches>        the end card while its numbers count up (0.6 s,
//                         1.2 s and 2.0 s into it);
// - standIn:on|off        the picture that stands in for the film's once the
//                         film's data is built (the poster's fallback, and
//                         the v1 story's picture after a failure while
//                         preparing, playing or after a switch), with "Your
//                         handicap" on or off;
// - standIn:noData        the same before the film's data is built (or when
//                         buildFilmData throws);
// - simpler               the simpler version's picture on a phone that
//                         can't play the film (YearRecap);
// - files                 the share text (the link) and the file names.
// A switch set is written as three letters, upper case for on: Course
// names, Map, Handicap ('CMH' all on, 'cmh' all off).

import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../normalizeWrap'
import { buildFilmData } from '../derive'
import { forAudience } from '../audience'
import { planFilm } from '../plan'
import { prepareFilm } from '../film/prepare'
import { drawFilm } from '../film/drawFilm'
import { POSTER } from '../contracts'
import { ALL_TOGGLES, TEST_FONTS } from './films'
import { createRecordingCtx } from './recordingCtx'
import { drawRecapImage } from '../../components/recap/StoryFallback'
import { standInShare } from '../../components/recap/FilmView'
import { simplerPicture } from '../../components/YearRecap'
import { buildShortInviteUrl } from '../../utils/invite'

export const switchesName = (t) => `${t.courseNames ? 'C' : 'c'}${t.map ? 'M' : 'm'}${t.handicap ? 'H' : 'h'}`

const planText = (plan) => JSON.stringify({
  beats: plan.beats.map((b) => ({
    id: b.id, variant: b.variant, start: b.start, dur: b.dur, settle: b.settle, caption: b.caption, facts: b.facts, data: b.data,
  })),
  total: plan.total,
  signature: plan.signature,
})

async function pictureText(share, username) {
  const canvas = await drawRecapImage({ share, username, inviteUrl: buildShortInviteUrl(username, 'recap'), scale: 3 })
  return JSON.stringify(canvas.getContext('2d').__log)
}

// opts.posters: the switch sets whose poster and end card are drawn
// (default: all 8); opts.patchFilm(film) -> film: the film's data changed
// after it is built (the invariance test fuzzes the handicap's reading
// there, everything derived from it included; the simpler version builds
// its own)
export async function sharedOutputs(raw, { username, today, posters = ALL_TOGGLES, patchFilm = null } = {}) {
  const copy = JSON.parse(JSON.stringify(raw))
  const recap = normalizeRecap(copy, copy.year)
  const wrap = copy.wrap ? normalizeWrap(copy.wrap) : null
  const built = buildFilmData({ recap, wrap, username, today })
  const film = patchFilm ? patchFilm(built) : built
  const out = {}
  const posterSet = new Set(posters.map(switchesName))
  for (const t of ALL_TOGGLES) {
    const name = switchesName(t)
    const plan = planFilm(forAudience(film, 'share', t), { audience: 'share' })
    out[`plan:${name}`] = planText(plan)
    if (!posterSet.has(name)) continue
    const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
    const ctx = createRecordingCtx()
    drawFilm(ctx, plan.total - 0.001, prep, POSTER.scale, () => {})
    out[`poster:${name}`] = JSON.stringify(ctx.__log)
    const end = plan.beats.find((b) => b.id === 'end')
    const frames = []
    for (const dt of [0.6, 1.2, 2.0]) {
      ctx.__log.length = 0
      drawFilm(ctx, end.start + dt, prep, 1, () => {})
      frames.push(JSON.stringify(ctx.__log))
    }
    out[`end:${name}`] = frames.join('\n')
  }
  // (Photos off, the other three on)
  out['plan:CMHp'] = planText(planFilm(forAudience(film, 'share', { courseNames: true, map: true, handicap: true, photos: false }), { audience: 'share' }))
  out['standIn:on'] = await pictureText(standInShare(film, recap, true), username)
  out['standIn:off'] = await pictureText(standInShare(film, recap, false), username)
  out['standIn:noData'] = await pictureText(standInShare(null, recap), username)
  out.simpler = await pictureText(simplerPicture(recap, wrap, username), username)
  // (EndScreen: the poster `dogleg-{year}.png` and the video
  // `dogleg-{year}.mp4` with the link as the text; StoryFallback:
  // `dogleg-{year}-year-in-review.png` with the link. FilmView.test.js
  // checks the payloads the share sheet really gets)
  const link = buildShortInviteUrl(username, 'recap')
  out.files = JSON.stringify({ text: link, poster: `dogleg-${film.year}.png`, video: `dogleg-${film.year}.mp4`, story: `dogleg-${recap.year}-year-in-review.png` })
  return out
}

export default sharedOutputs
