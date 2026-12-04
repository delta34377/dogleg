import { useEffect, useRef } from 'react'

// The save fallback for iPhones, iPads and the installed app (SPEC 5.6,
// 5.8): when the share sheet can't take the poster, the full-size poster is
// shown as a real <img> so a long press offers "Save to Photos". Never a
// blob URL navigation or <a download> here: in the installed app those open
// a viewer with no way back.
//
// A screen drawn over the film, not a pop-up: no aria-modal (the Feed under
// /recap treats aria-modal elements as its own pop-ups).

// True when the app runs installed (Home Screen) or on iOS / iPadOS
// (including an iPad that says "Macintosh" but has a touch screen)
export function needsSaveSheet() {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null
    if (!nav) return false
    if (nav.standalone === true) return true
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(display-mode: standalone)')?.matches) return true
    const ua = String(nav.userAgent || '')
    if (/iP(hone|ad|od)/.test(ua)) return true
    return /Macintosh/.test(ua) && Number(nav.maxTouchPoints) > 1
  } catch {
    return false
  }
}

// iOS 16 and later say "Save to Photos" on a long press; older ones "Add to Photos"
function photosAction() {
  try {
    const match = /OS (\d+)_\d+(?:_\d+)? like Mac OS X/.exec(String(navigator.userAgent || ''))
    return match && Number(match[1]) < 16 ? 'Add to Photos' : 'Save to Photos'
  } catch {
    return 'Save to Photos'
  }
}

export default function SaveSheet({ posterUrl, onClose, alt = 'Your poster' }) {
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-label="Save the poster"
      className="fixed inset-0 z-[90] flex flex-col bg-white text-gray-900"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col items-center">
        <p className="text-base font-semibold text-center">
          Press and hold the picture, then tap {photosAction()}.
        </p>
        {/* (the poster is white on a white sheet: the ring and shadow, as
            on the end screen, show where the picture to press is) */}
        <img
          src={posterUrl}
          alt={alt}
          className="mt-4 w-auto max-w-full max-h-[78vh] rounded-lg ring-1 ring-gray-200 shadow-lg"
          style={{ WebkitTouchCallout: 'default', WebkitUserSelect: 'auto', userSelect: 'auto' }}
        />
      </div>
      <div className="px-4 pb-4 pt-2">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-green-700 text-white font-semibold"
        >
          Close
        </button>
      </div>
    </div>
  )
}
