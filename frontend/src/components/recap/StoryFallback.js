import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
//   - the share image: the HANDICAP tile in every direction, neutrally; the
//     best round's to-par only at +9 or better; no AVERAGE 18 tile; no
//     "Most played" line (never in anything shared);
//   - the share sends the image and the golfer's short link, nothing else
//     (no title: some Android apps paste it in as the message's first line);
//     "Invite friends" here sends the link alone too;
//   - one share in flight at a time, and when files can't be shared the
//     image is saved: the press-and-hold SaveSheet on iPhones and in the
//     installed app, a download elsewhere.
//
// The numbers come from get_year_recap (v1 keys), which only ever reads the
// golfer's own year. The share image shows only the golfer's own numbers:
// no other golfer's name (their biggest fan or playing partner), and no
// course name at all.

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
// { key, emoji, eyebrow, big, unit, lines, chips, footnote }. A card with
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
    cards.push({
      key: 'best',
      emoji: '🏆',
      eyebrow: 'Your best round',
      big: String(best.total_score),
      unit: null,
      lines: [[placeName(best), shortDate(best.played_at)].filter(Boolean).join(' · ')].filter(Boolean),
      chips,
    })
  } else if (bestDog) {
    cards.push({
      key: 'best',
      emoji: '🐶',
      eyebrow: 'Your best day',
      big: Number(bestDog.dogleg_score).toFixed(1),
      unit: 'out of 10 on the Dogleg Score',
      lines: [[placeName(bestDog), shortDate(bestDog.played_at)].filter(Boolean).join(' · ')].filter(Boolean),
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

    const lines = []
    if (used === 'reactions' && recap.comments_received > 0) {
      lines.push(`and ${plural(recap.comments_received, 'comment')}, from ${plural(recap.fans, 'golfer')}`)
    }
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

// Up to six stat tiles for the image, the most brag-worthy first. No
// averages, and to par only at +9 or better.
// handicap: left out (undefined) for v1's own HANDICAP tile; false to leave
// the tile out (the film's "Your handicap" switch is off); or a ready tile
// { label, value, sub } (FilmView's poster fallback says what the film says)
// vsPar false (FilmView, when this picture stands in for the film's poster
// and the film's best round is private): the best round's score only, as
// the shared film shows a private best round
// streak false (FilmView, whenever this picture stands in for the film's
// picture): no WEEK STREAK tile. get_year_recap counts private rounds in
// the streak, so with the other numbers fixed it moved with a private
// round's week (public rounds on May 4, 11 and 25 read 4 with a private
// one on May 18, 2 with it on May 29), which the film's picture never
// tells. v1's own picture (YearRecap, on a phone that can't play the
// film) keeps the tile
// dogleg false (FilmView, whenever this picture stands in for the film's
// picture and the year's best Dogleg Score is a private round's,
// `standInDogleg`): no BEST DOGLEG SCORE tile, as the film never shows a
// private round's Dogleg Score (audience.js). That number moves with the
// round's day (its baseline is the rounds before it) and its course (rating
// and slope)
export function recapShareTiles(recap, { handicap, vsPar: withVsPar = true, streak = true, dogleg = true } = {}) {
  const tiles = []
  if (recap.best_round) {
    const vsPar = withVsPar === false ? null : shownVsPar(recap.best_round.vs_par)
    tiles.push({ label: 'BEST ROUND', value: String(recap.best_round.total_score), sub: vsPar ? `${vsPar} vs par` : null })
  }
  // The handicap in every direction, stated plainly
  const { start, end, change } = recap.handicap
  if (handicap === false) {
    // switched off for the share
  } else if (handicap && typeof handicap === 'object') {
    tiles.push({ label: handicap.label || 'HANDICAP', value: handicap.value, sub: handicap.sub || null })
  } else if (end !== null) {
    let sub = 'handicap index'
    if (start === null) sub = 'new this year'
    else if (change < 0) sub = `down ${Math.abs(change).toFixed(1)} since Jan`
    else if (change > 0) sub = `from ${formatIndex(start)}`
    else sub = 'steady all year'
    tiles.push({ label: 'HANDICAP', value: formatIndex(end), sub })
  }
  if (recap.holes_with_scores > 0) {
    tiles.push({ label: 'BIRDIES', value: formatCount(recap.birdies), sub: recap.eagles > 0 ? `+ ${plural(recap.eagles, 'eagle')}` : null })
  }
  if (recap.best_dogleg_round && dogleg !== false) {
    tiles.push({ label: 'BEST DOGLEG SCORE', value: `${Number(recap.best_dogleg_round.dogleg_score).toFixed(1)}`, sub: 'out of 10' })
  }
  if (recap.reactions_received > 0) tiles.push({ label: 'REACTIONS', value: formatCount(recap.reactions_received), sub: 'from friends' })
  if (recap.achievements_count > 0) tiles.push({ label: 'BADGES', value: formatCount(recap.achievements_count), sub: 'earned' })
  if (streak !== false && recap.longest_streak_weeks >= 2) tiles.push({ label: 'WEEK STREAK', value: String(recap.longest_streak_weeks), sub: 'weeks in a row' })
  return tiles.slice(0, 6)
}

// The `dogleg` option for a picture that stands in for the film's: the
// BEST DOGLEG SCORE tile only when that round is public
export const standInDogleg = (recap) => recap?.best_dogleg_round?.is_private !== true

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
// keeps the channel in the path (utils/invite.js). (FilmView also uses this
// image as the poster when the film's own poster can't be drawn, passing
// `handicap` so the image follows the "Your handicap" switch and says what
// the film says, `streak: false` and `dogleg`; see recapShareTiles.)
export async function drawRecapImage({ recap, username, inviteUrl, scale = 3, handicap, vsPar = true, streak = true, dogleg = true }) {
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
  ctx.fillText(String(recap.year), IMG_W + 6, 530)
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
  ctx.fillText(`MY ${recap.year} ON DOGLEG`, 20, 74)
  ctx.fillStyle = '#ffffff'
  if (username) fitText(`@${username}`, 20, 92, 320, 24, 'bold')

  // The big number
  const roundsText = formatCount(recap.rounds)
  ctx.font = font(800, 96)
  ctx.fillText(roundsText, 16, 124)
  const heroWidth = ctx.measureText(roundsText).width
  ctx.font = font(600, 22)
  ctx.fillText(recap.rounds === 1 ? 'round' : 'rounds', 16 + heroWidth + 10, 190)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  fitText(`${formatCount(recap.holes)} holes · ${formatCount(recap.strokes)} strokes · ${plural(recap.courses, 'course')}`,
    20, 228, 320, 14, 500)

  // Stat tiles, two to a row; an odd last one in the middle of its row
  // (review round 5: with the WEEK STREAK tile left out, five tiles left
  // BADGES alone on the left of the third row)
  const tiles = recapShareTiles(recap, { handicap, vsPar, streak, dogleg })
  const tileW = 154
  const tileH = 78
  const gap = 12
  const tilesTop = 262
  tiles.forEach((tile, i) => {
    const lone = i === tiles.length - 1 && i % 2 === 0
    const x = lone ? 20 + (tileW + gap) / 2 : 20 + (i % 2) * (tileW + gap)
    const y = tilesTop + Math.floor(i / 2) * (tileH + 10)
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    roundRect(x, y, tileW, tileH, 14)
    ctx.fill()
    ctx.fillStyle = '#bbf7d0'
    fitText(tile.label, x + 12, y + 11, tileW - 24, 10, 700)
    ctx.fillStyle = '#ffffff'
    fitText(tile.value, x + 12, y + 26, tileW - 24, 30, 800)
    if (tile.sub) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      fitText(tile.sub, x + 12, y + 58, tileW - 24, 11, 500)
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
  ctx.fillText(`Play along in ${recap.year + 1}`, 36, pillY + 11)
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

function StoryCard({ card }) {
  return (
    <div className="w-full max-w-sm mx-auto text-center animate-fade-up">
      <div className="text-5xl mb-4" aria-hidden="true">{card.emoji}</div>
      <p className="text-xs font-semibold uppercase tracking-widest text-green-200">{card.eyebrow}</p>
      <p className="mt-3 text-7xl sm:text-8xl font-extrabold leading-none tabular-nums break-words">{card.big}</p>
      {card.unit && <p className="mt-3 text-xl font-semibold">{card.unit}</p>}
      {(card.lines || []).map((line) => (
        <p key={line} className="mt-3 text-base text-green-50">{line}</p>
      ))}
      {card.chips?.length > 0 && (
        <ul className="mt-5 flex flex-wrap justify-center gap-2">
          {card.chips.map((chip) => (
            <li key={chip} className="px-3 py-1.5 rounded-full bg-white/15 text-sm font-medium">{chip}</li>
          ))}
        </ul>
      )}
      {card.footnote && <p className="mt-6 text-sm text-green-200">{card.footnote}</p>}
    </div>
  )
}

// shareOptionsRef (FilmView, whenever the film fell back, on a phone that
// can play it): { handicap, vsPar, streak, dogleg } for the share picture,
// so it keeps the golfer's switches (no HANDICAP tile after "Your handicap"
// was switched off), a private best round's score without its to-par, no
// WEEK STREAK tile and no private round's BEST DOGLEG SCORE (it stands in
// for the film's picture). Only a phone that
// can't play the film (YearRecap, no ref) gets v1's own picture
export default function StoryFallback({ recap, year, username, onClose, shareOptionsRef = null }) {
  const [index, setIndex] = useState(0)
  const [image, setImage] = useState({ status: 'idle', preview: null, blob: null })
  const [sharing, setSharing] = useState(false)
  const [shareNote, setShareNote] = useState('')
  const [sheetUrl, setSheetUrl] = useState(null)
  const frameRef = useRef(null)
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

  // Draw the share image as soon as the numbers arrive, so it's ready by
  // the last card: a small one for the preview, the full size for sharing
  useEffect(() => {
    let cancelled = false
    setImage({ status: 'drawing', preview: null, blob: null })
    // (FilmView's story is a stand-in for the film's picture: no WEEK
    // STREAK unless asked for, and no private round's BEST DOGLEG SCORE,
    // even before FilmView has said more)
    const shareOptions = shareOptionsRef ? shareOptionsRef.current || {} : null
    const options = shareOptions
      ? {
        handicap: shareOptions.handicap,
        vsPar: shareOptions.vsPar !== false,
        streak: shareOptions.streak === true,
        dogleg: shareOptions.dogleg === undefined ? standInDogleg(recap) : shareOptions.dogleg !== false,
      }
      : {}
    ;(async () => {
      try {
        const small = await drawRecapImage({ recap, username, inviteUrl, scale: 1.5, ...options })
        const preview = small.toDataURL('image/png')
        const full = await drawRecapImage({ recap, username, inviteUrl, scale: 3, ...options })
        const blob = await canvasToBlob(full)
        if (!cancelled) setImage({ status: 'ready', preview, blob })
      } catch (error) {
        console.error('Could not draw the year in review image:', error)
        if (!cancelled) setImage({ status: 'error', preview: null, blob: null })
      }
    })()
    return () => { cancelled = true }
  }, [recap, username, inviteUrl, shareOptionsRef])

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
      <div className="w-full max-w-sm mx-auto text-center animate-fade-up">
        <p className="text-xs font-semibold uppercase tracking-widest text-green-200">That's a wrap</p>
        <h2 className="mt-2 text-2xl font-bold">Share your {storyYear}</h2>
        <div className="mt-4 mx-auto w-40 sm:w-48 aspect-[9/16] rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/25 bg-green-900/50 flex items-center justify-center">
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
          className="mt-5 w-full py-3 rounded-xl bg-white text-green-800 font-semibold hover:bg-green-50 disabled:opacity-60"
        >
          {sharing ? 'Sharing…' : 'Share'}
        </button>
        <p className="mt-2 text-xs text-green-200" aria-live="polite">
          {shareNote || 'Post it to your story or send it to the group chat.'}
        </p>
        <p className="mt-6 text-sm text-green-50">Bring your golf buddies into {storyYear + 1}.</p>
        <InviteButton
          variant="secondary"
          className="mt-2"
          label="Invite friends"
          channel="recap"
          onShared={(method) => trackEvent('recap_invite', { year: storyYear, method })}
        />
        <button type="button" onClick={() => setIndex(0)} className="mt-4 text-sm font-medium text-green-100 underline underline-offset-4 hover:text-white">
          Watch again
        </button>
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

      {/* The card. Tapping anywhere on a story card moves through the story. */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto flex items-center justify-center px-6 py-4 ${onShareCard ? '' : 'cursor-pointer select-none'}`}
        onClick={onShareCard ? undefined : handleTap}
        data-testid="recap-stage"
      >
        {body}
      </div>

      {/* Back / Next, for keyboards and anyone who doesn't think to tap */}
      <div className="flex items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={back}
          disabled={index === 0}
          className="px-4 py-2 min-h-[44px] rounded-lg text-sm font-medium text-green-100 hover:text-white disabled:invisible"
        >
          ‹ Back
        </button>
        {index === 0 && <span className="text-xs text-green-200">Tap to keep going</span>}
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
