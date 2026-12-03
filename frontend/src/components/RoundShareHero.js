import { useEffect, useId, useRef, useState } from 'react'
import { PHOTO_STATUS_TEXT } from './RoundPhotoPicker'
import {
  canShareImageFile, copyText, imageFile, isAppleTouchDevice, makeRoundShareImage, saveImage, shareImageWithLink,
} from '../utils/roundShareImage'
import { printedRoundLink } from '../utils/invite'
import { isInAppBrowser } from '../utils/inAppBrowser'
import { trackEvent } from '../utils/track'

// The round's picture at the top of the post-round screen (PostRoundModal),
// shown straight after Save Round with no extra tap, and the buttons to send
// it: Share (the phone's share sheet with the picture and the round's link,
// and no words written for the golfer), Save image and Copy link. The bet
// being tested is that golfers who see the picture straight away send it
// more often; judge it by round_share (from post_round) per
// post_round_image { status: 'ready' }.
//
// The picture is drawn on the phone (utils/roundShareImage.js), after the
// screen has painted, so it never holds the rest of the screen up: a grey
// "Making your picture…" box shows meanwhile. It's drawn again (keeping the
// old one on screen) when something on it changes: the Dogleg Score
// arriving, or a photo added below. A draw waits at most 1.5 seconds for
// the round's photo; if the photo wasn't there in time, it's drawn once
// more with a longer wait (6 seconds), so a slow photo doesn't keep the
// picture back but still ends up on it. If it can't be drawn at all (or
// takes over 8 seconds), the box goes and today's green Share button (the
// Share card, ShareModal) takes its place.
//
// Which buttons show depends on the phone:
//  - can share a picture (most phones): Share, then Save image and Copy link
//  - can't, not an iPhone and not inside another app (most computers): Save
//    image (a download) and Copy link
//  - can't, iPhone or inside another app's browser (Instagram, Facebook...,
//    utils/inAppBrowser.js): Copy link, and "Press and hold the picture to
//    save it" (a download often does nothing there, without an error)
// Copy link doesn't need the picture, so it works while it's being drawn.
//
// round: the saved round (PostRoundModal's normalizeSavedRound shape).
// username: the golfer's ("tiger posted a score"). shareUrl: the round's
// link with ?via=<you>&ch=share (the same as the Share card's).
// ready: false until the screen has the round's details (the Dogleg Score);
// the picture waits for it. photoStatus: the photo picker's status
// ('idle' | 'preparing' | 'uploading'). onFallbackShare: opens the Share
// card. fallbackBusy: that button reads "Saving…". disabled: the screen is
// leaving (every button off). fallbackDisabled: only the stand-in Share
// button off (while the screen waits to close, the picture can still be
// shared, saved and its link copied). alreadyFailed + onFailed: the screen remembers a first picture
// that couldn't be drawn (this part is unmounted while the Share card is
// open), so coming back shows the Share button again without drawing or
// counting post_round_image a second time.

const DRAW_TIMEOUT_MS = 8000
const REDRAW_DEBOUNCE_MS = 250
// How long a draw waits for the round's photo: briefly at first, longer on
// the one extra draw for a photo that was late
const PHOTO_WAIT_MS = 1500
const LATE_PHOTO_WAIT_MS = 6000
const COPIED_MS = 2000

const SHARE_FAILED = "Couldn't open sharing here. Try Save image or Copy link."
const SAVE_FAILED = "Couldn't save the picture. Try again."

// Which buttons this phone gets (see the top)
function buttonMode(file) {
  if (canShareImageFile(file)) return 'share'
  return isAppleTouchDevice() || isInAppBrowser() ? 'hold' : 'download'
}

// A tiny stand-in picture, to choose the buttons before the real one is
// drawn (so they don't move when it arrives)
function probeFile() {
  try {
    return new File([''], 'dogleg-round.png', { type: 'image/png' })
  } catch {
    return null
  }
}

// What's on the picture: when any of it changes, it's drawn again
export function drawKeyOf(round, username) {
  return JSON.stringify([
    round?.total, round?.date, round?.course_name, round?.club_name, round?.city, round?.state,
    round?.holes, round?.front9, round?.back9, round?.coursePars, round?.dogleg_score,
    round?.achievements?.[0]?.label ?? null, round?.photo || round?.photo_url || null,
    round?.short_code, round?.id, username,
  ])
}

function ShareIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0-12l-4 4m4-4l4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5" />
    </svg>
  )
}

function RoundShareHero({
  round, username, shareUrl, ready = true, photoStatus = 'idle', onFallbackShare,
  fallbackBusy = false, disabled = false, fallbackDisabled = false, className = '', alreadyFailed = false, onFailed,
}) {
  // 'drawing' (the first picture is on its way) | 'ready' | 'failed'
  const [phase, setPhase] = useState(alreadyFailed ? 'failed' : 'drawing')
  // { blob, url, file } for the picture on screen
  const [image, setImage] = useState(null)
  const [mode, setMode] = useState(() => buttonMode(probeFile()))
  const [message, setMessage] = useState(null)
  // Copy link: 'idle' | 'copied' | 'manual' (shown to copy by hand)
  const [copy, setCopy] = useState('idle')
  const copyBoxId = useId()

  const mountedRef = useRef(false)
  const busyRef = useRef(false)
  const drawSeqRef = useRef(0)
  const imageRef = useRef(null)
  const phaseRef = useRef(alreadyFailed ? 'failed' : 'drawing')
  // Counted already (this screen's first picture failed before)
  const reportedRef = useRef(alreadyFailed)
  const onFailedRef = useRef(onFailed)
  onFailedRef.current = onFailed
  const copyTimerRef = useRef(null)
  // The latest round and name, for a draw that starts after a pause
  const latestRef = useRef({ round, username })
  latestRef.current = { round, username }
  // The photo that was late (drawn once more, with the longer wait)
  const latePhotoRef = useRef(null)
  const [latePhotoTry, setLatePhotoTry] = useState(0)

  const drawKey = drawKeyOf(round, username)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(copyTimerRef.current)
      // Let go of the picture
      if (imageRef.current?.url) URL.revokeObjectURL(imageRef.current.url)
      imageRef.current = null
    }
  }, [])

  useEffect(() => {
    // Once, for the first picture on this screen: did it work? (a fixed word)
    const report = (status) => {
      if (reportedRef.current) return
      reportedRef.current = true
      trackEvent('post_round_image', { status })
    }
    // Waits for the round's details, and never tries again once the first
    // picture couldn't be drawn (the Share button stands in for it)
    if (!ready || phaseRef.current === 'failed') return undefined
    const first = !imageRef.current
    // The first picture right after the screen paints; later ones once the
    // changes have settled
    const timer = setTimeout(() => {
      const seq = ++drawSeqRef.current
      const { round: drawRound, username: drawName } = latestRef.current
      const photoUrl = drawRound?.photo || drawRound?.photo_url || null
      const photoTimeoutMs = photoUrl && latePhotoRef.current === photoUrl ? LATE_PHOTO_WAIT_MS : PHOTO_WAIT_MS
      let timeoutId
      const timedOut = new Promise((resolve, reject) => {
        timeoutId = setTimeout(() => reject(new Error('The picture took too long')), DRAW_TIMEOUT_MS)
      })
      const drawing = Promise.resolve()
        .then(() => makeRoundShareImage(drawRound, { username: drawName, printedLink: printedRoundLink(drawRound), photoTimeoutMs }))
        .then((made) => {
          if (!made?.blob || !made?.url) throw new Error('No picture')
          try {
            return { ...made, file: imageFile(made.blob, drawRound) }
          } catch (error) {
            URL.revokeObjectURL(made.url)
            throw error
          }
        })
      Promise.race([drawing, timedOut]).then((made) => {
        clearTimeout(timeoutId)
        if (!mountedRef.current || seq !== drawSeqRef.current) {
          URL.revokeObjectURL(made.url)
          return
        }
        const { file } = made
        const old = imageRef.current
        imageRef.current = made
        if (old?.url) URL.revokeObjectURL(old.url)
        setImage(imageRef.current)
        setMode(buttonMode(file))
        phaseRef.current = 'ready'
        setPhase('ready')
        report('ready')
        // The photo was late: once more for it, waiting longer (this
        // picture stays until that one is ready)
        if (made.photo === 'missing' && photoUrl && latePhotoRef.current !== photoUrl) {
          latePhotoRef.current = photoUrl
          setLatePhotoTry((n) => n + 1)
        }
      }, (error) => {
        clearTimeout(timeoutId)
        // A picture that arrives after the time limit is let go
        drawing.then((late) => URL.revokeObjectURL(late.url), () => {})
        if (!mountedRef.current || seq !== drawSeqRef.current) return
        console.error('Could not make the round picture:', error)
        // A later picture that fails keeps the one on screen
        if (imageRef.current) return
        phaseRef.current = 'failed'
        setPhase('failed')
        report('failed')
        onFailedRef.current?.()
      })
    }, first ? 0 : REDRAW_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [ready, drawKey, latePhotoTry])

  const busyRun = async (action) => {
    // A second tap while the share sheet is open is ignored
    if (busyRef.current || disabled) return
    busyRef.current = true
    try {
      await action()
    } finally {
      busyRef.current = false
    }
  }

  const share = () => busyRun(async () => {
    const current = imageRef.current
    if (!current) return
    setMessage(null)
    const result = await shareImageWithLink({ file: current.file, url: shareUrl })
    if (result === 'shared') trackEvent('round_share', { from: 'post_round', method: 'share_sheet' })
    if (result === 'failed' && mountedRef.current) setMessage(SHARE_FAILED)
  })

  const save = () => busyRun(async () => {
    const current = imageRef.current
    if (!current) return
    setMessage(null)
    const result = await saveImage({ file: current.file, blob: current.blob, apple: isAppleTouchDevice() })
    if (result === 'saved') trackEvent('round_share', { from: 'post_round', method: 'save_image' })
    if (result === 'failed' && mountedRef.current) setMessage(SAVE_FAILED)
  })

  const copyLink = () => busyRun(async () => {
    const result = await copyText(shareUrl)
    if (result === 'copied') trackEvent('round_share', { from: 'post_round', method: 'copy_link' })
    if (!mountedRef.current) return
    if (result === 'copied') {
      setCopy('copied')
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopy((current) => (current === 'copied' ? 'idle' : current))
      }, COPIED_MS)
    } else {
      setCopy('manual')
    }
  })

  if (phase === 'failed') {
    // The picture couldn't be made here: today's Share button (the Share card)
    return (
      <div className={className}>
        <button
          type="button"
          onClick={onFallbackShare}
          disabled={disabled || fallbackDisabled}
          className="w-full py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-60"
        >
          {fallbackBusy ? 'Saving…' : 'Share'}
        </button>
      </div>
    )
  }

  const hasImage = !!image
  const off = disabled || !hasImage
  const photoBusy = photoStatus && photoStatus !== 'idle'
  const copyLabel = copy === 'copied' ? 'Link copied' : 'Copy link'

  const primaryClass = 'w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-60'
  const outlineClass = 'w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white text-gray-800 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50'

  const copyButton = (buttonClass) => (
    // The link doesn't need the picture: on while it's being drawn
    <button type="button" onClick={copyLink} disabled={disabled} className={buttonClass}>
      <span aria-live="polite">{copyLabel}</span>
    </button>
  )

  return (
    <div className={className}>
      {/* The picture (4:5), sized from the visible screen height (index.css,
          .round-share-hero) so Share, Save image and Copy link stay in view
          on a small phone with the browser's bars showing */}
      <div className="round-share-hero relative mx-auto w-full aspect-[4/5] rounded-xl overflow-hidden shadow-md bg-gray-200">
        {hasImage ? (
          // "picture" is the point here: it's the thing the buttons share
          // eslint-disable-next-line jsx-a11y/img-redundant-alt
          <img src={image.url} alt="Your round as a picture to share" className="block w-full h-full object-cover" />
        ) : (
          <div role="status" className="absolute inset-0 flex items-center justify-center animate-pulse">
            <span className="text-sm font-medium text-gray-600">Making your picture…</span>
          </div>
        )}
        {photoBusy && (
          <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-sm font-medium px-3 text-center">
            {PHOTO_STATUS_TEXT[photoStatus]}
          </div>
        )}
      </div>

      <div className="mt-3 space-y-2">
        {mode === 'share' && (
          <>
            <button
              type="button"
              onClick={share}
              disabled={off}
              aria-label="Share the picture and link"
              className={primaryClass}
            >
              <ShareIcon />
              Share
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={save} disabled={off} className={outlineClass}>Save image</button>
              {copyButton(outlineClass)}
            </div>
          </>
        )}
        {mode === 'download' && (
          <>
            <button type="button" onClick={save} disabled={off} className={primaryClass}>Save image</button>
            {copyButton(outlineClass)}
          </>
        )}
        {mode === 'hold' && (
          <>
            {copyButton(primaryClass)}
            <p className="text-xs text-gray-500 text-center">Press and hold the picture to save it.</p>
          </>
        )}

        {message && <p role="alert" className="text-xs text-red-600 text-center">{message}</p>}

        {copy === 'manual' && (
          <div className="text-left">
            <label htmlFor={copyBoxId} className="block text-xs text-gray-500 mb-1">Copy this link</label>
            <input
              id={copyBoxId}
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.target.select()}
              onClick={(e) => e.target.select()}
              className="w-full px-3 py-2 text-sm text-gray-700 border border-gray-300 rounded-lg bg-gray-50"
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default RoundShareHero
