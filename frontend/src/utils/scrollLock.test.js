import { lockBodyScroll } from './scrollLock'

// The shared "page behind doesn't scroll" lock (utils/scrollLock.js): the
// page scrolls again only once every pop-up has let go, in any order.

afterEach(() => {
  document.body.style.overflow = ''
})

test('one pop-up: locked while open, back to how it was after', () => {
  const unlock = lockBodyScroll()
  expect(document.body.style.overflow).toBe('hidden')
  unlock()
  expect(document.body.style.overflow).toBe('')
})

test('a pop-up on top of another, closing together in either order: the page always scrolls again', () => {
  // The sheet, then "How the card works" on top; the sheet lets go first
  // (what React does when both close at once: the parent's cleanup first)
  let sheet = lockBodyScroll()
  let howto = lockBodyScroll()
  sheet()
  expect(document.body.style.overflow).toBe('hidden')
  howto()
  expect(document.body.style.overflow).toBe('')

  // The other way round
  sheet = lockBodyScroll()
  howto = lockBodyScroll()
  howto()
  expect(document.body.style.overflow).toBe('hidden')
  sheet()
  expect(document.body.style.overflow).toBe('')
})

test('letting go twice is harmless', () => {
  const sheet = lockBodyScroll()
  const howto = lockBodyScroll()
  howto()
  howto()
  expect(document.body.style.overflow).toBe('hidden')
  sheet()
  expect(document.body.style.overflow).toBe('')
})

test('whatever the page had before comes back', () => {
  document.body.style.overflow = 'auto'
  const unlock = lockBodyScroll()
  expect(document.body.style.overflow).toBe('hidden')
  unlock()
  expect(document.body.style.overflow).toBe('auto')
})
