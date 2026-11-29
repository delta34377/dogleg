import { useEffect, useRef, useState } from 'react'
import { prepareRoundPhoto } from '../utils/roundPhoto'
import { roundsService } from '../services/roundsService'
import { trackEvent } from '../utils/track'

// Adding a photo to a round that's already posted: from the dashed tile and
// the "Add photo" / "Change photo" menu item on your own round card
// (RoundCard.js), and the "Add a photo" tile right after posting
// (PostRoundModal.js). Rounds with a photo get far more attention in the
// feed, so this makes it one tap at any point, not only while entering the
// score.
//
// The pipeline is the same one ScoreEntry uses: every photo is re-encoded in
// the browser first (utils/roundPhoto.js), which strips its hidden location
// data, and only that clean copy is uploaded (roundsService.setRoundPhoto).

const PICK_ERROR = "We couldn't read that photo. Try a JPG or PNG."
const UPLOAD_ERROR = "Your photo didn't upload. Check your connection and try again."
const SAVE_ERROR = "We couldn't add the photo to this round. Try again in a moment."

export const PHOTO_STATUS_TEXT = {
  preparing: 'Getting your photo ready…',
  uploading: 'Adding your photo…',
}

// Returns:
//   inputProps  - spread onto a hidden <input>, rendered once by the caller
//   openPicker  - opens the phone's photo picker (call it inside a tap)
//   status      - 'idle', 'preparing' (re-encoding) or 'uploading'
//   busy, error
//   whenIdle()  - a promise that settles once a running upload finishes, so
//                 a "Done" button can wait for the photo before moving on
// onSaved(photoUrl) runs after the round points at the new photo. source is
// a fixed word for analytics ("card", "post_round"), never personal data.
export function useRoundPhotoUpload({ roundId, source, onSaved }) {
  const inputRef = useRef(null)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState(null)
  const mountedRef = useRef(true)
  const busyRef = useRef(false)          // one photo at a time
  const pendingRef = useRef(null)        // the upload that's running, if any
  const onSavedRef = useRef(onSaved)

  useEffect(() => {
    onSavedRef.current = onSaved
  }, [onSaved])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // State updates only while the screen is still there. The upload itself
  // carries on if the golfer moves on: they picked a photo, so it should
  // land on the round.
  const whileMounted = (update) => {
    if (mountedRef.current) update()
  }

  const openPicker = () => {
    if (busyRef.current) return
    setError(null)
    // The picker only opens from inside a tap, so this must not wait for
    // anything first
    inputRef.current?.click()
  }

  const handleChange = (event) => {
    const input = event.target
    const original = input.files?.[0]
    input.value = '' // so picking the same file again still triggers onChange
    if (!original || busyRef.current) return
    busyRef.current = true

    const run = (async () => {
      whileMounted(() => {
        setError(null)
        setStatus('preparing')
      })

      let clean
      try {
        clean = await prepareRoundPhoto(original)
      } catch (err) {
        // Never fall back to the original file: it still has the location data
        console.error('Photo processing error:', err)
        whileMounted(() => setError(PICK_ERROR))
        return false
      }

      whileMounted(() => setStatus('uploading'))
      let result
      try {
        result = await roundsService.setRoundPhoto(roundId, clean)
      } catch (err) {
        result = { data: null, error: err, stage: 'round' }
      }
      if (result?.error || !result?.data?.photo_url) {
        console.error('Could not add the photo:', result?.error)
        whileMounted(() => setError(result?.stage === 'photo' ? UPLOAD_ERROR : SAVE_ERROR))
        return false
      }

      trackEvent('round_photo_added', { source })
      try {
        onSavedRef.current?.(result.data.photo_url)
      } catch (err) {
        console.error('Could not show the new photo:', err)
      }
      return true
    })()

    pendingRef.current = run.finally(() => {
      busyRef.current = false
      pendingRef.current = null
      whileMounted(() => setStatus('idle'))
    })
  }

  return {
    inputProps: {
      ref: inputRef,
      type: 'file',
      accept: 'image/*',
      onChange: handleChange,
      // sr-only (not display:none): some phones won't open a hidden picker
      className: 'sr-only',
      tabIndex: -1,
      'aria-label': 'Choose a photo from this round',
    },
    openPicker,
    status,
    busy: status !== 'idle',
    error,
    whenIdle: () => pendingRef.current || Promise.resolve(null),
  }
}

// The dashed "add a photo" tile. The caller renders the hidden input from
// useRoundPhotoUpload and passes its openPicker / status / error here.
export function AddPhotoTile({ onPick, status = 'idle', error = null, title, hint = null, tall = false }) {
  const busy = status !== 'idle'
  return (
    <div>
      <button
        type="button"
        onClick={onPick}
        disabled={busy}
        aria-busy={busy}
        className={`w-full flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-green-300 bg-green-50/60 px-4 text-center transition hover:border-green-400 hover:bg-green-50 active:scale-[0.99] disabled:cursor-wait ${
          tall ? 'py-7' : 'py-5'
        }`}
      >
        {busy ? (
          <span className="text-sm font-medium text-gray-600 animate-pulse">{PHOTO_STATUS_TEXT[status]}</span>
        ) : (
          <>
            <span className="text-base font-semibold text-green-800">{title}</span>
            {hint && <span className="text-xs text-gray-500">{hint}</span>}
          </>
        )}
      </button>
      {error && <p className="text-xs text-red-600 mt-1" role="alert">{error}</p>}
    </div>
  )
}
