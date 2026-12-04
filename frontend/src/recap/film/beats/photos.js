// "My year in photos" (plan.js planPhotos): the golfer's round photos stuck
// on a white scrapbook page, just before the end card.
//
// The page: the title, then the photos as small white prints in a pile (each
// turned its own way, one up to 12 degrees, left and right not mirrored,
// overlapping; PAGES, JITTER), each with a soft shadow under it and its month
// written on the white strip at its foot ("Feb", gray, Outfit). They go in
// reading order, oldest first: the top row left to right, then either side
// of the middle, then the bottom row. The best round's photo is the big
// print in the middle, on top, in its own shape (landscape or portrait; a
// scored one never narrower than its caption needs, heroMinWidth, so the
// flag never sits on "Best round"), with a white strip under it: the score big in brand green, then the best
// round part's own words ("Best round") and its day ("Jun 12"), and the
// orange pin flag stuck on as a die-cut sticker inside its border (the
// film's one orange accent). Pale green tape only on the big print (two
// strips) and on the four corner prints. Without the best round's photo
// (none, a private best round in the shared film, or it didn't load) the
// big print is an ordinary photo with its month and no score or flag. No
// course name is ever drawn here.
//
// Motion (plan data `timing`, recap/photos.js PHOTO_PACE): nothing moves
// until the cross-fade into the part is over (XF, as every other part: the
// title never sits on the part before's big number); then the title comes
// in, and the side prints slide in from the nearest edge and the top and
// bottom middle ones flip over onto the page, one after another about
// 0.2 s apart; each lands with a tiny pat-down (and its tape sticks). The
// middle stays empty for a moment, then the big print drops on, solid, from
// just above the page; its score comes in and the flag sticker slaps on,
// solid white and orange. Then the page holds still (2 s or more) while the
// big print's photo drifts in very slowly (4%), so the hold never reads as
// a frozen frame. As the end card comes in, the page fades out in its first
// OUT_FADE s, so the end card's green header comes in over white, not
// over the pile (review of the photos part, round 1).
//
// Photos (data.items, 3 to 9, oldest first) load in prepare
// (photoLoader.js: decoded once, shrunk, late or failed ones left out; it
// waits no longer than env.photoOptions allows); fewer than 3 loaded
// throws, and the film is planned again without this part (FilmView).
// Prepare also says the part's caption again from the photos that loaded
// (`caption`: FilmView puts it in the plan, for the screen reader and
// "Show as text"). Everything is laid out in prepare; draw() reads only its
// arguments.

import { COLORS } from '../theme'
import { clamp01, lerp, out, seg } from '../ease'
import { fitText, measure, paint, roundRectPath } from '../text'
import { COL_W, X0, big, drawWatermark, faded, sans } from '../kit'
import { PHOTOS, XF } from '../../contracts'
import { NO_SCORE_FINISH, photosCaption } from '../../photos'
import { loadPhotos } from '../photoLoader'

// The title comes in over this, from the end of the cross-fade into the part
export const TITLE_IN = 0.4
// The page fades out in the first OUT_FADE s of the cross-fade to the end card
export const OUT_FADE = 0.15

const DEG = Math.PI / 180

// The page area the prints keep inside (the title above; the film's content
// zone ends at 545 u, so the bottom row stays clear of the player's bar on
// a short phone, and of the watermark)
export const ZONE = Object.freeze({ top: 148, bottom: 543, left: 8, right: 352 })
const MID_Y = 346

// Print looks
const BORDER = 5 // a small print's white border (sides and top)
const FOOT = 22 // its white strip at the foot, with the month
const HERO_BORDER = 7
const HERO_FOOT = 48 // the best round's caption strip
const HERO_MONTH_FOOT = 26 // the big print's strip when it isn't the best round
const MONTH_PX = 13
const HERO_MONTH_PX = 15
const SCORE_PX = 34
const EDGE = COLORS.hair
// Pale see-through Dogleg green (green-200 at 80%: calmer than a neon mint)
const TAPE = 'rgba(187, 247, 208, 0.8)'
const TAPE_EDGE = 'rgba(134, 239, 172, 0.55)'
// The soft shadow under a print: three spreading layers, a little lower
const SHADOW = Object.freeze([
  { grow: 0.5, dy: 1.2, alpha: 0.07 },
  { grow: 2, dy: 2.4, alpha: 0.045 },
  { grow: 4, dy: 3.8, alpha: 0.03 },
])

// The page by the number of small prints around the big one: their spots in
// reading order, a small photo's long side, the big photo's size (the side
// of a square of the same area), where the big print sits ('mid', or 'low'
// with no bottom row to leave room for) and across; `rise`: where a 'mid'
// big print sits in the room it has (0.5 the middle, less nearer the top,
// so the bottom corners show more); `tuck`: how far a 'low' big print
// comes up over the top row (never over a month); `jitter`: this page's own
// mess for some spots (over JITTER).
// Review of the photos part, round 1: a pile, not a mirrored scrapbook
// page: the turns vary (one print at 12 degrees), left and right differ,
// the three prints of a 3-photo page overlap, and on the 5- and 6-photo
// pages the big print is smaller and a little higher, so the bottom corners
// (which may come 4 u nearer the frame's edge, BLEED) are part of the pile,
// not peeking out from under it
const PAGES = {
  2: {
    spots: ['TL', 'TR'], long: 156, hero: 204, at: 'low', heroX: 182, tuck: 34,
    jitter: { TL: [2, 4, -8, 1.02], TR: [-30, 10, 11, 1] },
  },
  3: { spots: ['TL', 'TR', 'BR'], long: 134, hero: 190, at: 'low', heroX: 150, tuck: 10 },
  4: { spots: ['TL', 'TR', 'BL', 'BR'], long: 128, hero: 174, at: 'mid', heroX: 178, rise: 0.4 },
  5: { spots: ['TL', 'T', 'TR', 'BL', 'BR'], long: 120, hero: 162, at: 'mid', heroX: 178, rise: 0.35 },
  6: { spots: ['TL', 'T', 'TR', 'BL', 'B', 'BR'], long: 112, hero: 176, at: 'mid', heroX: 178 },
  7: { spots: ['TL', 'T', 'TR', 'L', 'R', 'BL', 'BR'], long: 108, hero: 166, at: 'mid', heroX: 178 },
  8: { spots: ['TL', 'T', 'TR', 'L', 'R', 'BL', 'B', 'BR'], long: 104, hero: 160, at: 'mid', heroX: 178 },
}

// A little mess, the same every time: [dx, dy, degrees, size] by spot. Left
// and right differ: the top right print turned furthest and sitting lower
// than the top left one, the bottom left one higher than the bottom right
const JITTER = {
  TL: [5, 2, -8, 1.05], T: [-7, 9, 4, 0.96], TR: [-3, 14, 12, 1],
  L: [3, -6, 7, 0.96], R: [-4, 10, -4, 0.98],
  BL: [3, -12, -4, 1.02], B: [6, -2, 6, 0.95], BR: [-5, 0, -10, 1.06],
}
// The bottom corners may come this much nearer the frame's side than the
// page area (their outer edge; their tape runs off the page)
const BLEED = 4
// The four corner prints carry a strip of tape on their outer corner (the
// top row at the top, the bottom row at the bottom)
const TAPED = { TL: 'TL', TR: 'TR', BL: 'BL', BR: 'BR' }
// Which end of its strip a print's month is written at: never under the big
// print (the side columns at their outer end) nor under its own tape (the
// bottom corners, taped at their outer corner, at their inner end)
const MONTH_AT = { TL: 'left', T: 'left', TR: 'right', L: 'left', R: 'right', BL: 'right', B: 'left', BR: 'left' }

// A small print's shape: over and under the big one landscape, beside it
// portrait; a corner keeps its photo's own shape, unless its row has a
// middle print too (three landscape prints don't fit across)
const kindOf = (spot, aspect, spots) => {
  if (spot === 'T' || spot === 'B') return 'land'
  if (spot === 'L' || spot === 'R') return 'port'
  if (spots.includes(spot[0])) return 'port'
  return aspect >= 1.05 ? 'land' : 'port'
}

// The half-extent of a W x H box turned by `rot`
const halfX = (W, H, rot) => (Math.abs(Math.cos(rot)) * W + Math.abs(Math.sin(rot)) * H) / 2
const halfY = (W, H, rot) => (Math.abs(Math.sin(rot)) * W + Math.abs(Math.cos(rot)) * H) / 2

// Keep a turned print inside the page area (a bottom corner: its `bleed`
// nearer the side)
function keepIn(pr) {
  const hx = halfX(pr.W, pr.H, pr.rot)
  const hy = halfY(pr.W, pr.H, pr.rot)
  const b = pr.bleed || 0
  pr.cx = Math.min(ZONE.right + b - hx, Math.max(ZONE.left - b + hx, pr.cx))
  pr.cy = Math.min(ZONE.bottom - hy, Math.max(ZONE.top + hy, pr.cy))
}
const topOf = (pr) => pr.cy - halfY(pr.W, pr.H, pr.rot)
const bottomOf = (pr) => pr.cy + halfY(pr.W, pr.H, pr.rot)

const CORNER = { TL: [-1, -1], TR: [1, -1], BR: [1, 1], BL: [-1, 1] }

// A point of a print (its own frame) on the page
const onPage = (pr, x, y) => [pr.cx + x * Math.cos(pr.rot) - y * Math.sin(pr.rot), pr.cy + x * Math.sin(pr.rot) + y * Math.cos(pr.rot)]
const boxOf = (pts, pad = 0) => {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad }
}
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
// Where a small print's month is written, on the page (about three letters)
const MONTH_W = 32
function monthBox(pr) {
  const right = pr.monthAt === 'right'
  const xa = right ? pr.W / 2 - pr.border - 2 - MONTH_W : -pr.W / 2 + pr.border + 2
  const ya = pr.H / 2 - pr.foot + 2
  return boxOf([[xa, ya], [xa + MONTH_W, ya], [xa, pr.H / 2], [xa + MONTH_W, pr.H / 2]].map(([x, y]) => onPage(pr, x, y)))
}
// Where a strip of tape on a print's corner lies, on the page
const tapeAt = (pr, c) => {
  if (c === 'TC') return [0, -pr.H / 2]
  const [sx, sy] = CORNER[c]
  return [sx * (pr.W / 2 - 6), sy * (pr.H / 2 - 5)]
}
const tapeBox = (pr, c) => boxOf([onPage(pr, ...tapeAt(pr, c))], pr.hero ? 21 : 17)

// The big print's photo: its own shape, between 3:4 and 4:3, the area of a
// `side` square
function heroWindow(aspect, side) {
  const a = Math.max(0.75, Math.min(4 / 3, aspect || 1))
  const w = side * Math.sqrt(a)
  return { w: Math.round(w), h: Math.round(w / a) }
}

// The width a scored big print needs for its caption strip: the score,
// "Best round" and its day, clear of the flag sticker on its right (a
// portrait best-round photo is cut wider to make room)
export const heroMinWidth = (scoreW, wordsW) => Math.ceil(12 + scoreW + 9 + wordsW + 6 + 41)

// The page: one print per photo, the small ones in reading order with their
// times, the big one last. photos: [{ w, h }] oldest first; heroIndex: the
// big one; timing: plan data (photos.js photosTiming); minHeroW: the big
// print's least width (heroMinWidth, a scored one)
export function pileLayout(photos, heroIndex, timing, { scored = true, minHeroW = 0 } = {}) {
  const others = photos.map((_, i) => i).filter((i) => i !== heroIndex)
  const m = others.length
  const page = PAGES[Math.max(2, Math.min(8, m))]
  const prints = others.map((idx, k) => {
    const spot = page.spots[k]
    const p = photos[idx]
    const [jx, jy, deg, grow] = (page.jitter && page.jitter[spot]) || JITTER[spot]
    const long = Math.round(page.long * grow)
    const kind = kindOf(spot, p.w / p.h, page.spots)
    const w = kind === 'land' ? long : Math.round(long * 0.75)
    const h = kind === 'land' ? Math.round(long * 0.75) : long
    const W = w + 2 * BORDER
    const H = h + BORDER + FOOT
    const col = spot.includes('L') ? 'L' : spot.includes('R') ? 'R' : 'C'
    const row = spot.startsWith('T') ? 'T' : spot.startsWith('B') ? 'B' : 'M'
    const rot = deg * DEG
    // (a bottom corner of a 'mid' page: nearer the frame's side)
    const bleed = page.at === 'mid' && (spot === 'BL' || spot === 'BR') ? BLEED : 0
    const cx = col === 'L' ? ZONE.left - bleed + halfX(W, H, rot) : col === 'R' ? ZONE.right + bleed - halfX(W, H, rot) : 180
    const cy = row === 'T' ? ZONE.top + halfY(W, H, rot) : row === 'B' ? ZONE.bottom - halfY(W, H, rot) : MID_Y + 2
    const at = timing.start + timing.step * k
    // (a 'low' page's bottom right print sits beside the big one: taped at
    // the top, its month at its outer end)
    const lowBR = page.at === 'low' && spot === 'BR'
    const pr = {
      index: idx, spot, w, h, W, H, border: BORDER, foot: FOOT,
      cx: cx + jx, cy: cy + jy, rot,
      from: col === 'L' ? 'left' : col === 'R' ? 'right' : 'flip',
      at, landAt: at + timing.fly,
      tapes: lowBR ? ['TR'] : TAPED[spot] ? [TAPED[spot]] : [],
      monthAt: lowBR ? 'right' : MONTH_AT[spot],
      bleed,
    }
    keepIn(pr)
    return pr
  })
  const at = (spot) => prints.find((q) => q.spot === spot) || null
  // A side column of three (a page with prints beside the big one): each
  // print lower down comes later and lies over the one above, so they stack
  // without touching (smaller when the column needs it), never over the
  // month on the strip of the one above
  for (const col of ['L', 'R']) {
    const stack = [at(`T${col}`), at(col), at(`B${col}`)]
    if (stack.some((q) => !q)) continue
    const room = ZONE.bottom - ZONE.top - 4
    for (let i = 0; i < 4; i++) {
      const total = stack.reduce((a, q) => a + 2 * halfY(q.W, q.H, q.rot), 0)
      if (total <= room) break
      const k = room / total
      for (const q of stack) {
        q.w = Math.floor(q.w * k)
        q.h = Math.floor(q.h * k)
        q.W = q.w + 2 * BORDER
        q.H = q.h + BORDER + FOOT
      }
    }
    for (const q of stack) {
      q.cx = col === 'L' ? ZONE.left + halfX(q.W, q.H, q.rot) + 2 : ZONE.right - halfX(q.W, q.H, q.rot) - 2
    }
    stack[0].cy = ZONE.top + halfY(stack[0].W, stack[0].H, stack[0].rot)
    stack[2].cy = ZONE.bottom - halfY(stack[2].W, stack[2].H, stack[2].rot)
    stack[1].cy = (bottomOf(stack[0]) + topOf(stack[2])) / 2
  }
  // The big print: in its own shape, as big as the page allows. Under the
  // top middle print's month (never over it) and over at most the top half
  // of the bottom middle print's photo (never its month); without a bottom
  // middle print, clear of the bottom row's months
  const T = at('T')
  const B = at('B')
  // (a 'low' page: up over the top row by its `tuck`, never over a month
  // written on a print it reaches across)
  const topRow = prints.filter((q) => q.spot.startsWith('T'))
  let topLimit = T ? bottomOf(T) - 3
    : page.at === 'low' && topRow.length ? Math.max(...topRow.map(bottomOf)) - (page.tuck ?? 6) : ZONE.top + 40
  if (!T && page.at === 'low') {
    const guess = heroWindow(photos[heroIndex].w / photos[heroIndex].h, page.hero)
    const reach = guess.w / 2 + HERO_BORDER + 8
    for (const q of topRow) {
      const mb = monthBox(q)
      if (mb.x1 > page.heroX - reach && mb.x0 < page.heroX + reach) topLimit = Math.max(topLimit, mb.y1 + 4)
    }
  }
  const bottomLimit = page.at === 'low' ? ZONE.bottom - 4
    : B ? topOf(B) + B.border + B.h * 0.5 : ZONE.bottom - FOOT - 4
  const foot = scored ? HERO_FOOT : HERO_MONTH_FOOT
  let win = heroWindow(photos[heroIndex].w / photos[heroIndex].h, page.hero)
  const rot = -3 * DEG
  const room = bottomLimit - topLimit
  const tall = (wn) => halfY(wn.w + 2 * HERO_BORDER, wn.h + HERO_BORDER + foot, rot) * 2
  if (tall(win) > room) {
    const k = Math.max(0.6, (room - (tall({ w: 0, h: 0 }))) / (tall(win) - tall({ w: 0, h: 0 })))
    win = { w: Math.round(win.w * k), h: Math.round(win.h * k) }
  }
  // (never too narrow for its caption)
  if (scored && minHeroW > 0) win = { w: Math.max(win.w, Math.ceil(minHeroW - 2 * HERO_BORDER)), h: win.h }
  const HW = win.w + 2 * HERO_BORDER
  const HH = win.h + HERO_BORDER + foot
  const hy = halfY(HW, HH, rot)
  const hero = {
    index: heroIndex, spot: 'C', w: win.w, h: win.h, W: HW, H: HH, border: HERO_BORDER, foot,
    cx: page.heroX,
    cy: page.at === 'low' ? bottomLimit - hy
      : Math.max(topLimit + hy, Math.min(bottomLimit - hy, topLimit + hy + (bottomLimit - topLimit - 2 * hy) * (page.rise ?? 0.5))),
    rot, from: 'drop', tapes: ['TL', 'TR'], hero: true, scored, monthAt: 'left',
  }
  keepIn(hero)
  // Its two strips of tape, unless one would cover a small print's month
  // (then one strip across the middle of its top edge)
  const months = prints.map(monthBox)
  hero.tapes = hero.tapes.filter((c) => !months.some((b) => overlaps(b, tapeBox(hero, c))))
  if (!hero.tapes.length) hero.tapes = ['TC']
  const lastLand = prints.length ? prints[prints.length - 1].landAt : timing.start
  hero.at = lastLand + (prints.length ? timing.pause : 0)
  hero.landAt = hero.at + timing.heroFly
  return [...prints, hero]
}

// ---- Drawing pieces ------------------------------------------------------------

// The photo, cut to the print's window: centred across, and from a little
// above the middle down (a portrait cut to fit keeps more of the top, where
// heads are). `zoom` >= 1 drifts it in, about the same point
function drawPhoto(ctx, img, x, y, w, h, zoom = 1, drift = 0) {
  const k = Math.max(w / img.w, h / img.h) * zoom
  const cw = w / k
  const ch = h / k
  const sx = (img.w - cw) / 2
  const sy = Math.max(0, Math.min(img.h - ch, (img.h - ch) * 0.3 - drift * ch))
  ctx.drawImage(img.canvas, sx, sy, cw, ch, x, y, w, h)
}

function drawShadow(ctx, x0, y0, W, H) {
  const save = ctx.globalAlpha
  ctx.fillStyle = COLORS.ink
  for (const s of SHADOW) {
    ctx.globalAlpha = save * s.alpha
    roundRectPath(ctx, x0 - s.grow + 0.6, y0 - s.grow + s.dy, W + 2 * s.grow, H + 2 * s.grow, 2 + s.grow)
    ctx.fill()
  }
  ctx.globalAlpha = save
}

// A print in its own turned frame (origin at its centre)
function drawPrint(ctx, prep, pr, img, label, { zoom = 1, drift = 0 } = {}) {
  const { W, H, w, h, border } = pr
  const x0 = -W / 2
  const y0 = -H / 2
  drawShadow(ctx, x0, y0, W, H)
  ctx.fillStyle = COLORS.white
  ctx.fillRect(x0, y0, W, H)
  drawPhoto(ctx, img, x0 + border, y0 + border, w, h, zoom, drift)
  ctx.strokeStyle = EDGE
  ctx.lineWidth = 0.6
  ctx.strokeRect(x0 + 0.3, y0 + 0.3, W - 0.6, H - 0.6)
  if (label) {
    // the month, written on the strip at its foot
    const px = pr.hero ? HERO_MONTH_PX : MONTH_PX
    const right = pr.monthAt === 'right'
    paint(ctx, label, right ? -x0 - border - 2 : x0 + border + 2, H / 2 - (pr.foot - px) / 2 - 2.5, {
      px, family: prep.fonts.display, weight: 800, color: COLORS.ink3, align: right ? 'right' : 'left',
    })
  }
}

// A strip of tape centred on (x, y), `len` long, turned by `a`, its ends cut
// in a zigzag
function tape(ctx, x, y, len, wid, a) {
  ctx.save()
  try {
    ctx.translate(x, y)
    ctx.rotate(a)
    const hl = len / 2
    const hw = wid / 2
    const teeth = 3
    const tooth = wid / teeth
    ctx.beginPath()
    ctx.moveTo(-hl, -hw)
    ctx.lineTo(hl, -hw)
    for (let i = 0; i < teeth; i++) {
      ctx.lineTo(hl - 2, -hw + tooth * (i + 0.5))
      ctx.lineTo(hl, -hw + tooth * (i + 1))
    }
    ctx.lineTo(-hl, hw)
    for (let i = teeth - 1; i >= 0; i--) {
      ctx.lineTo(-hl + 2, -hw + tooth * (i + 0.5))
      ctx.lineTo(-hl, -hw + tooth * i)
    }
    ctx.closePath()
    ctx.fillStyle = TAPE
    ctx.fill()
    ctx.strokeStyle = TAPE_EDGE
    ctx.lineWidth = 0.5
    ctx.stroke()
  } finally {
    ctx.restore()
  }
}

// The print's tape, sticking from `k` 0 to 1 (a little big, then pressed on)
function drawTapes(ctx, pr, k) {
  if (k <= 0 || !pr.tapes.length) return
  const len = pr.hero ? 46 : 36
  const wid = pr.hero ? 15 : 12
  pr.tapes.forEach((c, i) => {
    const kk = clamp01((k - i * 0.25) / 0.75)
    if (kk <= 0) return
    const [x, y] = tapeAt(pr, c)
    const a = c === 'TC' ? -3 * DEG : ((CORNER[c][0] * CORNER[c][1] > 0 ? 45 : -45) + (i ? 4 : -5)) * DEG
    const s = lerp(1.3, 1, out(kk))
    const save = ctx.globalAlpha
    ctx.globalAlpha = save * clamp01(kk * 2.5)
    tape(ctx, x, y, len * s, wid * s, a)
    ctx.globalAlpha = save
  })
}

// The pin flag as a die-cut sticker: white all round it, a hairline outside.
// (x, y) is the foot of its pole
function flagSticker(ctx, x, y, s, a) {
  ctx.save()
  try {
    ctx.translate(x, y)
    ctx.rotate(a)
    ctx.scale(s, s)
    const poleH = 40
    const pw = 22
    const ph = 15
    const shape = () => {
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, -poleH)
      ctx.lineTo(pw, -poleH + ph / 2)
      ctx.lineTo(0, -poleH + ph)
    }
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    // the cut line (a hairline outside the white)
    ctx.strokeStyle = COLORS.line
    ctx.lineWidth = 14
    shape()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 1, 9.6, 0, Math.PI * 2)
    ctx.fillStyle = COLORS.line
    ctx.fill()
    // the white of the sticker
    ctx.strokeStyle = COLORS.white
    ctx.lineWidth = 12.6
    shape()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 1, 8.9, 0, Math.PI * 2)
    ctx.fillStyle = COLORS.white
    ctx.fill()
    // the pennant, the pole, the cup
    ctx.fillStyle = COLORS.flag
    ctx.beginPath()
    ctx.moveTo(1, -poleH)
    ctx.lineTo(pw, -poleH + ph / 2)
    ctx.lineTo(1, -poleH + ph)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = COLORS.ink
    ctx.fillRect(-1.2, -poleH, 2.4, poleH)
    ctx.beginPath()
    ctx.ellipse(0, 1, 5.6, 2.3, 0, 0, Math.PI * 2)
    ctx.fill()
  } finally {
    ctx.restore()
  }
}

// ---- The motion -----------------------------------------------------------------

// A small pat-down as a print lands (the page takes it)
const patAt = (t, landAt) => {
  if (t < landAt) return 1
  const u = clamp01((t - landAt) / 0.18)
  return 1 + 0.03 * Math.sin(Math.PI * u) * (1 - u)
}

// Where a print is at local time t: { x, y, rot, sx, sy, alpha }, or null
// before it comes in
export function placeAt(pr, t) {
  if (t < pr.at) return null
  const k = clamp01((t - pr.at) / (pr.landAt - pr.at))
  const e = out(k)
  const pat = patAt(t, pr.landAt)
  if (pr.from === 'left' || pr.from === 'right') {
    // in from the nearest edge, turning as it comes
    const dir = pr.from === 'left' ? -1 : 1
    const x0 = dir < 0 ? -pr.W * 0.75 : 360 + pr.W * 0.75
    return {
      x: lerp(x0, pr.cx, e),
      y: lerp(pr.cy + 30 * (pr.cy < MID_Y ? -1 : 1), pr.cy, e),
      rot: pr.rot + dir * -20 * DEG * (1 - e),
      sx: pat, sy: pat, alpha: 1,
    }
  }
  if (pr.from === 'flip') {
    // turns over onto the page where it lands: from edge-on to flat
    const turn = Math.max(0.02, Math.cos((1 - e) * 0.5 * Math.PI))
    const grow = lerp(1.12, 1, e)
    return { x: pr.cx, y: pr.cy, rot: pr.rot + 8 * DEG * (1 - e), sx: turn * grow * pat, sy: grow * pat, alpha: clamp01(k * 4) }
  }
  // the big print drops onto the page from just above it, solid from its
  // first frame (never a see-through print over the pile)
  const grow = lerp(1.22, 1, e)
  return { x: pr.cx, y: pr.cy - 12 * (1 - e), rot: pr.rot - 7 * DEG * (1 - e), sx: grow * pat, sy: grow * pat, alpha: 1 }
}

// ---- The beat ---------------------------------------------------------------------

const photos = {
  id: 'photos',
  async prepare(beat, env) {
    const d = beat.data
    const items = d.items || []
    const loaded = await loadPhotos(items, env.photoOptions || {})
    const got = Array.isArray(loaded) ? loaded : []
    const list = items.map((it, i) => ({ ...it, img: got[i] || null })).filter((it) => it.img && it.img.w > 0 && it.img.h > 0)
      .map((it) => ({ ...it, w: it.img.w, h: it.img.h }))
    // (fewer than 3 in time: the film goes on without the part; expected on
    // a slow line, so not reported as a fault: prepare.js `quiet`)
    if (list.length < PHOTOS.min) throw Object.assign(new Error('photos: too few loaded'), { quiet: true })
    let heroIndex = list.findIndex((it) => it.best)
    // No best round's photo (none, a private best round in the shared film,
    // or it didn't load): the middle one is the big print, with its month
    if (heroIndex < 0) heroIndex = Math.floor((list.length - 1) / 2)
    const scored = !!(list[heroIndex].best && d.best)
    const f = env.fonts.sans || env.fonts.display
    const scoreW = scored ? measure(env.measure, d.best.score, SCORE_PX, env.fonts.display, 800) : 0
    const wordsW = scored ? Math.max(measure(env.measure, d.best.label, 13, f, 700), d.best.date ? measure(env.measure, d.best.date, 13, f, 400) : 0) : 0
    const prints = pileLayout(list, heroIndex, d.timing, { scored, minHeroW: scored ? heroMinWidth(scoreW, wordsW) : 0 })
    const title = fitText(env.measure, d.title, COL_W, { px: 40, minPx: 28, family: env.fonts.display, weight: 800 })
    const caption = scored ? {
      score: d.best.score,
      scoreW,
      label: d.best.label,
      date: d.best.date,
    } : null
    const hero = prints[prints.length - 1]
    const settled = hero.landAt + (scored ? d.timing.finish ?? 0.3 : NO_SCORE_FINISH)
    // What the page shows, said again: the photos that loaded (one that
    // failed or came late is left out, the best round's included)
    const said = photosCaption(list, scored ? d.best : null)
    return { list, prints, title, caption, settled, said }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.photos
    // (out under the end card in its first OUT_FADE s, fast first: about
    // 95% gone by two thirds of it)
    const leave = 1 - out(clamp01((t - (beat.dur - XF)) / OUT_FADE))
    if (leave <= 0.001) return
    ctx.globalAlpha *= leave
    const base = ctx.globalAlpha

    // The title
    const ti = out(seg(t, XF, XF + TITLE_IN))
    faded(ctx, base, ti, () => big(ctx, prep, p.title.text, X0, 130 + 8 * (1 - ti), { px: p.title.px, color: COLORS.ink }))

    const prints = p.prints
    const hero = prints[prints.length - 1]
    // The hold: the big print's photo drifts in, very slowly
    const drift = clamp01((t - p.settled) / Math.max(0.5, beat.dur - p.settled))

    for (const pr of prints) {
      const at = placeAt(pr, t)
      if (!at) continue
      const item = p.list[pr.index]
      ctx.save()
      try {
        ctx.globalAlpha = base * at.alpha
        ctx.translate(at.x, at.y)
        ctx.rotate(at.rot)
        ctx.scale(at.sx, at.sy)
        const label = pr.hero && pr.scored ? null : item.month
        drawPrint(ctx, prep, pr, item.img, label, pr.hero ? { zoom: 1 + 0.04 * drift, drift: 0.015 * drift } : {})
        if (pr.hero && p.caption) drawCaption(ctx, prep, pr, p.caption, t)
        drawTapes(ctx, pr, (t - pr.landAt + 0.02) / 0.22)
      } finally {
        ctx.restore()
      }
    }

    // The flag sticker, slapped on inside the big print's border, solid
    if (p.caption) {
      const k = seg(t, hero.landAt + 0.12, hero.landAt + 0.3)
      if (k > 0) {
        const at = placeAt(hero, t)
        ctx.save()
        try {
          ctx.globalAlpha = base
          ctx.translate(at.x, at.y)
          ctx.rotate(at.rot)
          flagSticker(ctx, hero.W / 2 - 34, hero.H / 2 - 13, lerp(1.45, 1, out(k)), (14 - 10 * out(k)) * DEG)
        } finally {
          ctx.restore()
        }
      }
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

// The best print's caption strip: the score big in brand green, then "Best
// round" and the day
function drawCaption(ctx, prep, pr, cap, t) {
  const k = seg(t, pr.landAt + 0.02, pr.landAt + 0.26)
  if (k <= 0) return
  const f = sans(prep)
  const left = -pr.W / 2 + 12
  const foot = pr.H / 2
  const save = ctx.globalAlpha
  ctx.globalAlpha = save * k
  const rise = 4 * (1 - out(k))
  big(ctx, prep, cap.score, left, foot - 11 + rise, { px: SCORE_PX, color: COLORS.green })
  const x = left + cap.scoreW + 9
  paint(ctx, cap.label, x, foot - 26 + rise, { px: 13, family: f, weight: 700, color: COLORS.ink })
  if (cap.date) paint(ctx, cap.date, x, foot - 11 + rise, { px: 13, family: f, color: COLORS.ink3 })
  ctx.globalAlpha = save
}

export default photos
