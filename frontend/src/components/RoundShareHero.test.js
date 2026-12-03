import { render, screen, fireEvent, act } from '@testing-library/react'
import RoundShareHero from './RoundShareHero'
import { makeRoundShareImage, isAppleTouchDevice } from '../utils/roundShareImage'
import { trackEvent } from '../utils/track'
import { isInAppBrowser } from '../utils/inAppBrowser'

// The round's picture at the top of the post-round screen
// (RoundShareHero.js): drawn straight away, then Share (picture + link, no
// words), Save image and Copy link; today's Share button if it can't be
// drawn. The drawing itself is tested in utils/roundShareImage.test.js:
// here it's swapped for one the test controls.

jest.mock('../utils/roundShareImage', () => ({
  ...jest.requireActual('../utils/roundShareImage'),
  makeRoundShareImage: jest.fn(),
  isAppleTouchDevice: jest.fn(),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../utils/inAppBrowser', () => ({ isInAppBrowser: jest.fn() }))

const URL_LINK = 'https://www.dogleg.io/rounds/K7FX9M?via=tiger&ch=share'

const round = {
  id: 'round-1', short_code: 'K7FX9M', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course',
  date: '2026-11-28T00:00:00', total: 88, holes: [], front9: null, back9: null, coursePars: null,
  dogleg_score: 6.4, achievements: [], photo: null, photo_url: null,
}

// Each draw: a promise the test settles (draws[n].finish() / .fail())
let draws
let urlCount

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
// The same with fake timers: let the promises in flight settle
const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve() })

const renderHero = async (props = {}) => {
  const onFallbackShare = jest.fn()
  const view = render(
    <RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={onFallbackShare} {...props} />
  )
  return { ...view, onFallbackShare }
}

const finishDraw = async (n = draws.length - 1) => {
  await act(async () => draws[n].finish())
}

const shareSheet = (impl = () => Promise.resolve()) => {
  navigator.share = jest.fn(impl)
  navigator.canShare = jest.fn(() => true)
}

beforeEach(() => {
  draws = []
  urlCount = 0
  makeRoundShareImage.mockImplementation((drawnRound, options) => new Promise((resolve, reject) => {
    urlCount += 1
    const url = `blob:picture-${urlCount}`
    draws.push({
      round: drawnRound,
      options,
      finish: () => resolve({ blob: new Blob(['png'], { type: 'image/png' }), url }),
      finishWith: (extra) => resolve({ blob: new Blob(['png'], { type: 'image/png' }), url, ...extra }),
      fail: () => reject(new Error('Canvas unavailable')),
      url,
    })
  }))
  isAppleTouchDevice.mockReturnValue(false)
  isInAppBrowser.mockReturnValue(false)
  URL.createObjectURL = jest.fn(() => 'blob:download')
  URL.revokeObjectURL = jest.fn()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.canShare
  delete navigator.clipboard
  delete URL.createObjectURL
  delete URL.revokeObjectURL
})

it('waits for ready, shows "Making your picture…" while drawing, then the picture', async () => {
  shareSheet()
  const { rerender } = await renderHero({ ready: false })
  await flush()
  expect(makeRoundShareImage).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toHaveTextContent('Making your picture…')
  // The buttons are there (so nothing moves), but off until the picture
  // is drawn; Copy link doesn't need the picture, so it works already
  expect(screen.getByRole('button', { name: 'Share the picture and link' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save image' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeEnabled()

  rerender(<RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await flush()
  expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
  // A draw waits at most 1.5 s for the round's photo
  expect(makeRoundShareImage).toHaveBeenCalledWith(round, { username: 'tiger', printedLink: 'www.dogleg.io/rounds/K7FX9M', photoTimeoutMs: 1500 })
  await finishDraw()

  const img = screen.getByRole('img', { name: 'Your round as a picture to share' })
  expect(img).toHaveAttribute('src', 'blob:picture-1')
  expect(screen.queryByText('Making your picture…')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Share the picture and link' })).toBeEnabled()
  expect(trackEvent).toHaveBeenCalledWith('post_round_image', { status: 'ready' })
})

it('Share sends exactly the picture file and the link (no title, no words); counts a completed share', async () => {
  shareSheet()
  await renderHero()
  await flush()
  await finishDraw()
  fireEvent.click(screen.getByRole('button', { name: 'Share the picture and link' }))
  await flush()

  expect(navigator.share).toHaveBeenCalledTimes(1)
  const payload = navigator.share.mock.calls[0][0]
  expect(Object.keys(payload).sort()).toEqual(['files', 'text'])
  expect(payload.text).toBe(URL_LINK)
  expect(payload.files).toHaveLength(1)
  expect(payload.files[0]).toBeInstanceOf(File)
  expect(payload.files[0].name).toBe('dogleg-round-K7FX9M.png')
  expect(payload.files[0].type).toBe('image/png')
  expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'post_round', method: 'share_sheet' })
})

it('closing the share sheet is not a share; a second tap while it is open is ignored', async () => {
  let close
  shareSheet(() => new Promise((resolve, reject) => { close = () => reject(Object.assign(new Error('closed'), { name: 'AbortError' })) }))
  await renderHero()
  await flush()
  await finishDraw()
  fireEvent.click(screen.getByRole('button', { name: 'Share the picture and link' }))
  fireEvent.click(screen.getByRole('button', { name: 'Share the picture and link' }))
  expect(navigator.share).toHaveBeenCalledTimes(1)
  await act(async () => close())
  expect(trackEvent).not.toHaveBeenCalledWith('round_share', expect.anything())
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('sharing that fails says to try Save image or Copy link', async () => {
  shareSheet(() => Promise.reject(new Error('NotAllowedError')))
  await renderHero()
  await flush()
  await finishDraw()
  fireEvent.click(screen.getByRole('button', { name: 'Share the picture and link' }))
  await flush()
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't open sharing here. Try Save image or Copy link.")
})

it('phones that share pictures: Save image opens the sheet with just the picture on an iPhone', async () => {
  shareSheet()
  isAppleTouchDevice.mockReturnValue(true)
  await renderHero()
  await flush()
  await finishDraw()
  fireEvent.click(screen.getByRole('button', { name: 'Save image' }))
  await flush()
  expect(navigator.share).toHaveBeenCalledWith({ files: [expect.any(File)] })
  expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'post_round', method: 'save_image' })
})

it('no picture sharing, not an iPhone (a computer): Save image downloads it, then Copy link', async () => {
  const clicked = []
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicked.push(this.download) })
  await renderHero()
  await flush()
  await finishDraw()
  expect(screen.queryByRole('button', { name: 'Share the picture and link' })).not.toBeInTheDocument()
  const buttons = screen.getAllByRole('button').map((b) => b.textContent)
  expect(buttons).toEqual(['Save image', 'Copy link'])

  fireEvent.click(screen.getByRole('button', { name: 'Save image' }))
  await flush()
  expect(clicked).toEqual(['dogleg-round-K7FX9M.png'])
  expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'post_round', method: 'save_image' })
})

it('no picture sharing on an iPhone (an in-app browser): Copy link and "press and hold", no Save image', async () => {
  isAppleTouchDevice.mockReturnValue(true)
  await renderHero()
  await flush()
  await finishDraw()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Copy link'])
  expect(screen.getByText('Press and hold the picture to save it.')).toBeInTheDocument()
})

it('inside another app\'s browser without picture sharing (Instagram on Android): Copy link and "press and hold", no download', async () => {
  isInAppBrowser.mockReturnValue(true)
  const clicked = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await renderHero()
  await flush()
  await finishDraw()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Copy link'])
  expect(screen.getByText('Press and hold the picture to save it.')).toBeInTheDocument()
  expect(clicked).not.toHaveBeenCalled()
})

it('Copy link works while the picture is still being drawn (a slow photo)', async () => {
  shareSheet()
  const writeText = jest.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  await renderHero()
  await flush()
  expect(screen.getByText('Making your picture…')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  await flush()
  expect(writeText).toHaveBeenCalledWith(URL_LINK)
  expect(screen.getByRole('button', { name: 'Link copied' })).toBeInTheDocument()
  expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'post_round', method: 'copy_link' })
})

it('Copy link: "Link copied" for 2 seconds; blocked: the link to copy by hand', async () => {
  jest.useFakeTimers()
  const writeText = jest.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  render(<RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(1) })
  await act(async () => draws[0].finish())

  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  await settle()
  expect(writeText).toHaveBeenCalledWith(URL_LINK)
  expect(screen.getByRole('button', { name: 'Link copied' })).toBeInTheDocument()
  expect(trackEvent).toHaveBeenCalledWith('round_share', { from: 'post_round', method: 'copy_link' })
  await act(async () => { jest.advanceTimersByTime(2000) })
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()

  Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true })
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  await settle()
  const box = screen.getByLabelText('Copy this link')
  expect(box).toHaveValue(URL_LINK)
  expect(box).toHaveAttribute('readonly')
  expect(trackEvent).toHaveBeenCalledTimes(2) // the picture, and the one copy that worked
})

it("can't be drawn: no picture, and today's Share button in its place", async () => {
  shareSheet()
  const { onFallbackShare } = await renderHero()
  await flush()
  await act(async () => draws[0].fail())
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  expect(screen.queryByText('Making your picture…')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Share' }))
  expect(onFallbackShare).toHaveBeenCalledTimes(1)
  expect(trackEvent).toHaveBeenCalledWith('post_round_image', { status: 'failed' })
})

it('a failed first picture is reported to the screen (onFailed); alreadyFailed starts on the Share button without drawing or counting again', async () => {
  const onFailed = jest.fn()
  const { unmount } = await renderHero({ onFailed })
  await flush()
  await act(async () => draws[0].fail())
  expect(onFailed).toHaveBeenCalledTimes(1)
  expect(trackEvent.mock.calls.filter(([name]) => name === 'post_round_image')).toEqual([['post_round_image', { status: 'failed' }]])
  unmount()

  // Back from the Share card: the same screen remembers it
  const { onFallbackShare } = await renderHero({ alreadyFailed: true, onFailed })
  await flush()
  expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Making your picture…')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Share' }))
  expect(onFallbackShare).toHaveBeenCalledTimes(1)
  expect(onFailed).toHaveBeenCalledTimes(1)
  expect(trackEvent.mock.calls.filter(([name]) => name === 'post_round_image')).toHaveLength(1)
})

it('a picture that takes over 8 seconds counts as failed', async () => {
  jest.useFakeTimers()
  render(<RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(1) })
  expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
  await act(async () => { jest.advanceTimersByTime(7900) })
  expect(screen.getByText('Making your picture…')).toBeInTheDocument()
  await act(async () => { jest.advanceTimersByTime(200) })
  expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
  // If it turns up after all, it's let go
  await act(async () => draws[0].finish())
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture-1')
})

it('draws again when a photo or the Dogleg Score arrives, keeping the old picture meanwhile', async () => {
  jest.useFakeTimers()
  const { rerender } = render(<RoundShareHero round={{ ...round, dogleg_score: null }} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(1) })
  await act(async () => draws[0].finish())
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:picture-1')

  // The same details: nothing new
  rerender(<RoundShareHero round={{ ...round, dogleg_score: null }} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(500) })
  expect(makeRoundShareImage).toHaveBeenCalledTimes(1)

  // The score, then a photo straight after: one new picture once they settle
  rerender(<RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(100) })
  const withPhoto = { ...round, photo: 'https://example.com/p.jpg', photo_url: 'https://example.com/p.jpg' }
  rerender(<RoundShareHero round={withPhoto} username="tiger" shareUrl={URL_LINK} ready photoStatus="idle" onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(300) })
  expect(makeRoundShareImage).toHaveBeenCalledTimes(2)
  expect(draws[1].round).toEqual(withPhoto)
  // The old picture stays until the new one is ready
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:picture-1')
  await act(async () => draws[1].finish())
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:picture-2')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture-1')
  // Reported once per screen
  expect(trackEvent.mock.calls.filter(([name]) => name === 'post_round_image')).toHaveLength(1)
})

it('a later picture that fails keeps the one on screen', async () => {
  jest.useFakeTimers()
  const { rerender } = render(<RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(1) })
  await act(async () => draws[0].finish())
  rerender(<RoundShareHero round={{ ...round, dogleg_score: 8.1 }} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await act(async () => { jest.advanceTimersByTime(300) })
  await act(async () => draws[1].fail())
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:picture-1')
  expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
})

it('lets go of the picture when the screen closes', async () => {
  const { unmount } = await renderHero()
  await flush()
  await finishDraw()
  unmount()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture-1')
})

it('a photo that was late: drawn once more with a longer wait, the first picture staying meanwhile', async () => {
  shareSheet()
  const withPhoto = { ...round, photo: 'https://example.com/p.jpg' }
  render(<RoundShareHero round={withPhoto} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await flush()
  expect(draws[0].options.photoTimeoutMs).toBe(1500)
  // Drawn without the photo (it didn't load in 1.5 s): shown, and usable
  await act(async () => draws[0].finishWith({ photo: 'missing' }))
  expect(screen.getByRole('img', { name: 'Your round as a picture to share' })).toHaveAttribute('src', 'blob:picture-1')
  expect(screen.getByRole('button', { name: 'Share the picture and link' })).toBeEnabled()
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
  expect(makeRoundShareImage).toHaveBeenCalledTimes(2)
  expect(draws[1].options.photoTimeoutMs).toBe(6000)
  expect(screen.getByRole('img', { name: 'Your round as a picture to share' })).toHaveAttribute('src', 'blob:picture-1')
  // Still missing: no third try
  await act(async () => draws[1].finishWith({ photo: 'missing' }))
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
  expect(makeRoundShareImage).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('img', { name: 'Your round as a picture to share' })).toHaveAttribute('src', 'blob:picture-2')
  expect(trackEvent.mock.calls.filter(([name]) => name === 'post_round_image')).toHaveLength(1)
})

it('a photo that made it in time: no extra draw', async () => {
  render(<RoundShareHero round={{ ...round, photo: 'https://example.com/p.jpg' }} username="tiger" shareUrl={URL_LINK} ready onFallbackShare={jest.fn()} />)
  await flush()
  await act(async () => draws[0].finishWith({ photo: 'drawn' }))
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
  expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
})

it('a photo on its way: a dark layer on the picture says so', async () => {
  const { rerender } = await renderHero()
  await flush()
  await finishDraw()
  rerender(<RoundShareHero round={round} username="tiger" shareUrl={URL_LINK} ready photoStatus="uploading" onFallbackShare={jest.fn()} />)
  expect(screen.getByRole('status')).toHaveTextContent('Adding your photo…')
})

it('disabled (the screen is leaving): every button is off', async () => {
  shareSheet()
  await renderHero({ disabled: true })
  await flush()
  await finishDraw()
  expect(screen.getByRole('button', { name: 'Share the picture and link' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save image' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeDisabled()
})
