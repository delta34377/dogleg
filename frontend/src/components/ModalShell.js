import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { lockBodyScroll } from '../utils/scrollLock'

// Shared modal mechanics: renders into a portal at document.body (so a modal
// opened from inside a card can't be clipped or inherit card styles), closes
// on Escape and backdrop tap, and locks body scroll while open (the shared
// lock in utils/scrollLock.js, so a modal over another pop-up, like "How the
// card works" over the "This week" sheet, never leaves the page stuck).
// Panels are rounded-2xl + shadow-xl — the app's "floating layer" treatment,
// one step above cards (rounded-xl + shadow-sm).
//
// Optional:
//   labelledBy   the id of the modal's title, so screen readers name it
//   focusOnOpen  move focus into the panel when it opens (unless something
//                inside already took it) and back to what had it when it
//                closes
//   panelProps   extra attributes for the panel (e.g. data-weekly-sheet,
//                which marks a pop-up that belongs to the "This week" sheet)
function ModalShell({
  onClose, children, maxWidth = 'max-w-sm', panelClassName = '', labelledBy, focusOnOpen = false, panelProps = {},
}) {
  const panelRef = useRef(null)

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const unlock = lockBodyScroll()

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      unlock()
    }
  }, [onClose])

  // Focus in on open, and back out on close (only when asked: most modals
  // here have always left focus alone)
  useEffect(() => {
    if (!focusOnOpen) return undefined
    const panel = panelRef.current
    const opener = document.activeElement
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
    return () => {
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
    }
  }, [focusOnOpen])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in"
      onClick={(e) => { e.stopPropagation(); onClose() }}
    >
      <div
        {...panelProps}
        ref={panelRef}
        className={`bg-white rounded-2xl shadow-xl w-full ${maxWidth} max-h-[90vh] overflow-y-auto text-left outline-none animate-modal-pop ${panelClassName}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={focusOnOpen ? -1 : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}

export default ModalShell
