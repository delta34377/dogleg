import { calculateVsPar, cardFor } from './roundHelpers'

// The picture of a round that golfers share (a 4:5 card: photo or green
// background, the score, vs par, the Dogleg Score, the top badge and the
// scorecard). Drawn on the phone or computer itself, never uploaded or kept
// by Dogleg. Two screens show it:
//  - the post-round screen (RoundShareHero.js), right after Save Round, so
//    the golfer sees it at once and can send it with one tap
//  - the Share card (ShareModal.js) on any round
//
// Sharing sends the picture and the round's link, and nothing else: no
// title, no sentence written for the golfer (the founder's rule).
//
// The picture prints the golfer's username and nothing about anyone else:
// never the names of the people they played with.

// Fonts used on the picture
const FONT = '-apple-system, BlinkMacSystemFont, sans-serif'

// Utility function to intelligently display course/club names
export const getDisplayName = (round) => {
  let courseName = round.course_name
  let clubName = round.club_name

  const toProperCase = (str) => {
    if (!str) return str
    if (str === str.toUpperCase() && str.length > 2) {
      return str.toLowerCase().split(' ').map((word, index) => {
        if (index > 0 && ['of', 'at', 'the'].includes(word)) return word
        return word.charAt(0).toUpperCase() + word.slice(1)
      }).join(' ')
    }
    return str
  }

  courseName = toProperCase(courseName)
  clubName = toProperCase(clubName)

  if (!courseName || courseName === 'Unknown Course' || courseName === 'Course Name N/A') {
    return clubName || 'Unknown Course'
  }

  if (!clubName) return courseName

  const singleWordsThatNeedCourse = [
    'Old', 'New', 'North', 'South', 'East', 'West',
    'Championship', 'Palmer', 'Club', 'Woodfield',
    'Executive', 'Blue', 'Red', 'Gold', 'Silver'
  ]

  if (singleWordsThatNeedCourse.includes(courseName)) {
    courseName = courseName + ' Course'
  }

  const cleanCourse = courseName.toLowerCase()
    .replace(/golf|club|country|cc|course|resort|links/gi, '')
    .replace(/[^a-z0-9]/g, ' ')
    .trim()

  const cleanClub = clubName.toLowerCase()
    .replace(/golf|club|country|cc|course|resort|links/gi, '')
    .replace(/[^a-z0-9]/g, ' ')
    .trim()

  const courseWords = cleanCourse.split(' ').filter(w => w.length > 2)
  const clubWords = cleanClub.split(' ').filter(w => w.length > 2)

  if (courseWords.length > 0) {
    const matchingWords = courseWords.filter(word =>
      clubWords.some(clubWord => clubWord.includes(word) || word.includes(clubWord))
    )

    if (matchingWords.length / courseWords.length >= 0.7) {
      return clubName
    }
  }

  return `${courseName} @ ${clubName}`
}

// An image, or null if it fails or hasn't loaded in time (the picture then
// uses its fallback: the green background, or the text header). A photo
// that never answers must not hold up the whole picture.
function loadImage(src, { crossOrigin = null, timeoutMs }) {
  return new Promise((resolve) => {
    let settled = false
    const img = new Image()
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      img.onload = null
      img.onerror = null
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    if (crossOrigin) img.crossOrigin = crossOrigin
    img.onload = () => finish(img)
    img.onerror = () => finish(null)
    img.src = src
  })
}

// Helper to shrink text to fit width
const drawTextToFit = (ctx, text, x, y, maxWidth, initialFontSize) => {
  let fontSize = initialFontSize
  ctx.font = `bold ${fontSize}px ${FONT}`

  while (ctx.measureText(text).width > maxWidth && fontSize > 10) {
    fontSize -= 1
    ctx.font = `bold ${fontSize}px ${FONT}`
  }

  ctx.fillText(text, x, y)
  return fontSize
}

// Draws the picture: 360x450 points times `scale` pixels. Resolves to the
// canvas. Throws when the browser can't draw (no 2D canvas).
//   username     the golfer whose round it is ("tiger posted a score")
//   printedLink  the round's short link printed at the top
//                (utils/invite.js printedRoundLink)
//   report       optional object; report.photo is set to 'drawn', 'missing'
//                (the round has a photo that didn't load in time) or 'none'
export async function drawRoundShareImage(round, {
  username, printedLink, scale = 3, photoTimeoutMs = 4000, logoTimeoutMs = 2000, report = null,
} = {}) {
  const W = 360 * scale
  const H = 450 * scale
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')

  ctx.scale(scale, scale)

  const photoUrl = round.photo || round.photo_url

  // Shared rounded-rect path (pills, scorecard cells, tiles)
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

  // Tier-colored Dogleg Score pill — same colors as the in-app chip.
  // `ring` draws a white outline so the pill stays visible on any photo.
  const drawDoglegPill = (x, y, score, { align = 'left', ring = false } = {}) => {
    const val = Number(score)
    const tier = val >= 9 ? { bg: '#fbbf24', fg: '#451a03' }
      : val >= 8 ? { bg: '#047857', fg: '#ffffff' }
      : val >= 6.5 ? { bg: '#d1fae5', fg: '#065f46' }
      : { bg: '#f3f4f6', fg: '#4b5563' }
    const label = `🐶 ${val.toFixed(1)}/10`
    ctx.save()
    ctx.font = `bold 13px ${FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const padX = 9
    const w = ctx.measureText(label).width + padX * 2
    const h = 26
    const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
    ctx.shadowColor = 'rgba(0,0,0,0.2)'
    ctx.shadowBlur = 6
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 1
    ctx.fillStyle = tier.bg
    roundRect(px, y, w, h, h / 2)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    if (ring) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
    ctx.fillStyle = tier.fg
    ctx.fillText(label, px + padX, y + h / 2 + 1)
    ctx.restore()
  }

  // --- LAYOUT CONFIGURATION ---
  const photoH = 450 * 0.65
  const scorecardH = 450 - photoH

  // The photo and the logo load at the same time (each with its own time
  // limit), so a slow photo doesn't also wait for the logo
  const [photoImg, logoImg] = await Promise.all([
    photoUrl ? loadImage(photoUrl, { crossOrigin: 'anonymous', timeoutMs: photoTimeoutMs }) : Promise.resolve(null),
    loadImage('/logo-share.png', { timeoutMs: logoTimeoutMs }),
  ])
  if (report) report.photo = photoUrl ? (photoImg ? 'drawn' : 'missing') : 'none'

  // 1. DRAW PHOTO BACKGROUND
  if (photoImg) {
    const imgRatio = photoImg.width / photoImg.height
    const areaRatio = 360 / photoH
    let dw, dh, dx, dy
    if (imgRatio > areaRatio) {
      dh = photoH
      dw = photoH * imgRatio
      dx = -(dw - 360) / 2
      dy = 0
    } else {
      dw = 360
      dh = 360 / imgRatio
      dx = 0
      dy = -(dh - photoH) / 2
    }
    ctx.drawImage(photoImg, dx, dy, dw, dh)

    const overlay = ctx.createLinearGradient(0, 0, 0, photoH)
    overlay.addColorStop(0, 'rgba(0,0,0,0.6)')
    overlay.addColorStop(0.3, 'rgba(0,0,0,0.2)')
    overlay.addColorStop(1, 'rgba(0,0,0,0.6)')
    ctx.fillStyle = overlay
    ctx.fillRect(0, 0, 360, photoH)
  } else {
    const grad = ctx.createLinearGradient(0, 0, 360, photoH)
    grad.addColorStop(0, '#15803d')
    grad.addColorStop(0.5, '#166534')
    grad.addColorStop(1, '#14532d')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 360, photoH)
  }

  // 2. TEXT & CONTENT
  ctx.fillStyle = 'white'
  ctx.textBaseline = 'top'

  // Drop shadow for legibility on white photos
  ctx.shadowColor = 'rgba(0, 0, 0, 0.8)'
  ctx.shadowBlur = 4
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 1

  // -- Top Section: logo and the round's short link --
  if (logoImg) {
    ctx.drawImage(logoImg, 10, 8, 28, 28)
    ctx.font = `bold 12px ${FONT}`
    ctx.fillText(printedLink, 38, 16, 360 - 38 - 12)
  } else {
    // Fallback if the logo fails
    ctx.font = `bold 11px ${FONT}`
    ctx.fillText(`🏌️ ${printedLink}`, 16, 16, 360 - 16 - 12)
  }

  let currentY = 50

  // Username
  ctx.font = `13px ${FONT}`
  ctx.globalAlpha = 0.95
  ctx.fillText(`${username} posted a score`, 16, currentY)
  ctx.globalAlpha = 1

  currentY += 20

  // Course Name
  const courseName = getDisplayName(round)
  drawTextToFit(ctx, courseName, 16, currentY, 320, 28)

  currentY += 34

  // Date & Location
  const formatDate = (d) => {
    if (!d) return ''
    const [y, m, day] = String(d).split('T')[0].split('-')
    return `${parseInt(m)}/${parseInt(day)}/${y}`
  }

  const holesArr = round.holes || round.scores_by_hole || null
  const frontPlayed = holesArr && holesArr.some(h => h)
    ? holesArr.slice(0, 9).some(h => h)
    : !!round.front9
  const backPlayed = holesArr && holesArr.some(h => h)
    ? holesArr.slice(9, 18).some(h => h)
    : !!round.back9
  const isNineHole = frontPlayed !== backPlayed

  ctx.font = `12px ${FONT}`
  ctx.globalAlpha = 0.9
  // Skip empty parts so a round with no city/state doesn't print " , "
  const place = [round.city, round.state].filter(Boolean).join(', ')
  ctx.fillText(
    [formatDate(round.date), place, isNineHole ? '9 holes' : ''].filter(Boolean).join(' • '),
    16, currentY)
  ctx.globalAlpha = 1

  // -- Bottom Section (Score) --
  const scoreY = photoH - 90

  ctx.font = `bold 80px ${FONT}`
  const scoreText = String(round.total)
  ctx.fillText(scoreText, 14, scoreY)

  const scoreWidth = ctx.measureText(scoreText).width

  // Vs Par: the same helper as the round cards, so the image never says
  // something different (nine-hole courses included)
  const vsPar = calculateVsPar({ ...round, holes: holesArr || [] })
  if (vsPar) {
    ctx.font = `bold 28px ${FONT}`
    // Over par is orange, matching the app's score semantics
    ctx.fillStyle = vsPar.startsWith('-') ? '#4ade80' : vsPar.startsWith('+') ? '#fdba74' : 'white'
    ctx.fillText(`(${vsPar})`, 14 + scoreWidth + 15, scoreY + 42)
  }

  // Dogleg Score pill — bottom-right, opposite the big score. This is the
  // hook a non-user sees and asks about.
  if (round.dogleg_score !== null && round.dogleg_score !== undefined) {
    drawDoglegPill(360 - 14, scoreY + 25, round.dogleg_score, { align: 'right', ring: true })
  }

  // Top achievement stamped above the score — the brag line
  const topAchievement = (round.achievements || [])[0]
  if (topAchievement?.label) {
    ctx.save()
    ctx.font = `600 11px ${FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const maxTextW = 260
    const w = Math.min(ctx.measureText(topAchievement.label).width, maxTextW) + 16
    const h = 22
    const x = 14
    const y = scoreY - 32
    ctx.shadowColor = 'rgba(0,0,0,0.25)'
    ctx.shadowBlur = 4
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 1
    ctx.fillStyle = 'rgba(255, 251, 235, 0.95)'
    roundRect(x, y, w, h, h / 2)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.fillStyle = '#92400e'
    ctx.fillText(topAchievement.label, x + 8, y + h / 2 + 0.5, maxTextW)
    ctx.restore()
  }

  // 3. SCORECARD SECTION

  // Reset shadows: the scorecard has none
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0

  const scGrad = ctx.createLinearGradient(0, photoH, 0, 450)
  scGrad.addColorStop(0, '#f1f5f9')
  scGrad.addColorStop(1, '#e2e8f0')
  ctx.fillStyle = scGrad
  ctx.fillRect(0, photoH, 360, scorecardH)

  // Scorecard logic — draw only the nines that were played
  const hasHoles = holesArr && holesArr.some(h => h !== '' && h !== null)
  // 18 pars (null where the card has none; a nine-hole course's card is
  // read again for holes 10-18), the same card the round cards use
  const pars = cardFor(round.coursePars) || Array(18).fill(null)

  const getScoreColor = (score, par) => {
    if (!score || par === null || par === undefined) return { bg: '#ffffff', fg: '#334155' }
    const diff = parseInt(score) - parseInt(par)
    if (diff <= -2) return { bg: '#0d7d0d', fg: '#ffffff' }
    if (diff === -1) return { bg: '#4caf50', fg: '#ffffff' }
    if (diff === 0) return { bg: '#ffffff', fg: '#334155' }
    if (diff === 1) return { bg: '#ffcdd2', fg: '#333333' }
    if (diff === 2) return { bg: '#ef5350', fg: '#ffffff' }
    return { bg: '#c62828', fg: '#ffffff' }
  }

  if (hasHoles) {
    const cellW = 32
    const gap = 2
    const startX = 10

    const nines = []
    if (frontPlayed) nines.push({ label: 'Out', offset: 0, subtotal: round.front9 })
    if (backPlayed) nines.push({ label: 'In', offset: 9, subtotal: round.back9 })

    // Two nines fill the panel; a single nine sits vertically centered
    let y = photoH + (nines.length === 1 ? 53 : 15)

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    for (const nine of nines) {
      ctx.font = `600 10px ${FONT}`
      ctx.fillStyle = '#64748b'
      for (let i = 0; i < 9; i++) {
        ctx.fillText(String(nine.offset + i + 1), startX + i * (cellW + gap) + cellW / 2, y)
      }
      ctx.fillText(nine.label, startX + 9 * (cellW + gap) + cellW / 2, y)

      y += 14

      ctx.font = `500 10px ${FONT}`
      ctx.fillStyle = '#94a3b8'
      for (let i = 0; i < 9; i++) {
        ctx.fillText(String(pars[nine.offset + i] ?? '-'), startX + i * (cellW + gap) + cellW / 2, y)
      }
      const ninePars = pars.slice(nine.offset, nine.offset + 9)
      const ninePar = ninePars.every(p => p !== null) ? ninePars.reduce((a, b) => a + b, 0) : '-'
      ctx.fillText(String(ninePar), startX + 9 * (cellW + gap) + cellW / 2, y)

      y += 20

      ctx.font = `bold 15px ${FONT}`
      for (let i = 0; i < 9; i++) {
        const score = holesArr[nine.offset + i]
        const colors = getScoreColor(score, pars[nine.offset + i])
        ctx.fillStyle = colors.bg
        roundRect(startX + i * (cellW + gap), y - 10, cellW, 28, 4)
        ctx.fill()
        ctx.fillStyle = colors.fg
        ctx.fillText(score || '-', startX + i * (cellW + gap) + cellW / 2, y + 4)
      }
      // Nine subtotal
      ctx.fillStyle = '#1e293b'
      roundRect(startX + 9 * (cellW + gap), y - 10, cellW, 28, 4)
      ctx.fill()
      ctx.fillStyle = 'white'
      ctx.fillText(String(nine.subtotal || '-'), startX + 9 * (cellW + gap) + cellW / 2, y + 4)

      y += 42
    }

    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
  } else {
    // No hole-by-hole detail: fill the panel with a big stat row —
    // Score · Vs par · Dogleg Score — instead of leaving it nearly empty
    const hasDogleg = round.dogleg_score !== null && round.dogleg_score !== undefined
    const tiles = [{ label: 'SCORE', value: String(round.total), color: '#0f172a' }]
    if (vsPar) {
      tiles.push({
        label: 'VS PAR',
        value: vsPar,
        // Same semantics as the app: green under, orange over
        color: vsPar.startsWith('-') ? '#16a34a' : vsPar.startsWith('+') ? '#ea580c' : '#0f172a'
      })
    }
    const slots = tiles.length + (hasDogleg ? 1 : 0)
    const step = 360 / slots
    const hasNines = !!(round.front9 || round.back9)
    const rowY = photoH + scorecardH / 2 + (hasNines ? -12 : 0)

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    tiles.forEach((tile, i) => {
      const cx = step * (i + 0.5)
      ctx.font = `600 9px ${FONT}`
      ctx.fillStyle = '#64748b'
      ctx.fillText(tile.label, cx, rowY - 20)
      ctx.font = `bold 30px ${FONT}`
      ctx.fillStyle = tile.color
      ctx.fillText(tile.value, cx, rowY + 8)
    })

    if (hasDogleg) {
      const cx = step * (slots - 0.5)
      ctx.font = `600 9px ${FONT}`
      ctx.fillStyle = '#64748b'
      ctx.fillText('DOGLEG SCORE', cx, rowY - 20)
      drawDoglegPill(cx, rowY - 6, round.dogleg_score, { align: 'center' })
    }

    // Front/back subtotals for nine-totals-only rounds
    if (hasNines) {
      const parts = []
      if (round.front9) parts.push(`Front 9: ${round.front9}`)
      if (round.back9) parts.push(`Back 9: ${round.back9}`)
      ctx.font = `600 12px ${FONT}`
      ctx.fillStyle = '#475569'
      ctx.fillText(parts.join('  ·  '), 180, rowY + 40)
    }

    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
  }

  return canvas
}

// The picture as a PNG: { blob, url, photo }. url is an object URL for an
// <img>; the caller revokes it (URL.revokeObjectURL) when done with it.
// photo: 'drawn', 'missing' (the round's photo didn't load in time) or
// 'none'.
export async function makeRoundShareImage(round, options = {}) {
  const report = {}
  const canvas = await drawRoundShareImage(round, { ...options, scale: 3, report })
  const blob = await new Promise((resolve, reject) => {
    try {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('No image'))), 'image/png')
    } catch (error) {
      reject(error)
    }
  })
  return { blob, url: URL.createObjectURL(blob), photo: report.photo }
}

export const shareImageFileName = (round) => `dogleg-round-${round?.short_code || round?.id}.png`

export const imageFile = (blob, round) => new File([blob], shareImageFileName(round), { type: 'image/png' })

// Can this browser put a picture in the phone's share sheet?
export function canShareImageFile(file) {
  try {
    return typeof navigator !== 'undefined'
      && typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function'
      && navigator.canShare({ files: [file] }) === true
  } catch {
    return false
  }
}

// An iPhone or iPad (an iPad says "MacIntel" but has a touch screen): a
// download link doesn't save a picture there, but pressing and holding it
// does
export function isAppleTouchDevice() {
  if (typeof navigator === 'undefined') return false
  const ua = String(navigator.userAgent || '')
  if (/iPad|iPhone|iPod/.test(ua)) return true
  return navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1
}

// The share sheet with the picture and the round's link. The link is the
// only text: no title and no words written for the golfer.
// 'shared' | 'cancelled' (closed without picking an app) | 'failed'
export async function shareImageWithLink({ file, url }) {
  try {
    await navigator.share({ files: [file], text: url })
    return 'shared'
  } catch (error) {
    if (error?.name === 'AbortError') return 'cancelled'
    console.error('Could not share the picture:', error)
    return 'failed'
  }
}

// Save the picture: on an iPhone the share sheet (its "Save Image" puts it
// in Photos), elsewhere a download. 'saved' | 'cancelled' | 'failed'
export async function saveImage({ file, blob, apple = isAppleTouchDevice() }) {
  if (apple && canShareImageFile(file)) {
    try {
      await navigator.share({ files: [file] })
      return 'saved'
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled'
      console.error('Could not save the picture:', error)
      return 'failed'
    }
  }
  try {
    const url = URL.createObjectURL(blob || file)
    const link = document.createElement('a')
    link.href = url
    link.download = file?.name || 'dogleg-round.png'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    // After the click has started the download
    setTimeout(() => URL.revokeObjectURL(url), 0)
    return 'saved'
  } catch (error) {
    console.error('Could not save the picture:', error)
    return 'failed'
  }
}

// Copy a link: 'copied', or 'manual' when the browser won't let us (the
// screen then shows it to copy by hand)
export async function copyText(text) {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
      throw new Error('Clipboard unavailable')
    }
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'manual'
  }
}
