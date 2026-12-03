import { fireEvent, render, screen, within } from '@testing-library/react'
import SaveSheet, { needsSaveSheet } from './SaveSheet'

// The save fallback for iPhones, iPads and the installed app: the poster as
// a real picture to press and hold, never a download or a blob page.

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'

afterEach(() => {
  jest.restoreAllMocks()
  delete navigator.standalone
  delete navigator.maxTouchPoints
  delete window.matchMedia
})

// (jsdom has no maxTouchPoints: it is set on the navigator object itself)
function as(ua, { touchPoints = 0 } = {}) {
  jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  Object.defineProperty(navigator, 'maxTouchPoints', { value: touchPoints, configurable: true })
}

describe('needsSaveSheet', () => {
  test('iPhones and iPads (an iPad can say "Macintosh" but has a touch screen)', () => {
    as(IPHONE)
    expect(needsSaveSheet()).toBe(true)
    as(IPAD_AS_MAC, { touchPoints: 5 })
    expect(needsSaveSheet()).toBe(true)
  })

  test('a Mac or an Android browser: no (they download)', () => {
    as(IPAD_AS_MAC, { touchPoints: 0 })
    expect(needsSaveSheet()).toBe(false)
    as(ANDROID, { touchPoints: 5 })
    expect(needsSaveSheet()).toBe(false)
  })

  test('the installed app, anywhere', () => {
    as(ANDROID)
    window.matchMedia = jest.fn((q) => ({ matches: q === '(display-mode: standalone)' }))
    expect(needsSaveSheet()).toBe(true)
    delete window.matchMedia
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    expect(needsSaveSheet()).toBe(true)
  })

  test('never throws', () => {
    jest.spyOn(navigator, 'userAgent', 'get').mockImplementation(() => { throw new Error('nope') })
    expect(needsSaveSheet()).toBe(false)
  })
})

describe('the sheet', () => {
  test('the full-size poster to press and hold, and Close', () => {
    as(IPHONE)
    const onClose = jest.fn()
    render(<SaveSheet posterUrl="blob:poster" alt="The end of your 2026 film" onClose={onClose} />)
    const sheet = screen.getByRole('dialog', { name: 'Save the poster' })
    // not a pop-up the Feed would close (no aria-modal)
    expect(sheet).not.toHaveAttribute('aria-modal')
    expect(sheet).toHaveTextContent('Press and hold the picture, then tap Save to Photos.')
    const img = screen.getByRole('img', { name: 'The end of your 2026 film' })
    expect(img).toHaveAttribute('src', 'blob:poster')
    // the long press must work on this picture (jsdom keeps the vendor
    // property on the style object without serializing it)
    expect(img.style.WebkitTouchCallout).toBe('default')
    // the white poster on the white sheet has a visible edge (as on the end screen)
    expect(img).toHaveClass('ring-1', 'ring-gray-200', 'shadow-lg')
    expect(within(sheet).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
