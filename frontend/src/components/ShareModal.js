import { useState, useEffect, useCallback, useId, useMemo, useRef } from 'react'
import ModalShell from './ModalShell'
import { useAuth } from '../context/AuthContext'
import { calculateVsPar, cardFor } from '../utils/roundHelpers'
import { buildGroupChatText, emojiGrid } from '../utils/emojiScorecard'
import { isValidUsername } from '../utils/commentStarters'
import { buildRoundShareUrl, printedRoundLink } from '../utils/invite'
import { trackEvent } from '../utils/track'
import InviteButton from './InviteButton'

const COPIED_MS = 2000

// Utility function to intelligently display course/club names
const getDisplayName = (round) => {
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

// The text that goes with the shared image. "I shot" only for your own
// round; for anyone else's it names the golfer, so a friend's round shared
// from the feed doesn't read as if you played it. The link is always in the
// text itself, because some apps drop the separate `url` when an image is
// attached.
export function buildShareText({ round, username, isOwn, shareUrl }) {
  const who = isOwn ? 'I' : (username || 'A golfer')
  return `${who} shot ${round.total} at ${getDisplayName(round)}! ${shareUrl}`
}

function ShareModal({ round, username, onClose }) {
  const { user, profile } = useAuth()
  const [isGenerating, setIsGenerating] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [generatedBlob, setGeneratedBlob] = useState(null)
  // "Copy for group chat": 'idle' | 'copied' | 'manual' (copy it from the box)
  const [chatCopy, setChatCopy] = useState('idle')
  const chatTimerRef = useRef(null)
  const mountedRef = useRef(false)
  const chatBoxId = useId()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(chatTimerRef.current)
    }
  }, [])
  
  // https://www.dogleg.io/rounds/<code>?via=<you>&ch=share: "via" is
  // whoever is sharing (maybe not the round's owner), so a friend who signs
  // up from the round's page follows them and the sign-up counts as theirs
  // (SingleRound.js). Signed out: the plain link.
  const shareUrl = buildRoundShareUrl(round, { via: profile?.username, channel: 'share' })
    || `https://www.dogleg.io/rounds/${round.short_code || round.id}`
  // The image prints the round's own short link (typed by hand, so no ?via)
  const printedLink = printedRoundLink(round)
  const photoUrl = round.photo || round.photo_url
  // Whose round is this? (signed-out visitors on a shared link: never theirs)
  const isOwn = !!user && !!round.user_id && round.user_id === user.id

  // The round as text with an emoji scorecard (utils/emojiScorecard.js).
  // Someone else's round names them, so it never reads as yours.
  const groupChatText = useMemo(() => buildGroupChatText({
    round,
    shareUrl,
    golfer: !isOwn && isValidUsername(username) ? username : null,
  }), [round, shareUrl, isOwn, username])

  // Helper to shrink text to fit width
  const drawTextToFit = (ctx, text, x, y, maxWidth, initialFontSize) => {
    let fontSize = initialFontSize
    ctx.font = `bold ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`
    
    while (ctx.measureText(text).width > maxWidth && fontSize > 10) {
      fontSize -= 1
      ctx.font = `bold ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`
    }
    
    ctx.fillText(text, x, y)
    return fontSize
  }

  const generateImage = useCallback(async (scale = 3) => {
    const W = 360 * scale
    const H = 450 * scale 
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')

    ctx.scale(scale, scale)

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
      ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, sans-serif'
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
    
    // Load photo
    let photoImg = null
    if (photoUrl) {
      try {
        photoImg = await new Promise((resolve, reject) => {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.onload = () => resolve(img)
          img.onerror = () => reject(new Error('Photo load failed'))
          img.src = photoUrl
        })
      } catch (e) {
        console.log('Photo failed to load, using gradient')
      }
    }
    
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
    
    // --- ADDED: Drop Shadow for legibility on white photos ---
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)'
    ctx.shadowBlur = 4
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 1
    // --------------------------------------------------------
    
    // -- Top Section --
    // Load and draw logo
try {
  const logoImg = await new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject()
    img.src = '/logo-share.png'
  })
  ctx.drawImage(logoImg, 10, 8, 28, 28)
  ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, sans-serif'
  ctx.fillText(printedLink, 38, 16, 360 - 38 - 12)
} catch (e) {
  // Fallback if logo fails
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, sans-serif'
  ctx.fillText(`🏌️ ${printedLink}`, 16, 16, 360 - 16 - 12)
}
    
    let currentY = 50 
    
    // Username
    ctx.font = '13px -apple-system, BlinkMacSystemFont, sans-serif'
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
      const [y, m, day] = d.split('T')[0].split('-')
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

    ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.globalAlpha = 0.9
    // Skip empty parts so a round with no city/state doesn't print " , "
    const place = [round.city, round.state].filter(Boolean).join(', ')
    ctx.fillText(
      [formatDate(round.date), place, isNineHole ? '9 holes' : ''].filter(Boolean).join(' • '),
      16, currentY)
    ctx.globalAlpha = 1
    
    // -- Bottom Section (Score) --
    const scoreY = photoH - 90 
    
    ctx.font = 'bold 80px -apple-system, BlinkMacSystemFont, sans-serif'
    const scoreText = String(round.total)
    ctx.fillText(scoreText, 14, scoreY)
    
    const scoreWidth = ctx.measureText(scoreText).width
    
    // Vs Par: the same helper as the round cards, so the image never says
    // something different (nine-hole courses included)
    const vsPar = calculateVsPar({ ...round, holes: holesArr || [] })
    if (vsPar) {
      ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif'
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
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif'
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
    
    // --- RESET SHADOWS (Important: Scorecard shouldn't have drop shadows) ---
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 0
    // ------------------------------------------------------------------------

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
        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = '#64748b'
        for (let i = 0; i < 9; i++) {
          ctx.fillText(String(nine.offset + i + 1), startX + i * (cellW + gap) + cellW/2, y)
        }
        ctx.fillText(nine.label, startX + 9 * (cellW + gap) + cellW/2, y)
        
        y += 14
        
        ctx.font = '500 10px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = '#94a3b8'
        for (let i = 0; i < 9; i++) {
          ctx.fillText(String(pars[nine.offset + i] ?? '-'), startX + i * (cellW + gap) + cellW/2, y)
        }
        const ninePars = pars.slice(nine.offset, nine.offset + 9)
        const ninePar = ninePars.every(p => p !== null) ? ninePars.reduce((a, b) => a + b, 0) : '-'
        ctx.fillText(String(ninePar), startX + 9 * (cellW + gap) + cellW/2, y)
        
        y += 20
        
        ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, sans-serif'
        for (let i = 0; i < 9; i++) {
          const score = holesArr[nine.offset + i]
          const colors = getScoreColor(score, pars[nine.offset + i])
          ctx.fillStyle = colors.bg
          roundRect(startX + i * (cellW + gap), y - 10, cellW, 28, 4)
          ctx.fill()
          ctx.fillStyle = colors.fg
          ctx.fillText(score || '-', startX + i * (cellW + gap) + cellW/2, y + 4)
        }
        // Nine subtotal
        ctx.fillStyle = '#1e293b'
        roundRect(startX + 9 * (cellW + gap), y - 10, cellW, 28, 4)
        ctx.fill()
        ctx.fillStyle = 'white'
        ctx.fillText(String(nine.subtotal || '-'), startX + 9 * (cellW + gap) + cellW/2, y + 4)
        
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
        ctx.font = '600 9px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = '#64748b'
        ctx.fillText(tile.label, cx, rowY - 20)
        ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = tile.color
        ctx.fillText(tile.value, cx, rowY + 8)
      })

      if (hasDogleg) {
        const cx = step * (slots - 0.5)
        ctx.font = '600 9px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = '#64748b'
        ctx.fillText('DOGLEG SCORE', cx, rowY - 20)
        drawDoglegPill(cx, rowY - 6, round.dogleg_score, { align: 'center' })
      }

      // Front/back subtotals for nine-totals-only rounds
      if (hasNines) {
        const parts = []
        if (round.front9) parts.push(`Front 9: ${round.front9}`)
        if (round.back9) parts.push(`Back 9: ${round.back9}`)
        ctx.font = '600 12px -apple-system, BlinkMacSystemFont, sans-serif'
        ctx.fillStyle = '#475569'
        ctx.fillText(parts.join('  ·  '), 180, rowY + 40)
      }

      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
    }
    
    return canvas
  }, [photoUrl, round, username, printedLink])

  // Generate preview on mount
  useEffect(() => {
    const generate = async () => {
      try {
        const canvas = await generateImage(2)
        setPreviewUrl(canvas.toDataURL('image/png'))
        
        const fullCanvas = await generateImage(3)
        const blob = await new Promise(resolve => fullCanvas.toBlob(resolve, 'image/png'))
        setGeneratedBlob(blob)
      } catch (e) {
        console.error('Image generation failed:', e)
        setPreviewUrl('error')
      }
    }
    generate()
  }, [generateImage])

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
    } catch (err) {
      const textArea = document.createElement('textarea')
      textArea.value = shareUrl
      document.body.appendChild(textArea)
      textArea.select()
      document.execCommand('copy')
      document.body.removeChild(textArea)
    }
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 2000)
  }

  // Copy the group-chat text. If the browser won't let us (an in-app
  // browser, or permission denied), show it in a box to copy by hand.
  const handleCopyForChat = async () => {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard unavailable')
      }
      await navigator.clipboard.writeText(groupChatText)
      // Whether the squares were in it (nothing about the round or golfer)
      trackEvent('share_group_chat', { grid: emojiGrid(round).length > 0 })
      if (!mountedRef.current) return
      setChatCopy('copied')
      clearTimeout(chatTimerRef.current)
      chatTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setChatCopy(current => (current === 'copied' ? 'idle' : current))
      }, COPIED_MS)
    } catch {
      if (mountedRef.current) setChatCopy('manual')
    }
  }

  const handleShareImage = async () => {
    if (!generatedBlob) return
    
    setIsGenerating(true)
    
    try {
      if (navigator.share && navigator.canShare) {
        const file = new File([generatedBlob], `dogleg-round-${round.short_code || round.id}.png`, { type: 'image/png' })
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: isOwn ? 'My Golf Round' : `${username || 'A golfer'}'s Golf Round`,
            text: buildShareText({ round, username, isOwn, shareUrl }),
          })
          onClose()
          return
        }
      }
      
      const url = URL.createObjectURL(generatedBlob)
      const link = document.createElement('a')
      link.href = url
      link.download = `dogleg-round-${round.short_code || round.id}.png`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    } catch (error) {
      // Closing the phone's share sheet without picking an app rejects with
      // AbortError. That's the user changing their mind, not a failure.
      if (error?.name !== 'AbortError') {
        console.error('Share error:', error)
        alert('Failed to share image. Please try again.')
      }
    }
    
    setIsGenerating(false)
  }

  return (
    <ModalShell onClose={onClose}>
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b">
          <h2 className="text-lg font-bold">Share Round</h2>
          <button
            onClick={onClose}
            className="-m-2 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-gray-600 text-2xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        
        {/* Preview */}
        <div className="p-4">
          <div className="rounded-lg overflow-hidden shadow-lg mx-auto" style={{ maxWidth: '280px' }}>
            {previewUrl && previewUrl !== 'error' ? (
              <img src={previewUrl} alt="Preview" className="w-full h-auto" />
            ) : previewUrl === 'error' ? (
              <div className="bg-gray-200 aspect-[4/5] flex items-center justify-center p-4 text-center">
                <p className="text-gray-600 text-sm">Preview unavailable</p>
              </div>
            ) : (
              <div className="bg-gray-200 aspect-[4/5] flex flex-col items-center justify-center">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600"></div>
                <p className="text-xs text-gray-500 mt-2">Generating preview...</p>
              </div>
            )}
          </div>
        </div>
        
        {/* Buttons */}
        <div className="p-4 space-y-3">
          <button
            onClick={handleCopyLink}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors"
          >
            {linkCopied ? (
              <>
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-green-600">Link Copied!</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
                <span>Copy Link</span>
              </>
            )}
          </button>

          {/* Plain text with an emoji scorecard: pastes into any chat app */}
          <button
            type="button"
            onClick={handleCopyForChat}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors"
          >
            {chatCopy === 'copied' ? (
              <>
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-green-600" aria-live="polite">Copied</span>
              </>
            ) : (
              <>
                <span aria-hidden="true">💬</span>
                <span aria-live="polite">Copy for group chat</span>
              </>
            )}
          </button>

          {chatCopy === 'manual' && (
            <div className="text-left">
              <label htmlFor={chatBoxId} className="block text-xs text-gray-500 mb-1">
                Copy this into your group chat
              </label>
              <textarea
                id={chatBoxId}
                readOnly
                rows={groupChatText.split('\n').length}
                value={groupChatText}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.target.select()}
                className="w-full px-3 py-2 text-sm text-gray-700 border border-gray-300 rounded-lg bg-gray-50 resize-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />
            </div>
          )}
          
          <button
            onClick={handleShareImage}
            disabled={isGenerating || !generatedBlob}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium transition-colors disabled:bg-gray-400"
          >
            {isGenerating ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                <span>Sharing...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span>Share Image</span>
              </>
            )}
          </button>
          
          <p className="text-xs text-center text-gray-500">
            {navigator.share ? 'Share directly to Instagram, Messages, and more' : 'Download image to share'}
          </p>

          {/* Bring them onto Dogleg too (renders nothing signed out) */}
          <InviteButton
            variant="secondary"
            className="pt-1"
            channel="share"
            onShared={() => trackEvent('invite_share', { from: 'share' })}
          />
        </div>
    </ModalShell>
  )
}

export default ShareModal