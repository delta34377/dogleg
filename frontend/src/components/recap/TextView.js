import { useEffect, useRef } from 'react'

// "Show as text" (SPEC 2.9, 5.5): the film's captions, one per part, as a
// plain list over the paused film. For screen readers, for anyone who
// prefers to read, and for a quick look without the motion. The captions
// come from the plan (recap/plan.js), so they say exactly what the film
// draws.
export default function TextView({ captions = [], onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        // close the text, not the film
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
      aria-labelledby="film-text-heading"
      className="absolute inset-0 z-20 flex flex-col bg-[#10291C] text-[#F3EEDF]"
    >
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5">
        <div className="max-w-sm mx-auto">
          <h2 id="film-text-heading" className="text-lg font-semibold">The film as text</h2>
          <ol className="mt-4 space-y-3 list-decimal pl-5 text-base leading-snug">
            {captions.map((caption, i) => (
              <li key={i}>{caption}</li>
            ))}
          </ol>
        </div>
      </div>
      <div className="px-5 pb-4 pt-2">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="w-full max-w-sm mx-auto block min-h-[44px] rounded-xl bg-[#F3EEDF] text-[#12301F] font-semibold"
        >
          Back to the film
        </button>
      </div>
    </div>
  )
}
