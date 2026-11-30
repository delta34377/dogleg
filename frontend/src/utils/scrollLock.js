// Stops the page behind a pop-up from scrolling, safely when pop-ups sit on
// top of each other (the "This week" sheet with "How the card works" over
// it). Every pop-up takes its own lock and gives it back when it closes; the
// page scrolls again only once the last one has let go, whatever order they
// close in. (Each pop-up used to save and put back body's overflow itself:
// when the sheet and the pop-up on top of it closed together, the second
// one put back the "hidden" it had saved, and the whole app stayed stuck.)
//
//   const unlock = lockBodyScroll()   // when it opens
//   unlock()                          // when it closes (safe to call twice)

let holders = 0
let before = ''

export function lockBodyScroll() {
  if (typeof document === 'undefined' || !document.body) return () => {}
  if (holders === 0) before = document.body.style.overflow
  holders += 1
  document.body.style.overflow = 'hidden'

  let released = false
  return () => {
    if (released) return
    released = true
    holders = Math.max(0, holders - 1)
    if (holders === 0) document.body.style.overflow = before
  }
}
