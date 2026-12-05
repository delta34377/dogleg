import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import SaveSheet, { needsSaveSheet } from './SaveSheet'
import { isRecapSeason, recapYearFor } from '../../services/recapService'
import { trackEvent } from '../../utils/track'

// The end of the film (SPEC 5.8, build plan 3.8, O5): the real poster, the
// switches and the share buttons. There is one film (FilmView): the poster
// and the video are the film the golfer just watched, and a switch changes
// that one film ("Watch again" plays it as it will be sent).
//
// What is shared is the golfer's own: the video (or the poster) and their
// short invite link, www.dogleg.io/j/<username>/r, and nothing else. No
// text is written for them, nothing is posted for them, and nothing leaves
// the phone until they tap.
//
//   primary   says what it hands over, which the share sheet (or the save
//             sheet, or a download) lets the golfer save or send:
//             "Save or share your video" once the video is ready (and this
//             phone can share it), else "Save or share the poster" (else,
//             with no poster at all, "Send my link"). While the video is
//             being made it says so, and "Share the poster" works at once.
//   secondary "Share the poster" (while the video is the primary),
//             "Send my link"
// Order on screen: the poster, the primary (and "Share the poster") right
// under it so it's above the fold on a small phone, then the switches, then
// "Send my link".
//
// Where no video can be made (the video setting off, the lite film, a
// phone that can't make or share one, or one that failed: `videoPossible`
// false, or the status 'unsupported' or 'failed'), what is shared is the
// poster alone, the film's last frame: the switches' legend, the note
// under them and the Instagram line say so, and never promise a video
// (review of the one film: they read "In your video and poster" on a
// poster-only phone).
//
// "Watch again" plays the film as it stands; after a switch it waits for
// the film made again (FilmView), and says so while it waits
// (`replayWaiting`: busy, "Getting your film ready…", and a polite line for
// screen readers; review of the one film: the tap looked dead for seconds).
//
// One share at a time: iOS rejects a second share() while its sheet is
// open, so every share button (and Copy link) waits for the one in flight.
// Each handler calls navigator.share before anything else, while the tap
// still counts as the golfer's. When the poster can't be shared as a file:
// the press-and-hold SaveSheet on iPhones and in the installed app, a
// download elsewhere. A video is never downloaded.

// (Photos: the photos part, "My year in photos", on by default; listed when
// the film has 3 photos, and not once the film has had to leave the part
// out (FilmView). Its line under it: the photos are in the video only,
// never the poster, and "Course names" can't take a place or people off a
// photo (review of the photos part, round 1; "or who with", as Privacy
// Policy 3.6 says, since film v2's final check). A switch's name is its
// label alone.)
const SWITCHES = [
  { key: 'courseNames', label: 'Course names', item: 'course_names' },
  { key: 'map', label: 'Map', item: 'map' },
  { key: 'handicap', label: 'Your handicap', item: 'handicap' },
  { key: 'photos', label: 'Photos', item: 'photos', hint: 'Video only. A photo can show where you played, or who with.' },
]
// (the Photos line where only the poster is shared: the photos are in the
// film, never in the poster)
const PHOTOS_HINT_POSTER_ONLY = 'In the film only, never the poster. A photo can show where you played, or who with.'

// The note under the switches: what is shared, and that Watch again shows it
const SHARE_NOTE = {
  video: 'What you share is this film as you set it here, private rounds included: their course, day, scorecard, photo and map pin. Watch again to see it. Apart from what your photos show, it never shows other golfers. Nothing is posted unless you share it.',
  poster: 'What you share is the poster, the last frame of this film as you set it here: your numbers, private rounds included, never a course, a day or a photo. Watch again to see the film. It never shows other golfers. Nothing is posted unless you share it.',
}
const INSTAGRAM = {
  video: 'Posting to Instagram? Save the video (or the poster), then post it from Instagram, and add your link with the Link sticker.',
  poster: 'Posting to Instagram? Save the poster, then post it from Instagram, and add your link with the Link sticker.',
}

// The poster never pushes the share button below the fold: at most 58% of
// the screen, and never more than the screen less the heading and the two
// share buttons (100dvh where the phone knows it, else 58vh alone)
const POSTER_MAX_H = 'max-h-[58vh] supports-[height:100dvh]:max-h-[min(58vh,calc(100dvh-260px))]'

// The primary button names what the tap gives: never "your video" when it
// is the poster (a phone or computer that can't make or share the video)
const PRIMARY_LABELS = {
  video: 'Save or share your video',
  poster: 'Save or share the poster',
  link: 'Send my link',
}

const NOTES = {
  failed: "Your phone couldn't make the video. The poster has the same ending.",
  stopped: 'We stopped making your video when you left.',
}

// navigator.canShare for this exact payload (false when it can't say)
export function canShareExactly(payload) {
  try {
    return !!payload && typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function' && navigator.canShare(payload) === true
  } catch {
    return false
  }
}

function callShare(payload) {
  try {
    return Promise.resolve(navigator.share(payload))
  } catch (error) {
    return Promise.reject(error)
  }
}

export default function EndScreen({
  year,
  toggles = {},
  listed = {},
  onToggle,
  poster = { status: 'pending', blob: null, url: null },
  video = { status: 'off', progress: 0, file: null, res: null },
  link,
  filmRounds = [],
  endCaption = '',
  onWatchAgain,
  onDone,
  onMakeAgain,
  onTryVideoAgain,
  videoPossible = true,
  replayWaiting = false,
}) {
  const navigate = useNavigate()
  const sectionRef = useRef(null)
  const mountedRef = useRef(true)
  const sharingRef = useRef(false)
  const [sharing, setSharing] = useState(false)
  const [note, setNote] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [linkBox, setLinkBox] = useState(false)
  const [videoShareFailed, setVideoShareFailed] = useState(false)

  const now = new Date()
  const addRounds = isRecapSeason(now) && year === recapYearFor(now)

  useEffect(() => {
    mountedRef.current = true
    sectionRef.current?.focus()
    return () => { mountedRef.current = false }
  }, [])

  // A new video file gets a fresh chance to be shared
  useEffect(() => {
    setVideoShareFailed(false)
  }, [video.file])

  // The exact payloads the share sheet gets: the file and the golfer's link,
  // nothing else (no title either: some Android apps paste it in as the
  // message's first line; verify round 3)
  const posterPayload = useMemo(() => (poster.blob
    ? { files: [new File([poster.blob], `dogleg-${year}.png`, { type: 'image/png' })], text: link }
    : null), [poster.blob, year, link])
  const videoPayload = useMemo(() => (video.status === 'ready' && video.file
    ? { files: [video.file], text: link }
    : null), [video.status, video.file, link])
  // Checked once, when the file is ready: a phone that can't share it gets
  // the poster on the primary button instead
  const videoShareable = useMemo(() => canShareExactly(videoPayload), [videoPayload])

  const making = video.status === 'probing' || video.status === 'encoding'
  // No poster at all (it couldn't be drawn, even as the v1 card): the link
  const noPoster = poster.status !== 'pending' && !posterPayload
  const primary = making ? 'busy' : (videoShareable && !videoShareFailed ? 'video' : noPoster ? 'link' : 'poster')
  const percent = Math.max(0, Math.min(99, Math.floor((Number(video.progress) || 0) * 100)))

  const done = () => {
    sharingRef.current = false
    if (mountedRef.current) setSharing(false)
  }

  // ---- Saving the poster when it can't be shared as a file ----
  const savePoster = (doneNote) => {
    if (!poster.url) return
    if (needsSaveSheet()) {
      setSheetOpen(true)
      trackEvent('recap_share', { year, method: 'save_sheet' })
      return
    }
    try {
      const a = document.createElement('a')
      a.href = poster.url
      a.download = `dogleg-${year}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
      trackEvent('recap_share', { year, method: 'download' })
      if (doneNote) setNote(doneNote)
    } catch (error) {
      console.error('Could not save the poster:', error)
      setNote("Couldn't save the poster on this device.")
    }
  }

  // ---- The share buttons ----
  const shareVideo = () => {
    if (!videoPayload || sharingRef.current) return
    sharingRef.current = true
    const attempt = callShare(videoPayload)
    setSharing(true)
    setNote('')
    attempt
      .then(() => {
        trackEvent('recap_share', { year, method: 'video', ...(video.res ? { res: video.res } : {}) })
        if (mountedRef.current) setVideoShareFailed(false)
      })
      .catch((error) => {
        if (error?.name === 'AbortError' || !mountedRef.current) return
        console.error('Sharing the video failed:', error)
        setVideoShareFailed(true)
        setNote("Your phone couldn't send the video. Here's the poster instead.")
        savePoster(null)
      })
      .finally(done)
  }

  const sharePoster = () => {
    if (!posterPayload || sharingRef.current) return
    if (!canShareExactly(posterPayload)) {
      setNote('')
      savePoster('Saved. Post it anywhere you like.')
      return
    }
    sharingRef.current = true
    const attempt = callShare(posterPayload)
    setSharing(true)
    setNote('')
    attempt
      .then(() => trackEvent('recap_share', { year, method: 'poster' }))
      .catch((error) => {
        if (error?.name === 'AbortError' || !mountedRef.current) return
        console.error('Sharing the poster failed:', error)
        savePoster('Saved. Post it anywhere you like.')
      })
      .finally(done)
  }

  // The link to the clipboard, else in a box to copy by hand
  const copyToClipboard = () => {
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      setLinkBox(true)
      return Promise.resolve()
    }
    return Promise.resolve()
      .then(() => clipboard.writeText(link))
      .then(() => {
        if (!mountedRef.current) return
        setNote('Link copied.')
        trackEvent('recap_share', { year, method: 'copy' })
      })
      .catch(() => {
        if (mountedRef.current) setLinkBox(true)
      })
  }

  const shareLink = () => {
    if (sharingRef.current) return
    sharingRef.current = true
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const attempt = callShare({ url: link })
      setSharing(true)
      setNote('')
      attempt
        .then(() => trackEvent('recap_share', { year, method: 'link' }))
        .catch((error) => {
          if (error?.name === 'AbortError' || !mountedRef.current) return undefined
          return copyToClipboard()
        })
        .finally(done)
      return
    }
    setSharing(true)
    setNote('')
    copyToClipboard().finally(done)
  }

  const copyLink = () => {
    if (sharingRef.current) return
    sharingRef.current = true
    setSharing(true)
    setNote('')
    copyToClipboard().finally(done)
  }

  const onPrimary = () => {
    if (primary === 'busy') return
    if (primary === 'video') shareVideo()
    else if (primary === 'link') shareLink()
    else sharePoster()
  }

  const toggle = (sw, on) => {
    trackEvent('recap_toggle', { year, item: sw.item, on })
    onToggle?.(sw.key, on)
  }

  const openAddRounds = () => {
    trackEvent('recap_add_rounds_open', { year })
    navigate('/recent-rounds?from=recap', { state: { fromFilm: true, filmRounds } })
  }

  useEffect(() => {
    const onKeyDown = (event) => {
      if (sheetOpen) return
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || '')) return
      if (event.key === 'Escape') onDone?.()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onDone, sheetOpen])

  const shown = SWITCHES.filter((sw) => listed[sw.key])
  const busy = sharing ? 'true' : undefined
  const posterReady = !!poster.url
  const statusNote = NOTES[video.status] || ''
  // Only the poster can be shared here (see the top of this file)
  const posterOnly = videoPossible === false || video.status === 'unsupported' || video.status === 'failed'
  const shares = posterOnly ? 'poster' : 'video'

  const primaryClass = 'w-full min-h-[48px] rounded-xl bg-green-700 text-white font-semibold aria-disabled:opacity-70 disabled:opacity-70'
  const secondaryClass = 'w-full min-h-[44px] rounded-xl border border-gray-300 text-gray-900 font-semibold aria-disabled:opacity-60'

  return (
    // A page drawn over the app shell, not a pop-up (no aria-modal)
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={`Your ${year} on Dogleg`}
      className="fixed inset-0 z-[70] overflow-y-auto bg-white text-gray-900 outline-none"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="max-w-sm mx-auto px-4 pt-5 pb-8">
        <h2 className="text-2xl font-semibold text-center">Your {year} film</h2>

        <div className="mt-4 flex justify-center">
          {posterReady ? (
            // The same box as the spinner, held before the picture loads: a
            // new poster (each switch draws one) never lays out at 0 px for a
            // frame and jumps the switches under a finger (verify round 2)
            <img
              src={poster.url}
              width={1080}
              height={1920}
              alt={`The end of your ${year} film: ${endCaption}`.trim()}
              className={`h-[58vh] ${POSTER_MAX_H} aspect-[9/16] w-auto rounded-lg ring-1 ring-gray-200 shadow-lg`}
            />
          ) : noPoster ? null : (
            <div className={`h-[58vh] ${POSTER_MAX_H} aspect-[9/16] rounded-lg ring-1 ring-gray-200 shadow-lg flex items-center justify-center`} role="status">
              <span className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" aria-hidden="true" />
              <span className="sr-only">Drawing your poster</span>
            </div>
          )}
        </div>

        {/* The share action right under the poster, above the fold on every
            phone (the switches come after it) */}
        <div className="mt-5 flex flex-col gap-2" data-testid="end-share-actions">
          <button
            type="button"
            onClick={onPrimary}
            disabled={primary === 'busy' || (primary === 'poster' && !posterPayload)}
            aria-disabled={primary === 'busy' || (primary === 'poster' && !posterPayload) ? 'true' : busy}
            className={primaryClass}
          >
            {primary === 'busy' ? `Getting your video ready… ${percent}%` : PRIMARY_LABELS[primary]}
          </button>
          {(making || primary === 'video') && (
            <button type="button" onClick={sharePoster} disabled={!posterPayload} aria-disabled={busy} className={secondaryClass}>
              Share the poster
            </button>
          )}
          {videoShareFailed && primary !== 'busy' && video.status === 'ready' && (
            <button
              type="button"
              onClick={() => { onTryVideoAgain?.(); shareVideo() }}
              aria-disabled={busy}
              className={secondaryClass}
            >
              Try the video again
            </button>
          )}
          {video.status === 'stopped' && (
            <button type="button" onClick={() => onMakeAgain?.()} className={secondaryClass}>
              Make it again
            </button>
          )}
        </div>

        <div className="mt-2 text-sm text-center" aria-live="polite">
          {statusNote && <p>{statusNote}</p>}
          {note && <p>{note}</p>}
        </div>

        {shown.length > 0 && (
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold">{posterOnly ? 'In your film' : 'In your video and poster'}</legend>
            <div className="mt-2 divide-y divide-gray-200 rounded-xl border border-gray-200">
              {shown.map((sw) => {
                const on = toggles[sw.key] !== false
                const hint = sw.hint && posterOnly && sw.key === 'photos' ? PHOTOS_HINT_POSTER_ONLY : sw.hint
                const hintId = hint ? `film-switch-hint-${sw.key}` : undefined
                return (
                  <label key={sw.key} className="flex items-center justify-between gap-3 px-3 py-1.5 min-h-[44px] cursor-pointer">
                    {hint ? (
                      <span className="flex flex-col">
                        <span className="text-[15px]">{sw.label}</span>
                        <span id={hintId} className="text-xs text-gray-500">{hint}</span>
                      </span>
                    ) : (
                      <span className="text-[15px]">{sw.label}</span>
                    )}
                    <span className="relative inline-flex items-center shrink-0">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={hint ? sw.label : undefined}
                        aria-describedby={hintId}
                        checked={on}
                        aria-checked={on}
                        onChange={(event) => toggle(sw, event.target.checked)}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className="block w-11 h-6 rounded-full bg-gray-300 transition-colors peer-checked:bg-green-600 peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-white"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5"
                      />
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        )}

        <div className="mt-4 flex flex-col gap-2">
          {/* (with no poster the primary is already "Send my link") */}
          {primary !== 'link' && (
            <button type="button" onClick={shareLink} aria-disabled={busy} className={secondaryClass}>
              Send my link
            </button>
          )}
        </div>

        {linkBox && (
          <div className="mt-3">
            <label htmlFor="film-link" className="text-sm">Copy this link:</label>
            <input
              id="film-link"
              type="text"
              readOnly
              value={link}
              onFocus={(event) => event.target.select()}
              className="mt-1 w-full rounded-lg bg-gray-100 text-gray-900 px-3 py-2 text-sm"
            />
          </div>
        )}

        <p className="mt-4 text-[13px] leading-snug text-gray-600">
          {INSTAGRAM[shares]}{' '}
          <button type="button" onClick={copyLink} aria-disabled={busy} className="inline underline underline-offset-2 text-green-700 font-medium min-h-[24px]">
            Copy link
          </button>
        </p>

        <p className="mt-3 text-[13px] leading-snug text-gray-600">
          {SHARE_NOTE[shares]}
        </p>

        {addRounds && (
          <div className="mt-5 rounded-xl border border-gray-200 bg-green-50 px-3 py-3">
            <p className="text-[15px] leading-snug">
              Played a round in {year} you didn't post? Add the course, date and score, and it'll be in your film.
            </p>
            <button type="button" onClick={openAddRounds} className="mt-1 min-h-[44px] font-semibold underline underline-offset-4">
              Add past rounds →
            </button>
            <p className="text-[13px] leading-snug text-gray-600">
              Rounds you add there are saved by the date you played, and nobody gets a notification.
            </p>
          </div>
        )}

        <div className="mt-6 flex gap-2">
          {/* (tapped while the film is made again after a switch: it plays
              as soon as it is ready, and says so meanwhile) */}
          <button
            type="button"
            onClick={() => onWatchAgain?.()}
            aria-busy={replayWaiting ? 'true' : undefined}
            className={secondaryClass}
          >
            {replayWaiting ? 'Getting your film ready…' : 'Watch again'}
          </button>
          <button type="button" onClick={() => onDone?.()} className={secondaryClass}>
            Done
          </button>
        </div>
        <p className="sr-only" aria-live="polite">
          {replayWaiting ? 'Getting your film ready. It plays as soon as it is ready.' : ''}
        </p>
      </div>

      {sheetOpen && poster.url && (
        <SaveSheet
          posterUrl={poster.url}
          alt={`The end of your ${year} film`}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </section>
  )
}
