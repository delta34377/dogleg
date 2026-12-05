import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import InviteButton from '../InviteButton'
import SaveSheet, { needsSaveSheet } from './SaveSheet'
import {
  MONTH_NAMES,
  plural,
  formatCount,
} from '../../services/recapService'
import { getDisplayName } from '../../utils/courseNameUtils'
import { parseLocalDate } from '../../utils/dateFormat'
import { buildShortInviteUrl, printedInviteLink } from '../../utils/invite'
import { PRINTED_SITE, SITE_ORIGIN } from '../../utils/siteUrl'
import { trackEvent } from '../../utils/track'
import { shareSafeRecap } from '../../recap/shareSafe'
import { FITS, fitStyle, readFit, sameFit } from './cardFit'

// The v1 year in review (/recap) as a full-screen story: tap the right of
// the screen (or Next) for the next card, the left (or Back) for the one
// before; the arrow keys and Escape work too. Up to six cards of big
// numbers, then a share card: an image drawn on a <canvas> with the year's
// headline stats and the golfer's invite link, shared to the phone's share
// sheet as a file (or saved when the browser can't share files).
//
// Since the year film (v2), this is the fallback: YearRecap shows it when
// the browser can't play the canvas film (recap/film/support.js), and
// FilmView falls back to it when the film engine fails. It is v1 with its
// share defects fixed (SPEC 5.9, build plan O10):
//   - the best card's Dogleg Score chip only for the best round itself; no
//     "Average 18"; the to-par chip only at +9 or better;
//   - a handicap that went up gets no line (no "fresh card" consolation);
//   - the share image: only the numbers shareSafeRecap allows (recap/
//     shareSafe.js, the founder's share-safe rule of 2026-12-04: nothing a
//     private round's day within its month or its course could change, the
//     handicap excepted): rounds, holes, strokes, reactions, the HANDICAP
//     tile in every direction, neutrally, and, when the year's rounds are
//     known, the courses with public rounds, the best round's score (its
//     to-par only when it isn't private, at +9 or better) and the birdies
//     and eagles (from the year's cards, never v1's counts); never a
//     Dogleg Score, badges, weeks in a row, an average or a "Most played"
//     line;
//   - the share sends the image and the golfer's short link, nothing else
//     (no title: some Android apps paste it in as the message's first line);
//     "Invite friends" here sends the link alone too;
//   - one share in flight at a time, and when files can't be shared the
//     image is saved: the press-and-hold SaveSheet on iPhones and in the
//     installed app, a download elsewhere.
//
// The numbers come from get_year_recap (v1 keys), which only ever reads the
// golfer's own year. The story's cards (in the app, where only the golfer
// sees them) show them all; the share image shows only the golfer's own
// numbers that shareSafeRecap lets through: no other golfer's name (their
// biggest fan or playing partner), and no course name at all.

// ---- Small words helpers ------------------------------------------------

// A course's name the way the rest of the app shows it, or null
function placeName(round) {
  if (!round || (!round.course_name && !round.club_name)) return null
  const name = getDisplayName(round)
  return name && name !== 'Unknown Course' ? name : null
}

// "Jul 4"
function shortDate(value) {
  const date = parseLocalDate(value)
  return date ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null
}

// "Balboa Park · Jul 4": where and when, with non-breaking spaces in the
// day and around the dot, so a line never breaks inside the day, and opens
// with the dot only when one word of the place fills the card's line (from
// about 29 letters on its side at 568 wide, 32 upright at 320, 40 at 390;
// a narrow card wrapped "... Golf Resort · Nov" over "22",
// and on its side opened a line with "· Apr 12"; review of the share-safe
// rule, round 6). The card draws the day in a span that never wraps
// (`dayLine`): the place's last word, the dot and the day are one run, and
// when a long word makes that run wider than the card, the card's
// [overflow-wrap:anywhere] (round 7) breaks it anywhere but in the day (a
// 26-letter word split it "Apr 1" over "2"; round 8).
const NBSP = '\u00a0'
const DAY_JOIN = `${NBSP}·${NBSP}`
function placeAndDay(round) {
  const day = shortDate(round?.played_at)
  return [placeName(round), day && day.replace(/\s+/g, NBSP)].filter(Boolean).join(DAY_JOIN)
}

// The best card's line as drawn: a day after the dot ("Jul 4", as
// placeAndDay writes it) in a span that never wraps; any other line as it is
const DAY_TAIL = new RegExp(`${DAY_JOIN}([A-Z][a-z]{2}${NBSP}\\d{1,2})$`)
function dayLine(line) {
  const m = DAY_TAIL.exec(line)
  if (!m) return line
  return (
    <>
      {line.slice(0, m.index + DAY_JOIN.length)}
      <span className="whitespace-nowrap" data-testid="recap-card-day">{m[1]}</span>
    </>
  )
}

// 8 -> "+8", -2 -> "-2", 0 -> "E" (even par)
function vsParLabel(vsPar) {
  if (vsPar === null || vsPar === undefined || !Number.isFinite(Number(vsPar))) return null
  const n = Number(vsPar)
  if (n === 0) return 'E'
  return n > 0 ? `+${n}` : String(n)
}

// To par is shown only at +9 or better (never a number that reads as bad)
const MAX_SHOWN_VS_PAR = 9
function shownVsPar(vsPar) {
  const label = vsParLabel(vsPar)
  return label && Number(vsPar) <= MAX_SHOWN_VS_PAR ? label : null
}

// A handicap index the way golfers write it: 12.3, or +1.2 for a plus
// handicap (stored as -1.2)
function formatIndex(value) {
  const n = Number(value)
  return n < 0 ? `+${Math.abs(n).toFixed(1)}` : n.toFixed(1)
}

// A playing partner: @username for a Dogleg golfer, else the name typed
const partnerLabel = (partner) => (partner?.username ? `@${partner.username}` : partner?.name || null)

// ---- The story ----------------------------------------------------------

// The cards before the share card, from a normalizeRecap() result. Each is
// { key, emoji, eyebrow, big, unit, more, lines, chips, footnote } (`more`:
// a line that finishes the unit's phrase, drawn with it). A card with
// nothing to say is left out, and the copy never makes a bad year sound
// bad: a handicap that went up is stated plainly, with no line under it.
export function buildStoryCards(recap) {
  if (!recap || recap.rounds === 0) return []
  const cards = []
  const year = recap.year

  // 1. How much golf
  const introLines = [`${formatCount(recap.holes)} holes · ${formatCount(recap.strokes)} strokes`]
  const busiest = recap.busiest_month ? recap.rounds_by_month[recap.busiest_month - 1] || 0 : 0
  if (busiest >= 2) introLines.push(`Busiest month: ${MONTH_NAMES[recap.busiest_month - 1]}, with ${busiest} rounds`)
  if (recap.longest_streak_weeks >= 2) introLines.push(`${recap.longest_streak_weeks} weeks in a row with a round`)
  cards.push({
    key: 'intro',
    emoji: '⛳',
    eyebrow: `Your ${year} on Dogleg`,
    big: formatCount(recap.rounds),
    unit: recap.rounds === 1 ? 'round posted' : 'rounds posted',
    lines: introLines,
    footnote: recap.complete ? null : "The year isn't over. Every round you post adds to this.",
  })

  // 2. Where
  if (recap.courses > 0) {
    const goTo = recap.most_played_course
    const goToName = placeName(goTo)
    const lines = []
    if (goToName && goTo.rounds >= 2) {
      lines.push(`Your go-to: ${goToName}`)
      lines.push(`${plural(goTo.rounds, 'round')} there${goTo.best_score ? `, best of ${goTo.best_score}` : ''}`)
    } else if (goToName && recap.courses === 1) {
      lines.push(goToName)
    }
    cards.push({
      key: 'courses',
      emoji: '📍',
      eyebrow: 'Where you played',
      big: formatCount(recap.courses),
      unit: recap.courses === 1 ? 'course' : 'different courses',
      lines,
    })
  }

  // 3. The best of it
  const best = recap.best_round
  const bestDog = recap.best_dogleg_round
  if (best) {
    const chips = []
    const vsPar = shownVsPar(best.vs_par)
    if (vsPar) chips.push(`${vsPar} vs par`)
    // The Dogleg Score chip only when it is this round's own
    if (bestDog && best.id && bestDog.id === best.id) {
      chips.push(`🐶 ${Number(bestDog.dogleg_score).toFixed(1)}/10 best Dogleg Score`)
    }
    // (a year of one round: "Your round", as the film says "My round"
    // and the pictures MY ROUND; review of the share-safe rule, round 4)
    cards.push({
      key: 'best',
      emoji: '🏆',
      eyebrow: recap.rounds === 1 ? 'Your round' : 'Your best round',
      big: String(best.total_score),
      unit: null,
      lines: [placeAndDay(best)].filter(Boolean),
      chips,
    })
  } else if (bestDog) {
    cards.push({
      key: 'best',
      emoji: '🐶',
      eyebrow: 'Your best day',
      big: Number(bestDog.dogleg_score).toFixed(1),
      unit: 'out of 10 on the Dogleg Score',
      lines: [placeAndDay(bestDog)].filter(Boolean),
    })
  }

  // 4. The handicap, in every direction, stated plainly
  const { start, end, change } = recap.handicap
  if (end !== null) {
    let unit
    let line = null
    let emoji = '🎯'
    if (start === null) {
      // Not "your first Dogleg handicap": the big number is the year's
      // end index, so "first" read as the first index being that number
      // (the film's wording, final pass round 5)
      unit = 'your Dogleg handicap'
      line = 'Earned this year. Now watch it drop.'
    } else {
      unit = `handicap index, from ${formatIndex(start)} in January`
      if (change < 0) {
        emoji = '📉'
        line = `Down ${Math.abs(change).toFixed(1)} strokes. That's real progress.`
      } else if (!(change > 0)) {
        line = 'Steady all year.'
      }
      // went up: the number and where it started, nothing more
    }
    cards.push({ key: 'handicap', emoji, eyebrow: 'Handicap index', big: formatIndex(end), unit, lines: line ? [line] : [] })
  }

  // 5. Highlights: birdies (from hole-by-hole rounds) and badges
  const hasHoles = recap.holes_with_scores > 0
  let main = null
  if (hasHoles && recap.birdies > 0) {
    main = { kind: 'birdies', emoji: '🐦', big: recap.birdies, unit: recap.birdies === 1 ? 'birdie' : 'birdies' }
  } else if (hasHoles && recap.eagles > 0) {
    main = { kind: 'eagles', emoji: '🦅', big: recap.eagles, unit: recap.eagles === 1 ? 'eagle' : 'eagles' }
  } else if (hasHoles && recap.pars > 0) {
    main = { kind: 'pars', emoji: '⛳', big: recap.pars, unit: recap.pars === 1 ? 'par' : 'pars' }
  } else if (recap.achievements_count > 0) {
    main = { kind: 'badges', emoji: '🏅', big: recap.achievements_count, unit: recap.achievements_count === 1 ? 'badge earned' : 'badges earned' }
  }
  if (main) {
    const chips = []
    if (main.kind === 'birdies' && recap.eagles > 0) chips.push(`🦅 ${plural(recap.eagles, 'eagle')}`)
    if (recap.aces > 0) chips.push(`🎯 ${plural(recap.aces, 'hole in one', 'holes in one')}`)
    if (main.kind === 'birdies' && recap.most_birdies_in_a_round >= 2) {
      chips.push(`${recap.most_birdies_in_a_round} in one round`)
    }
    if ((main.kind === 'birdies' || main.kind === 'eagles') && recap.pars > 0) chips.push(plural(recap.pars, 'par'))
    const lines = []
    if (main.kind !== 'badges' && recap.achievements_count > 0) {
      lines.push(`Plus ${plural(recap.achievements_count, 'badge')} earned`)
    }
    const badges = recap.achievements.slice(0, 3).map((a) => (a.count > 1 ? `${a.label} ×${a.count}` : a.label))
    cards.push({
      key: 'highlights',
      emoji: main.emoji,
      eyebrow: 'Highlights',
      big: formatCount(main.big),
      unit: main.unit,
      lines,
      chips: [...chips, ...badges],
    })
  }

  // 6. The people
  const received = recap.reactions_received + recap.comments_received
  const cheered = recap.reactions_given + recap.comments_given
  const partner = recap.top_partner
  if (received > 0 || cheered > 0 || partner || recap.golfers_invited > 0) {
    let big
    let unit
    let used = null
    if (recap.reactions_received > 0) {
      big = recap.reactions_received
      unit = recap.reactions_received === 1 ? 'reaction on your rounds' : 'reactions on your rounds'
      used = 'reactions'
    } else if (recap.comments_received > 0) {
      big = recap.comments_received
      unit = recap.comments_received === 1 ? 'comment on your rounds' : 'comments on your rounds'
      used = 'comments'
    } else if (cheered > 0) {
      big = cheered
      unit = cheered === 1 ? 'time you cheered on a friend' : 'times you cheered on friends'
      used = 'cheered'
    } else if (partner) {
      big = partner.rounds
      unit = `${partner.rounds === 1 ? 'round' : 'rounds'} with ${partnerLabel(partner)}`
      used = 'partner'
    } else {
      big = recap.golfers_invited
      unit = recap.golfers_invited === 1 ? 'golfer you brought to Dogleg' : 'golfers you brought to Dogleg'
      used = 'invited'
    }

    // "22 reactions on your rounds / and 6 comments, from 3 golfers": the
    // unit's own second half (`more`), drawn under the unit with the big
    // number, never as the first of the lines (on a phone on its side the
    // lines are a column of their own, and the right one opened with
    // "and 6 comments ...", above the phrase it ends; review of the
    // share-safe rule, round 5)
    const more = used === 'reactions' && recap.comments_received > 0
      ? `and ${plural(recap.comments_received, 'comment')}, from ${plural(recap.fans, 'golfer')}`
      : null
    const lines = []
    if (recap.biggest_fan) {
      // Fans include golfers who only commented, so a year without any
      // reactions names the top commenter: count what they actually did
      const fan = recap.biggest_fan
      const fanReactions = Number(fan.reactions) || 0
      const fanComments = Number(fan.comments) || 0
      const what = fanReactions > 0 ? plural(fanReactions, 'reaction')
        : fanComments > 0 ? plural(fanComments, 'comment') : null
      lines.push(`Biggest fan: @${fan.username}${what ? ` (${what})` : ''}`)
    }
    if (partner && used !== 'partner') lines.push(`Most rounds with ${partnerLabel(partner)} (${partner.rounds})`)
    if (cheered > 0 && used !== 'cheered') lines.push(`You cheered on friends ${plural(cheered, 'time')}`)
    if (recap.golfers_invited > 0 && used !== 'invited') {
      lines.push(`You brought ${plural(recap.golfers_invited, 'golfer')} to Dogleg`)
    }
    cards.push({
      key: 'social',
      emoji: '🙌',
      eyebrow: 'Your golf crew',
      big: formatCount(big),
      unit,
      more,
      lines,
      footnote: cheered === 0 ? 'Your friends post rounds too. A reaction is one tap.' : null,
    })
  }

  return cards
}

// ---- The share image ------------------------------------------------------

const IMG_W = 360 // drawn at 3x: 1080 x 1920, a phone story
const IMG_H = 640
const FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
const font = (weight, size) => `${weight} ${size}px ${FONT_STACK}`

// The picture's numbers always come through shareSafeRecap (recap/
// shareSafe.js, the founder's share-safe rule of 2026-12-04): whatever is
// passed in, a raw v1 recap included, is made share-safe first, so nothing
// a private round's day or course could change reaches the picture (no
// Dogleg Score, badges, weeks in a row, best round's date or course, or
// course count with private rounds' courses), the handicap excepted
const safeOf = (share) => (share && share.shareSafe === true ? share : shareSafeRecap(share))

// The stat tiles, the most brag-worthy first, at most four: the best
// round's score (its to-par only where shareSafeRecap allows it, at +9 or
// better; MY ROUND in a year of one round, as the end card says), the
// handicap (FilmView's tile from the film's reading, false
// when "Your handicap" is off, else v1's own reading), birdies (and
// eagles) when there is at least one birdie, else EAGLES or HOLE IN ONE
// when there is one of those (never a big "0"), and reactions. No
// averages. (The WEEK STREAK, BEST DOGLEG SCORE and BADGES tiles are gone:
// each moves with a private round's day or course. The best round and the
// birdies come only from the year's rounds: shareSafeRecap.)
export function recapShareTiles(share) {
  const s = safeOf(share)
  const tiles = []
  if (s.best) {
    const vsPar = s.best.vsPar === null ? null : shownVsPar(s.best.vsPar)
    tiles.push({ label: s.best.label || 'BEST ROUND', value: String(s.best.score), sub: vsPar ? `${vsPar} vs par` : null })
  }
  // The handicap in every direction, stated plainly
  const { start, end, change } = s.handicap
  if (s.handicapTile === false) {
    // switched off for the share
  } else if (s.handicapTile && typeof s.handicapTile === 'object') {
    tiles.push({ label: s.handicapTile.label || 'HANDICAP', value: s.handicapTile.value, sub: s.handicapTile.sub || null })
  } else if (end !== null) {
    let sub = 'handicap index'
    if (start === null) sub = 'new this year'
    else if (change < 0) sub = `down ${Math.abs(change).toFixed(1)} since Jan`
    else if (change > 0) sub = `from ${formatIndex(start)}`
    else sub = 'steady all year'
    tiles.push({ label: 'HANDICAP', value: formatIndex(end), sub })
  }
  // (eagles: every hole two or more under par, holes in one included, as
  // v1 counts them; aces: how many of those were holes in one)
  const aces = Math.min(Number.isInteger(s.aces) && s.aces > 0 ? s.aces : 0, s.eagles)
  if (s.birdies > 0) {
    // A hole in one is always named, never called an eagle ("+ 1 eagle,
    // 1 hole in one"; review of the share-safe rule, round 2)
    const others = s.eagles - aces
    const sub = [others > 0 ? plural(others, 'eagle') : null, aces > 0 ? plural(aces, 'hole in one', 'holes in one') : null]
      .filter(Boolean).join(', ')
    // (one birdie is "BIRDIE", as the end card and poster say "1 BIRDIE";
    // review of the share-safe rule, round 4)
    tiles.push({ label: s.birdies === 1 ? 'BIRDIE' : 'BIRDIES', value: formatCount(s.birdies), sub: sub ? `+ ${sub}` : null })
  } else if (s.eagles > 0) {
    // No birdie: the tile names what there was (never a big "0" under
    // BIRDIES; review of the share-safe rule, round 1)
    const allAces = aces === s.eagles
    const label = allAces ? (aces === 1 ? 'HOLE IN ONE' : 'HOLES IN ONE') : (s.eagles === 1 ? 'EAGLE' : 'EAGLES')
    const sub = !allAces && aces > 0 ? `incl. ${plural(aces, 'hole in one', 'holes in one')}` : null
    tiles.push({ label, value: formatCount(allAces ? aces : s.eagles), sub })
  }
  if (s.reactions > 0) tiles.push({ label: 'REACTIONS', value: formatCount(s.reactions), sub: 'from friends' })
  return tiles.slice(0, 6)
}

// Where the picture's tiles go: two to a row, an odd last one across the
// whole row (as the film's end card). The rows share the band between the
// line under the big number and the invite link: one row of tiles 170 u
// tall, two rows of 135, more rows shorter, and the block sits in the
// middle of the band, so a picture of one or two numbers is not a row at
// the top over an empty green band (review of the share-safe rule, round
// 0: a single row of 112 u left 186 u of bare green above the link). A
// taller tile has a bigger number. With no tiles at all the band is empty
// and drawRecapImage moves the big number down into it.
export const PICTURE_TILES = Object.freeze({ x: 20, top: 262, bottom: 542, w: 154, gapX: 12, gapY: 10, maxH: 170 })
export function pictureTiles(n) {
  const { x, top, bottom, w, gapX, gapY, maxH } = PICTURE_TILES
  const rows = Math.max(1, Math.ceil(n / 2))
  const h = Math.min(maxH, Math.floor((bottom - top - (rows - 1) * gapY) / rows))
  const block = rows * h + (rows - 1) * gapY
  const y0 = top + Math.floor((bottom - top - block) / 2)
  return Array.from({ length: n }, (_, i) => {
    const wide = i === n - 1 && i % 2 === 0
    return {
      x: wide ? x : x + (i % 2) * (w + gapX),
      y: y0 + Math.floor(i / 2) * (h + gapY),
      w: wide ? 2 * w + gapX : w,
      h,
      valuePx: h >= 150 ? 56 : h >= 120 ? 48 : h >= 100 ? 40 : 30,
    }
  })
}

// Inside a tile: the label, the number and the line under it as one block
// in the tile's middle (as the film's end card), the same block height for
// every tile of a row (the labels and numbers line up across it), so a
// tile with no line under its number isn't a number at the top of an
// empty tile (review of the share-safe rule, round 0). Offsets from the
// block's top, for textBaseline 'top': the label (10 px caps), the number
// (its digits fill about 0.8 of its size), the line (11 px)
export function tileBlock(valuePx, withSub) {
  const value = 18
  const sub = value + Math.round(valuePx * 0.8) + 10
  return { label: 0, value, sub, height: withSub ? sub + 11 : value + Math.round(valuePx * 0.8) }
}

// The logo, or null if it can't load (never waits more than a few seconds)
function loadImage(src, timeoutMs = 3000) {
  return new Promise((resolve) => {
    let timer = null
    let done = false
    const finish = (img) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(img)
    }
    timer = setTimeout(() => finish(null), timeoutMs)
    try {
      const img = new Image()
      img.onload = () => finish(img)
      img.onerror = () => finish(null)
      img.src = src
    } catch {
      finish(null)
    }
  })
}

// Draws the share image and returns the canvas. Throws if this browser
// can't draw (the page then offers the invite link without the image).
// The image prints the short invite link, www.dogleg.io/j/<username>/r:
// people type it in by hand, which would lose a "?ch=recap", and the /r
// keeps the channel in the path (utils/invite.js). `share`: a
// shareSafeRecap (FilmView's, which follows the film's switches and its
// reading of the handicap, or YearRecap's); anything else is made
// share-safe first (safeOf). (FilmView also uses this image as the poster
// when the film's own poster can't be drawn.)
export async function drawRecapImage({ share, recap, username, inviteUrl, scale = 3 }) {
  const safe = safeOf(share || recap)
  const canvas = document.createElement('canvas')
  canvas.width = IMG_W * scale
  canvas.height = IMG_H * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw the share image')
  ctx.scale(scale, scale)

  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r)
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
  }
  // Shrinks the text until it fits
  const fitText = (text, x, y, maxWidth, size, weight = 'bold') => {
    let s = size
    ctx.font = font(weight, s)
    while (s > 10 && ctx.measureText(text).width > maxWidth) {
      s -= 1
      ctx.font = font(weight, s)
    }
    ctx.fillText(text, x, y)
  }

  // Background: the app's greens, a soft light top right, and the year
  // faintly behind everything
  const bg = ctx.createLinearGradient(0, 0, IMG_W, IMG_H)
  bg.addColorStop(0, '#15803d')
  bg.addColorStop(0.55, '#166534')
  bg.addColorStop(1, '#14532d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, IMG_W, IMG_H)
  const glow = ctx.createRadialGradient(300, 70, 10, 300, 70, 280)
  glow.addColorStop(0, 'rgba(255,255,255,0.20)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, IMG_W, IMG_H)

  ctx.save()
  ctx.globalAlpha = 0.07
  ctx.fillStyle = '#ffffff'
  ctx.font = font(900, 150)
  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(String(safe.year), IMG_W + 6, 530)
  ctx.restore()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'

  // Brand
  const logo = await loadImage('/logo-share.png')
  ctx.fillStyle = '#ffffff'
  ctx.font = font('bold', 13)
  if (logo) {
    ctx.drawImage(logo, 20, 20, 28, 28)
    ctx.fillText('dogleg.io', 54, 27)
  } else {
    ctx.fillText('dogleg.io', 20, 27)
  }

  // Title
  ctx.fillStyle = '#bbf7d0'
  ctx.font = font(700, 12)
  ctx.fillText(`MY ${safe.year} ON DOGLEG`, 20, 74)
  ctx.fillStyle = '#ffffff'
  if (username) fitText(`@${username}`, 20, 92, 320, 24, 'bold')

  // Stat tiles (pictureTiles: two to a row, an odd last one across the
  // row, in the middle of the band)
  const tiles = recapShareTiles(safe)
  // With no tiles (no best round, handicap, birdies or reactions to
  // show), the big number and its line move down to the middle of the
  // room between the title and the link, so the picture is not a number
  // at the top over two-thirds of empty green
  const dy = tiles.length ? 0 : 150

  // The big number
  const roundsText = formatCount(safe.rounds)
  ctx.font = font(800, 96)
  ctx.fillText(roundsText, 16, 124 + dy)
  const heroWidth = ctx.measureText(roundsText).width
  ctx.font = font(600, 22)
  ctx.fillText(safe.rounds === 1 ? 'round' : 'rounds', 16 + heroWidth + 10, 190 + dy)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  // (the courses: those with public rounds, only when the year's rounds
  // are known; shareSafeRecap)
  const line = [`${formatCount(safe.holes)} holes`, `${formatCount(safe.strokes)} strokes`]
  if (safe.courses > 0) line.push(plural(safe.courses, 'course'))
  fitText(line.join(' · '), 20, 228 + dy, 320, 14, 500)

  const boxes = pictureTiles(tiles.length)
  // (a row's tiles share one block height: with a line under any number)
  const rowSub = (i) => tiles.slice(i - (i % 2), i - (i % 2) + 2).some((t) => !!t.sub)
  tiles.forEach((tile, i) => {
    const { x, y, w, h, valuePx } = boxes[i]
    const b = tileBlock(valuePx, rowSub(i))
    const top = y + Math.round((h - b.height) / 2)
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    roundRect(x, y, w, h, 14)
    ctx.fill()
    ctx.fillStyle = '#bbf7d0'
    fitText(tile.label, x + 12, top + b.label, w - 24, 10, 700)
    ctx.fillStyle = '#ffffff'
    fitText(tile.value, x + 12, top + b.value, w - 24, valuePx, 800)
    if (tile.sub) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      fitText(tile.sub, x + 12, top + b.sub, w - 24, 11, 500)
    }
  })

  // (No "most played" course: where someone plays most is never in
  // anything shared.)

  // The invite line
  const pillY = IMG_H - 80
  ctx.fillStyle = '#ffffff'
  roundRect(20, pillY, 320, 60, 16)
  ctx.fill()
  ctx.fillStyle = '#166534'
  ctx.font = font(600, 12)
  ctx.fillText(`Play along in ${safe.year + 1}`, 36, pillY + 11)
  ctx.fillStyle = '#14532d'
  const inviteText = (inviteUrl && printedInviteLink(username, 'recap')) || PRINTED_SITE
  fitText(inviteText, 36, pillY + 29, 288, 18, 800)

  return canvas
}

export const canvasToBlob = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be saved'))), 'image/png')
})

// Saves the image with <a download> (desktop and Android browsers; never
// on iPhones or in the installed app, which get the SaveSheet)
function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// navigator.canShare for this exact payload (false when it can't say)
function canShareExactly(payload) {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function' && navigator.canShare(payload) === true
  } catch {
    return false
  }
}

// ---- The page -------------------------------------------------------------

// Every card fits the box between the bars (the screen less 128 px of
// bars; a tap moves on, so a line below the box went unseen, and a button
// cut by its edge looked broken), unless it would be drawn smaller than
// cardFit.js's FIT_FLOOR: then it scrolls, with a cue. Two steps: the
// size classes below lay a card out for the kind of screen, and then the
// story measures the card against the room in its box and, when it is
// still taller, draws the whole card smaller until it fits (cardFit.js, on
// the card's wrapper; a card that fits is drawn as it always was).
// Breakpoints alone left cards past the box at sizes between the ones
// checked (browser tabs, a busy year's Highlights; review of the
// share-safe rule, round 6). Tailwind
// only sees whole class names, so each size's classes are spelled out
// with arbitrary media variants (a `screens` entry would break the app's
// min-[...] and max-[...] variants):
//   - [@media(orientation:landscape)_and_(max-height:500px)]: a phone on
//     its side (the installed app asks for portrait, but a browser tab
//     turns): two columns (review of the share-safe rule, rounds 3 and 4);
//   - ..._and_(min-height:360px)_and_(max-height:500px)] and
//     ..._and_(max-height:359px)]: its sizes, the second a step smaller
//     (568x320: review of the rule, round 5); the two never overlap;
//   - [@media(max-height:700px)] and [@media(max-height:600px)] (and the
//     exclusive [@media(min-height:601px)_and_(max-height:700px)]): short
//     screens, upright (375x667, 360x640, 375x553; round 5).
// Where a short-screen class and a phone-on-its-side class set the same
// thing, the second wins: Tailwind puts arbitrary variants in the order of
// their names ("[@media(max-..." and "[@media(min-..." before
// "[@media(orientation...").
//
// A story card on a phone on its side: the emoji, heading, big number and
// its unit (and `more`) on the left, the lines, chips and note on the
// right, a little smaller (at 844x390 every card was taller than its 262
// px box and each started its lines below it, while a tap moves on: round
// 4), and at 359 px tall or less a step smaller again, its lines in small
// text (at 568x320 a falling index's unit took two lines and ran past the
// box, and so did the crew card's lines: round 5). A card with nothing
// under its number keeps one column. Upright on a screen 600 px tall or
// less, the emoji and big number a step smaller and the lines closer (the
// crew card of a busy year ran 39 px past the box at 375x553).
const cx = (...parts) => parts.join(' ')
function StoryCard({ card }) {
  const lines = card.lines || []
  const chips = card.chips || []
  const rest = lines.length > 0 || chips.length > 0 || !!card.footnote
  // (the first thing in the right-hand column has no space over it)
  const first = lines.length > 0 ? 'lines' : chips.length > 0 ? 'chips' : 'footnote'
  return (
    <div
      className={rest
        ? cx('w-full max-w-sm mx-auto my-auto text-center animate-fade-up',
          '[@media(orientation:landscape)_and_(max-height:500px)]:max-w-2xl [@media(orientation:landscape)_and_(max-height:500px)]:grid [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-2 [@media(orientation:landscape)_and_(max-height:500px)]:items-center [@media(orientation:landscape)_and_(max-height:500px)]:gap-x-8')
        : 'w-full max-w-sm mx-auto my-auto text-center animate-fade-up'}
      data-testid="recap-card"
    >
      <div data-testid="recap-card-head">
        <div
          className={cx('text-5xl mb-4 [@media(max-height:600px)]:text-4xl [@media(max-height:600px)]:mb-2',
            '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:text-3xl [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mb-1',
            '[@media(orientation:landscape)_and_(max-height:359px)]:text-2xl [@media(orientation:landscape)_and_(max-height:359px)]:mb-0')}
          aria-hidden="true"
        >
          {card.emoji}
        </div>
        <p className="text-xs font-semibold uppercase tracking-widest text-green-200">{card.eyebrow}</p>
        <p
          className={cx('mt-3 text-7xl sm:text-8xl font-extrabold leading-none tabular-nums break-words [@media(max-height:600px)]:text-6xl',
            '[@media(orientation:landscape)_and_(max-height:500px)]:text-6xl',
            '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-2',
            '[@media(orientation:landscape)_and_(max-height:359px)]:mt-1')}
          data-testid="recap-card-big"
        >
          {card.big}
        </p>
        {card.unit && (
          <p
            className={cx('mt-3 text-xl font-semibold [overflow-wrap:anywhere] [@media(max-height:600px)]:mt-2',
              '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-2 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:text-lg',
              '[@media(orientation:landscape)_and_(max-height:359px)]:mt-1 [@media(orientation:landscape)_and_(max-height:359px)]:text-base')}
          >
            {card.unit}
          </p>
        )}
        {card.more && (
          <p
            className="mt-3 text-base text-green-50 [overflow-wrap:anywhere] [@media(max-height:600px)]:mt-2 [@media(orientation:landscape)_and_(max-height:500px)]:mt-1"
            data-testid="recap-card-more"
          >
            {card.more}
          </p>
        )}
      </div>
      {rest && (
        <div data-testid="recap-card-rest">
          {lines.map((line, i) => (
            <p
              key={line}
              data-testid="recap-card-part"
              className={i === 0 && first === 'lines'
                ? 'mt-3 text-base text-green-50 [overflow-wrap:anywhere] [@media(max-height:600px)]:mt-2 [@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:359px)]:text-sm'
                : 'mt-3 text-base text-green-50 [overflow-wrap:anywhere] [@media(max-height:600px)]:mt-2 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-2 [@media(orientation:landscape)_and_(max-height:359px)]:mt-1 [@media(orientation:landscape)_and_(max-height:359px)]:text-sm'}
            >
              {card.key === 'best' ? dayLine(line) : line}
            </p>
          ))}
          {chips.length > 0 && (
            <ul
              data-testid="recap-card-part"
              className={first === 'chips'
                ? 'mt-5 flex flex-wrap justify-center gap-2 [@media(max-height:600px)]:mt-4 [@media(orientation:landscape)_and_(max-height:500px)]:mt-0'
                : 'mt-5 flex flex-wrap justify-center gap-2 [@media(max-height:600px)]:mt-4 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-3 [@media(orientation:landscape)_and_(max-height:359px)]:mt-2'}
            >
              {chips.map((chip) => (
                <li key={chip} className="px-3 py-1.5 rounded-full bg-white/15 text-sm font-medium [overflow-wrap:anywhere]">{chip}</li>
              ))}
            </ul>
          )}
          {card.footnote && (
            <p
              data-testid="recap-card-part"
              className={first === 'footnote'
                ? 'mt-6 text-sm text-green-200 [overflow-wrap:anywhere] [@media(max-height:600px)]:mt-4 [@media(orientation:landscape)_and_(max-height:500px)]:mt-0'
                : 'mt-6 text-sm text-green-200 [overflow-wrap:anywhere] [@media(max-height:600px)]:mt-4 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-3 [@media(orientation:landscape)_and_(max-height:359px)]:mt-2'}
            >
              {card.footnote}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// The share picture's numbers (shareSafeRecap, recap/shareSafe.js):
// shareOptionsRef (FilmView, whenever the film fell back, on a phone that
// can play it) holds the one that follows the film: the golfer's switches
// (no HANDICAP tile after "Your handicap" was switched off), the film's
// reading of the handicap, the courses with public rounds and the shared
// best round (pickShareHero: a tie goes to the latest public round) with
// its to-par only when it isn't private. `share` (YearRecap, on a phone
// that can't play the film) is the simpler version's own, from the year's
// rounds when it has them. Without either, v1's numbers made share-safe.
export default function StoryFallback({ recap, year, username, onClose, shareOptionsRef = null, share = null }) {
  const [index, setIndex] = useState(0)
  const [image, setImage] = useState({ status: 'idle', preview: null, blob: null })
  const [sharing, setSharing] = useState(false)
  const [shareNote, setShareNote] = useState('')
  const [sheetUrl, setSheetUrl] = useState(null)
  const frameRef = useRef(null)
  const stageRef = useRef(null)
  const fitRef = useRef(null)
  const cueRef = useRef(null)
  const [fit, setFit] = useState(FITS)
  const [atEnd, setAtEnd] = useState(false)
  const mountedRef = useRef(true)
  const finishedRef = useRef(false)
  const sharingRef = useRef(false)

  const storyYear = recap?.year ?? year
  // The link the share text carries (and the image prints in short form)
  const inviteUrl = buildShortInviteUrl(username, 'recap')
  const link = inviteUrl || SITE_ORIGIN

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const cards = useMemo(() => buildStoryCards(recap), [recap])
  // the story cards, then the share card
  const total = cards.length + 1
  const onShareCard = index === total - 1

  useEffect(() => {
    frameRef.current?.focus()
  }, [])

  // The card against the room in its box (cardFit.js): each card measured
  // before it is painted, and again whenever the box or the card changes
  // size (the screen turns or is resized, a note under Share). The room is
  // the box's with the cue's row under it given back, so a card fits the
  // same whether or not the card before it scrolled
  const measureFit = useCallback(() => {
    const next = readFit(stageRef.current, fitRef.current, { reserved: cueRef.current?.offsetHeight || 0 })
    setFit((prev) => (sameFit(prev, next) ? prev : next))
  }, [])
  // (a new card starts at its top)
  useLayoutEffect(() => {
    if (stageRef.current) stageRef.current.scrollTop = 0
    measureFit()
  }, [measureFit, index])
  useLayoutEffect(() => {
    const stage = stageRef.current
    const wrapper = fitRef.current
    let observer = null
    if (typeof ResizeObserver === 'function' && stage && wrapper) {
      observer = new ResizeObserver(() => measureFit())
      observer.observe(stage)
      observer.observe(wrapper)
    }
    window.addEventListener('resize', measureFit)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measureFit)
    }
  }, [measureFit])
  // Only a card too tall even at the floor scrolls: its cue goes once the
  // stage is scrolled to its end, read on a scroll and whenever the card or
  // its fit changes (a box with no layout, as in tests, is never at its end)
  const readEnd = useCallback(() => {
    const stage = stageRef.current
    const end = !!stage && stage.scrollHeight > 0 && stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 4
    setAtEnd((prev) => (prev === end ? prev : end))
  }, [])
  useLayoutEffect(() => {
    if (fit.scrolls) readEnd()
    else setAtEnd(false)
  }, [fit, index, readEnd])

  // Draw the share image as soon as the numbers arrive, so it's ready by
  // the last card: a small one for the preview, the full size for sharing
  useEffect(() => {
    let cancelled = false
    setImage({ status: 'drawing', preview: null, blob: null })
    const picture = shareOptionsRef?.current || share || shareSafeRecap(recap)
    ;(async () => {
      try {
        const small = await drawRecapImage({ share: picture, username, inviteUrl, scale: 1.5 })
        const preview = small.toDataURL('image/png')
        const full = await drawRecapImage({ share: picture, username, inviteUrl, scale: 3 })
        const blob = await canvasToBlob(full)
        if (!cancelled) setImage({ status: 'ready', preview, blob })
      } catch (error) {
        console.error('Could not draw the year in review image:', error)
        if (!cancelled) setImage({ status: 'error', preview: null, blob: null })
      }
    })()
    return () => { cancelled = true }
  }, [recap, share, username, inviteUrl, shareOptionsRef])

  // The exact payload the share sheet gets: the image and the link. Nothing
  // else is ever added.
  const fileName = `dogleg-${storyYear}-year-in-review.png`
  const payload = useMemo(() => (image.blob
    ? { files: [new File([image.blob], fileName, { type: 'image/png' })], text: link }
    : null), [image.blob, fileName, link])

  const next = useCallback(() => setIndex((i) => Math.min(i + 1, total - 1)), [total])
  const back = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), [])

  useEffect(() => {
    const onKeyDown = (event) => {
      // (not while typing, e.g. in the invite link box, nor under the save sheet)
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || '')) return
      if (sheetUrl) return
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowRight') next()
      else if (event.key === 'ArrowLeft') back()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, next, back, sheetUrl])

  useEffect(() => {
    if (onShareCard && !finishedRef.current) {
      finishedRef.current = true
      trackEvent('recap_finish', { year: storyYear })
    }
  }, [onShareCard, storyYear])

  useEffect(() => () => {
    if (sheetUrl) URL.revokeObjectURL(sheetUrl)
  }, [sheetUrl])

  // Tapping the story: the left third goes back, the rest goes on
  const handleTap = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width > 0 && event.clientX - rect.left < rect.width * 0.3) back()
    else next()
  }

  // Can't share the file: the press-and-hold sheet on iPhones and in the
  // installed app, a download elsewhere
  const saveImage = (note) => {
    if (!image.blob) return
    try {
      if (needsSaveSheet()) {
        setSheetUrl(URL.createObjectURL(image.blob))
        trackEvent('recap_share', { year: storyYear, method: 'save_sheet' })
        return
      }
      downloadBlob(image.blob, fileName)
      trackEvent('recap_share', { year: storyYear, method: 'download' })
      setShareNote(note)
    } catch (error) {
      console.error('Could not save the year in review image:', error)
      setShareNote("Couldn't save the image on this device.")
    }
  }

  const shareImage = () => {
    // One share at a time (iOS rejects a second one while the sheet is open)
    if (!payload || sharingRef.current) return
    sharingRef.current = true
    let attempt = null
    try {
      // navigator.share first, while the tap still counts as the user's
      if (canShareExactly(payload)) attempt = navigator.share(payload)
    } catch (error) {
      attempt = Promise.reject(error)
    }
    setSharing(true)
    setShareNote('')
    const done = () => {
      sharingRef.current = false
      if (mountedRef.current) setSharing(false)
    }
    if (!attempt) {
      saveImage('Saved. Post it anywhere and tag your golf buddies.')
      done()
      return
    }
    Promise.resolve(attempt)
      .then(() => trackEvent('recap_share', { year: storyYear, method: 'poster' }))
      .catch((error) => {
        // Closing the share sheet without picking an app: they changed their mind
        if (error?.name !== 'AbortError' && mountedRef.current) {
          console.error('Sharing the year in review failed:', error)
          saveImage('Saved the image instead. Post it anywhere you like.')
        }
      })
      .finally(done)
  }

  let body
  if (onShareCard) {
    body = (
      // Every part of it in the box at every phone size (see StoryCard's
      // note on the variants):
      //  - a phone on its side, 500 px tall or less: the preview on the
      //    left, the words and buttons on the right, so Share is in view
      //    without a scroll (at 844x390 it started below the box; review
      //    of the share-safe rule, round 3), and "Bring your golf buddies"
      //    beside its Invite friends button, the preview a step smaller,
      //    and 359 px tall or less (568x320) without "That's a wrap" (at
      //    740x360 Invite friends was cut by the box's edge, and the
      //    preview ran past it; at 568x320 the invite was below it);
      //  - upright, 700 px tall or less: a smaller preview and less space
      //    (Invite friends was cut in half at 375x667 and below the box at
      //    360x640), and 600 px or less a smaller one still, without
      //    "That's a wrap" (Share fits at 375x553 since round 2, Invite
      //    friends now too). Review of the rule, round 5.
      <div
        className={cx('w-full max-w-sm mx-auto my-auto text-center animate-fade-up',
          '[@media(orientation:landscape)_and_(max-height:500px)]:max-w-2xl [@media(orientation:landscape)_and_(max-height:500px)]:grid [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-[auto_minmax(0,1fr)] [@media(orientation:landscape)_and_(max-height:500px)]:grid-rows-[repeat(5,auto)_1fr] [@media(orientation:landscape)_and_(max-height:500px)]:gap-x-8')}
        data-testid="recap-card"
      >
        <p
          className={cx('text-xs font-semibold uppercase tracking-widest text-green-200 [@media(max-height:600px)]:hidden',
            '[@media(orientation:landscape)_and_(max-height:500px)]:col-start-2 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:block')}
          data-testid="recap-wrap-eyebrow"
        >
          That's a wrap
        </p>
        <h2
          className={cx('mt-2 text-2xl font-bold [@media(max-height:600px)]:mt-0',
            '[@media(orientation:landscape)_and_(max-height:500px)]:col-start-2 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-2')}
        >
          Share your {storyYear}
        </h2>
        <div
          className={cx('mt-4 mx-auto w-40 sm:w-48 [@media(min-height:601px)_and_(max-height:700px)]:w-32 [@media(max-height:600px)]:w-24 [@media(max-height:600px)]:mt-3',
            'aspect-[9/16] rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/25 bg-green-900/50 flex items-center justify-center',
            '[@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:500px)]:col-start-1 [@media(orientation:landscape)_and_(max-height:500px)]:row-start-1 [@media(orientation:landscape)_and_(max-height:500px)]:row-span-6 [@media(orientation:landscape)_and_(max-height:500px)]:self-start',
            '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:w-28')}
          data-testid="recap-preview"
        >
          {image.preview ? (
            <img src={image.preview} alt={`Your ${storyYear} on Dogleg, ready to share`} className="w-full h-full object-cover" />
          ) : image.status === 'error' ? (
            <p className="px-3 text-sm text-green-100">Preview unavailable</p>
          ) : (
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white" aria-label="Drawing your image" />
          )}
        </div>
        <button
          type="button"
          onClick={shareImage}
          disabled={!image.blob}
          aria-disabled={sharing ? 'true' : undefined}
          className={cx('mt-5 w-full py-3 rounded-xl bg-white text-green-800 font-semibold hover:bg-green-50 disabled:opacity-60 [@media(min-height:601px)_and_(max-height:700px)]:mt-4 [@media(max-height:600px)]:mt-3',
            '[@media(orientation:landscape)_and_(max-height:500px)]:col-start-2 [@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-3 [@media(orientation:landscape)_and_(max-height:359px)]:mt-2')}
        >
          {sharing ? 'Sharing…' : 'Share'}
        </button>
        <p
          className="mt-2 text-xs text-green-200 [@media(orientation:landscape)_and_(max-height:500px)]:col-start-2 [@media(orientation:landscape)_and_(max-height:359px)]:mt-1"
          aria-live="polite"
        >
          {shareNote || 'Post it to your story or send it to the group chat.'}
        </p>
        <div
          className={cx('[@media(orientation:landscape)_and_(max-height:500px)]:col-start-2 [@media(orientation:landscape)_and_(max-height:500px)]:flex [@media(orientation:landscape)_and_(max-height:500px)]:items-center [@media(orientation:landscape)_and_(max-height:500px)]:gap-4 [@media(orientation:landscape)_and_(max-height:500px)]:text-left',
            '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]:mt-3 [@media(orientation:landscape)_and_(max-height:359px)]:mt-2')}
          data-testid="recap-invite"
        >
          <p className="mt-6 text-sm text-green-50 [@media(min-height:601px)_and_(max-height:700px)]:mt-4 [@media(max-height:600px)]:mt-3 [@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0">
            Bring your golf buddies into {storyYear + 1}.
          </p>
          <InviteButton
            variant="secondary"
            className="mt-2 [@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:500px)]:w-48 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0"
            label="Invite friends"
            channel="recap"
            onShared={(method) => trackEvent('recap_invite', { year: storyYear, method })}
          />
        </div>
      </div>
    )
  } else {
    body = <StoryCard key={cards[index].key} card={cards[index]} />
  }

  return (
    // A page drawn over the app shell, not a pop-up: no aria-modal, which
    // the hidden Feed would take for one of its own pop-ups and close
    <section
      ref={frameRef}
      tabIndex={-1}
      aria-label={`Your ${year} on Dogleg`}
      className="fixed inset-0 z-[70] flex flex-col bg-gradient-to-b from-green-700 via-green-800 to-green-900 text-white outline-none"
    >
      {/* Progress and close */}
      <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-white' : 'bg-white/30'}`} />
          ))}
        </div>
        <div className="flex items-center justify-between mt-2">
          <span className="text-sm font-semibold text-green-100">
            <span className="sr-only">{`Card ${index + 1} of ${total}`}</span>
            dogleg.io
          </span>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-2xl leading-none text-green-100 hover:text-white"
            aria-label="Close"
          >
            ×
          </button>
        </div>
      </div>

      {/* The card. Tapping anywhere on a story card moves through the story.
          The card is centred by its wrapper's own auto margins (my-auto),
          not by the box: a card taller than the box then starts at its top
          and scrolls, where centring pushed its heading above the top edge,
          out of reach (the last card at 375x553; review of the share-safe
          rule, round 1). On a screen 700 px tall or less, 8 px over and
          under it rather than 16 (round 5). The wrapper draws a card
          that is taller than the room smaller, so it fits (cardFit.js;
          round 6), and only below the floor does it scroll. Its long words
          (a typed partner's name, a 20-letter username) wrap rather than
          run past the screen's side (round 7). */}
      <div
        ref={stageRef}
        className={`flex-1 min-h-0 overflow-y-auto flex flex-col px-6 py-4 [@media(max-height:700px)]:py-2 ${onShareCard ? '' : 'cursor-pointer select-none'}`}
        onClick={onShareCard ? undefined : handleTap}
        onScroll={fit.scrolls ? readEnd : undefined}
        data-testid="recap-stage"
      >
        <div
          ref={fitRef}
          className="w-full my-auto flex flex-col"
          style={fitStyle(fit)}
          data-testid="recap-fit"
          data-fit-scale={fit.scale}
        >
          {body}
        </div>
      </div>
      {/* "Scroll for more", for a card that scrolls: in a row of its own
          under the box, never over the card (sticky over the card's foot,
          it covered "Post it to your story ..." and the Share button's
          label at 568x212; review of the share-safe rule, round 7). The
          row stays while the card scrolls, so the box doesn't grow back
          when the cue goes at the card's end. */}
      {fit.scrolls && (
        <div ref={cueRef} className="h-8 shrink-0 flex items-center justify-center pointer-events-none" data-testid="recap-scroll-row">
          {!atEnd && (
            <span className="px-3 py-1 rounded-full bg-green-950/90 shadow-lg ring-1 ring-white/20 text-xs font-semibold text-white" data-testid="recap-scroll-cue">
              Scroll for more ↓
            </span>
          )}
        </div>
      )}

      {/* Back / Next, for keyboards and anyone who doesn't think to tap */}
      <div className="flex items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="recap-bar">
        <button
          type="button"
          onClick={back}
          disabled={index === 0}
          className="px-4 py-2 min-h-[44px] rounded-lg text-sm font-medium text-green-100 hover:text-white disabled:invisible"
        >
          ‹ Back
        </button>
        {index === 0 && <span className="text-xs text-green-200">Tap to keep going</span>}
        {/* (Watch again sits in the bar, next to Done, as on the film's end
            screen: at the foot of the last card it started below the box
            on a phone on its side and on short phones, out of sight until
            a scroll; review of the share-safe rule, round 4) */}
        {onShareCard && cards.length > 0 && (
          <button
            type="button"
            onClick={() => setIndex(0)}
            className="px-3 py-2 min-h-[44px] text-sm font-medium text-green-100 underline underline-offset-4 hover:text-white"
          >
            Watch again
          </button>
        )}
        {onShareCard ? (
          <button type="button" onClick={onClose} className="px-4 py-2 min-h-[44px] rounded-lg text-sm font-semibold bg-white/15 hover:bg-white/25">
            Done
          </button>
        ) : (
          <button type="button" onClick={next} className="px-4 py-2 min-h-[44px] rounded-lg text-sm font-semibold bg-white/15 hover:bg-white/25">
            Next ›
          </button>
        )}
      </div>

      {sheetUrl && (
        <SaveSheet
          posterUrl={sheetUrl}
          alt={`Your ${storyYear} on Dogleg`}
          onClose={() => setSheetUrl(null)}
        />
      )}
    </section>
  )
}
