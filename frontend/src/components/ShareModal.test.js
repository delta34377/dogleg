import { render, waitFor, screen, fireEvent, act } from '@testing-library/react'
import ShareModal from './ShareModal'
import { trackEvent } from '../utils/track'

// The share image is drawn on a <canvas>, which jsdom doesn't implement.
// These tests swap in a canvas that records the text drawn on it, which is
// enough to check the "(+14)" next to the score.
let mockAuth = { user: null }
jest.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

let drawnText
let originalImage

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

function recordingContext() {
  const state = {}
  return new Proxy(state, {
    get(target, prop) {
      if (prop === 'fillText') return (text) => drawnText.push(String(text))
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 8 })
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} })
      if (prop in target) return target[prop]
      return () => {} // every other drawing call does nothing
    },
  })
}

beforeEach(() => {
  mockAuth = { user: null }
  drawnText = []
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => recordingContext())
  jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/png;base64,')
  jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'])))
  // Images (the logo) "fail" straight away, so the image falls back to text
  // The preview is the drawn PNG's object URL (utils/roundShareImage.js)
  URL.createObjectURL = jest.fn(() => 'blob:preview')
  URL.revokeObjectURL = jest.fn()
  originalImage = global.Image
  global.Image = class {
    set src(value) {
      this._src = value
      setTimeout(() => this.onerror && this.onerror(new Error('no images in tests')), 0)
    }
    get src() { return this._src }
  }
})

afterEach(() => {
  global.Image = originalImage
  delete URL.createObjectURL
  delete URL.revokeObjectURL
  jest.restoreAllMocks()
})

// What PostRoundModal passes for an 18-hole Quick Score (42 + 44) on a
// nine-hole course: the database stores the nine's par (36) as the round's
// par and the nine's card padded with nulls (ENTRY-3)
const eighteenOnANineHoleCourse = {
  id: 'round-1',
  short_code: 'ABC123',
  user_id: 'user-1',
  course_name: 'Little Links',
  date: '2026-07-04',
  front9: 42,
  back9: 44,
  total: 86,
  par: 36,
  holes_played: 18,
  holes: [],
  coursePars: [4, 4, 3, 5, 4, 4, 3, 5, 4, ...Array(9).fill(null)],
}

it('the share image shows vs par against twice the nine par on a nine-hole course', async () => {
  render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)

  await waitFor(() => expect(drawnText).toContain('86'))
  await waitFor(() => expect(drawnText).toContain('(+14)'))
  // Next to the big score and in the VS PAR tile of the bottom panel
  expect(drawnText).toContain('+14')
  expect(drawnText).not.toContain('(+50)')
  expect(drawnText).not.toContain('+50')
})

it('a normal 18-hole round still reads against the course par', async () => {
  const round = { ...eighteenOnANineHoleCourse, front9: 40, back9: 39, total: 79, par: 72, coursePars: null }
  render(<ShareModal round={round} username="alex_fairway" onClose={() => {}} />)

  await waitFor(() => expect(drawnText).toContain('(+7)'))
})

describe('Copy for group chat', () => {
  // 18 holes, hole by hole, on a par-36 nine-hole course played twice
  const holeByHole = {
    ...eighteenOnANineHoleCourse,
    dogleg_score: 6.1,
    //       par: 4  4  3  5  4  4  3  5  4
    holes: [4, 5, 3, 4, 6, 4, 4, 7, 5, // 42
            5, 4, 4, 5, 6, 4, 3, 7, 6], // 44
  }

  const setClipboard = (clipboard) => {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
  }

  afterEach(() => {
    delete navigator.clipboard
  })

  it('copies the round with an emoji scorecard and says Copied', async () => {
    const writeText = jest.fn(() => Promise.resolve())
    setClipboard({ writeText })
    render(<ShareModal round={holeByHole} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy for group chat' }))

    expect(await screen.findByText('Copied')).toBeInTheDocument()
    // Signed out here, so it's someone else's round: it names the golfer
    expect(writeText).toHaveBeenCalledWith(
      'Dogleg · @alex_fairway · Little Links · 86 (+14) · 🐶 6.1/10\n' +
      '🟩🟨🟩🟦🟥🟩🟨🟥🟨\n' +
      '🟨🟩🟨🟩🟥🟩🟩🟥🟥\n' +
      `${window.location.origin}/rounds/ABC123`
    )
  })

  it('no hole scores: just the numbers and the link', async () => {
    const writeText = jest.fn(() => Promise.resolve())
    setClipboard({ writeText })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy for group chat' }))
    await screen.findByText('Copied')
    expect(writeText).toHaveBeenCalledWith(`Dogleg · @alex_fairway · Little Links · 86 (+14)\n${window.location.origin}/rounds/ABC123`)
  })

  it('copying blocked: the text shows in a box to copy by hand', async () => {
    setClipboard({ writeText: jest.fn(() => Promise.reject(new Error('NotAllowedError'))) })
    render(<ShareModal round={holeByHole} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy for group chat' }))

    const box = await screen.findByLabelText('Copy this into your group chat')
    expect(box).toHaveAttribute('readonly')
    expect(box.value).toMatch(/^Dogleg · @alex_fairway · Little Links · 86 \(\+14\)/)
    expect(box.value.split('\n')).toHaveLength(4)
  })

  it('no clipboard at all (an old in-app browser): the box too', async () => {
    render(<ShareModal round={holeByHole} username="alex_fairway" onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy for group chat' }))
    expect(await screen.findByLabelText('Copy this into your group chat')).toBeInTheDocument()
  })
})

describe('the round link names whoever shares it', () => {
  const setClipboard = (clipboard) => {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
  }

  afterEach(() => {
    delete navigator.clipboard
    delete navigator.share
  })

  it('signed in: Copy Link gives /rounds/<code>?via=<you>&ch=share, even for a friend\'s round', async () => {
    mockAuth = { user: { id: 'mike-id' }, profile: { id: 'mike-id', username: 'mike' } }
    const writeText = jest.fn(() => Promise.resolve())
    setClipboard({ writeText })
    // user-1's round, shared by mike
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy Link' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/rounds/ABC123?via=mike&ch=share`))
  })

  it('the group chat text carries the same link', async () => {
    mockAuth = { user: { id: 'mike-id' }, profile: { id: 'mike-id', username: 'mike' } }
    const writeText = jest.fn(() => Promise.resolve())
    setClipboard({ writeText })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy for group chat' }))
    await screen.findByText('Copied')
    expect(writeText.mock.calls[0][0]).toMatch(/\/rounds\/ABC123\?via=mike&ch=share$/)
  })

  it('signed out: the plain round link, and no Invite button', async () => {
    const writeText = jest.fn(() => Promise.resolve())
    setClipboard({ writeText })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy Link' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/rounds/ABC123`))
    expect(screen.queryByRole('button', { name: 'Invite friends' })).not.toBeInTheDocument()
  })

  it('the share image prints the round\'s own short link', async () => {
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    // (the logo doesn't load in tests, so this is the text-only header)
    await waitFor(() => expect(drawnText).toContain('🏌️ www.dogleg.io/rounds/ABC123'))
    expect(drawnText.join(' ')).not.toMatch(/via=/)
  })

  it('with the logo (as in the app), the header prints the same short link', async () => {
    // This time images load
    global.Image = class {
      set src(value) {
        this._src = value
        setTimeout(() => this.onload && this.onload(), 0)
      }
      get src() { return this._src }
    }
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    await waitFor(() => expect(drawnText).toContain('www.dogleg.io/rounds/ABC123'))
    expect(drawnText).not.toContain('dogleg.io')
    expect(drawnText).not.toContain('🏌️ www.dogleg.io/rounds/ABC123')
  })

  it('signed in: an Invite friends button shares the invite link with channel share', async () => {
    mockAuth = { user: { id: 'mike-id' }, profile: { id: 'mike-id', username: 'mike' } }
    const share = jest.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: 'Invite friends' }))
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({
      url: `${window.location.origin}/join/mike?ch=share`,
    })))
  })
})

describe('the picture (drawn by utils/roundShareImage.js) and Share Image', () => {
  afterEach(() => {
    delete navigator.share
    delete navigator.canShare
    delete navigator.clipboard
  })

  it('previews the same PNG it shares, and lets it go when the card closes', async () => {
    const { unmount } = render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    const preview = await screen.findByRole('img', { name: 'Preview' })
    expect(preview).toHaveAttribute('src', 'blob:preview')
    // One drawing, at full size
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('waits up to 20 s for a slow photo (the post-round screen waits 4 s), so the photo stays on the picture', async () => {
    jest.useFakeTimers()
    // The logo fails at once; the photo answers only after 10 s
    global.Image = class {
      set src(value) {
        this._src = value
        const slow = String(value).includes('photo.jpg')
        setTimeout(() => (slow ? this.onload && this.onload() : this.onerror && this.onerror(new Error('no logo'))), slow ? 10000 : 0)
      }
      get src() { return this._src }
    }
    try {
      render(<ShareModal round={{ ...eighteenOnANineHoleCourse, photo: 'https://example.com/photo.jpg' }} username="alex_fairway" onClose={() => {}} />)
      for (let i = 0; i < 6; i += 1) await act(async () => { jest.advanceTimersByTime(1000) })
      // Past the post-round screen's 4 s: still waiting for the photo
      expect(URL.createObjectURL).not.toHaveBeenCalled()
      for (let i = 0; i < 6; i += 1) await act(async () => { jest.advanceTimersByTime(1000) })
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })

  it('"Preview unavailable" when it can\'t be drawn', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    HTMLCanvasElement.prototype.getContext.mockImplementation(() => null)
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument()
    // Nothing to share as a picture: no Share Image (it would do nothing),
    // and the link buttons still work
    expect(screen.queryByRole('button', { name: /Share Image/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Share directly to Instagram|Download image to share/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Copy Link/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Copy for group chat/ })).toBeEnabled()
  })

  it('Share Image sends the picture and the link only: no title, no sentence', async () => {
    mockAuth = { user: { id: 'user-1' }, profile: { id: 'user-1', username: 'alex_fairway' } }
    const share = jest.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: jest.fn(() => true), configurable: true })
    const onClose = jest.fn()
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={onClose} />)
    await screen.findByRole('img', { name: 'Preview' })
    fireEvent.click(screen.getByRole('button', { name: /Share Image/ }))
    await flush()

    expect(share).toHaveBeenCalledTimes(1)
    const payload = share.mock.calls[0][0]
    expect(Object.keys(payload).sort()).toEqual(['files', 'text'])
    expect(payload.text).toBe(`${window.location.origin}/rounds/ABC123?via=alex_fairway&ch=share`)
    expect(payload.files[0].name).toBe('dogleg-round-ABC123.png')
    expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'share_modal', method: 'share_sheet' })
    expect(onClose).toHaveBeenCalled()
  })

  it('closing the share sheet is not a share and not an error', async () => {
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {})
    Object.defineProperty(navigator, 'share', {
      value: jest.fn(() => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' }))), configurable: true,
    })
    Object.defineProperty(navigator, 'canShare', { value: jest.fn(() => true), configurable: true })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    await screen.findByRole('img', { name: 'Preview' })
    fireEvent.click(screen.getByRole('button', { name: /Share Image/ }))
    await flush()
    expect(trackEvent).not.toHaveBeenCalledWith('round_share', expect.anything())
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('no picture sharing (a computer): downloads it', async () => {
    const clicked = []
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicked.push(this.download) })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    await screen.findByRole('img', { name: 'Preview' })
    fireEvent.click(screen.getByRole('button', { name: /Share Image/ }))
    await flush()
    expect(clicked).toEqual(['dogleg-round-ABC123.png'])
    expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'share_modal', method: 'save_image' })
  })

  it('Copy Link counts as a share (which button, nothing else)', async () => {
    const writeText = jest.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<ShareModal round={eighteenOnANineHoleCourse} username="alex_fairway" onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy Link' }))
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'share_modal', method: 'copy_link' }))
  })
})
