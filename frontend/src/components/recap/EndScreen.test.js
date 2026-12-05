import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import EndScreen from './EndScreen'
import FilmView from './FilmView'
import { isRecapSeason, recapYearFor } from '../../services/recapService'
import { trackEvent } from '../../utils/track'
import { probeVideo, exportFilm } from '../../recap/film/exportFilm'
import { renderPoster } from '../../recap/film/poster'
import { loadPersona } from '../../recap/__fixtures__/personas'
import { rawWithPhotos } from '../../recap/__fixtures__/photos'
import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../../recap/normalizeWrap'
import { loadPhotos, releasePhotos, warmPhotos } from '../../recap/film/photoLoader'
import { installCanvasMock } from '../../recap/__fixtures__/recordingCtx'

// The end screen: the poster, the switches, the share buttons and their
// fallbacks. First on its own (props in, taps out), then inside the real
// film (FilmView with the real engine and persona data), where a switch
// makes the one film again (the poster, the video and what Watch again
// plays) and the video is made (exportFilm and renderPoster are mocked:
// the engine has their own tests).
jest.mock('../../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../../utils/monitoring', () => ({ reportError: jest.fn() }))
jest.mock('../../services/recapService', () => ({
  ...jest.requireActual('../../services/recapService'),
  isRecapSeason: jest.fn(),
  recapYearFor: jest.fn(),
}))
jest.mock('../../recap/film/exportFilm', () => ({ probeVideo: jest.fn(), exportFilm: jest.fn(), preloadEncoder: jest.fn(() => Promise.resolve(true)) }))
jest.mock('../../recap/film/poster', () => ({ renderPoster: jest.fn() }))
// (the photos part's photos "load" at once, without a network)
jest.mock('../../recap/film/photoLoader', () => ({
  ...jest.requireActual('../../recap/film/photoLoader'),
  loadPhotos: jest.fn(),
  warmPhotos: jest.fn(),
  releasePhotos: jest.fn(),
}))

const LINK = 'https://www.dogleg.io/j/alex_fairway/r'
const PNG = new Blob(['png'], { type: 'image/png' })
const MP4 = new File(['mp4'], 'dogleg-2026.mp4', { type: 'video/mp4' })
const READY_POSTER = { status: 'ready', blob: PNG, url: 'blob:poster' }
const ALL_LISTED = { courseNames: true, map: true, handicap: true }
const ALL_ON = { courseNames: true, map: true, handicap: true }

let canvasMock
let originalImage

function setNavigator({ share, canShare, clipboard } = {}) {
  Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true })
  Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true, writable: true })
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true, writable: true })
}

function setUserAgent(ua) {
  jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
}

beforeEach(() => {
  canvasMock = installCanvasMock()
  isRecapSeason.mockReturnValue(true)
  recapYearFor.mockReturnValue(2026)
  setNavigator()
  // the logo "fails" at once
  originalImage = global.Image
  global.Image = class {
    set src(value) {
      this._src = value
      setTimeout(() => this.onerror && this.onerror(new Error('no images in tests')), 0)
    }
  }
  let n = 0
  URL.createObjectURL = jest.fn(() => `blob:poster-${++n}`)
  URL.revokeObjectURL = jest.fn()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.useRealTimers()
  global.Image = originalImage
  delete navigator.share
  delete navigator.canShare
  delete navigator.clipboard
  canvasMock.restore()
  jest.restoreAllMocks()
})

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}{location.search} {JSON.stringify(location.state)}</p>
}

function renderEnd(props = {}) {
  const handlers = {
    onToggle: jest.fn(),
    onWatchAgain: jest.fn(),
    onDone: jest.fn(),
    onMakeAgain: jest.fn(),
    onTryVideoAgain: jest.fn(),
  }
  const all = {
    year: 2026,
    toggles: ALL_ON,
    listed: ALL_LISTED,
    poster: READY_POSTER,
    video: { status: 'off', progress: 0, file: null, res: null },
    link: LINK,
    filmRounds: [{ on: '2026-03-07', course: 'Papago', score: 93 }],
    endCaption: "That's my 2026. Make your own year in golf at www.dogleg.io/j/alex_fairway/r.",
    ...handlers,
    ...props,
  }
  const utils = render(
    <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/recap" element={<EndScreen {...all} />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>,
  )
  return { ...handlers, ...utils, props: all }
}

const primary = () => screen.getByRole('button', { name: /^(Save or share (your video|the poster)|Getting your video ready… \d+%)$/ })

describe('on its own', () => {
  test('the real poster, at full size, with the end of the film as its description', () => {
    renderEnd()
    expect(screen.getByRole('heading', { name: 'Your 2026 film' })).toBeInTheDocument()
    const img = screen.getByRole('img', { name: "The end of your 2026 film: That's my 2026. Make your own year in golf at www.dogleg.io/j/alex_fairway/r." })
    expect(img).toHaveAttribute('src', 'blob:poster')
    expect(screen.getByText('What you share is this film as you set it here, private rounds included: their course, day, scorecard, photo and map pin. Watch again to see it. Apart from what your photos show, it never shows other golfers. Nothing is posted unless you share it.')).toBeInTheDocument()
    expect(screen.getByText(/Posting to Instagram\? Save the video \(or the poster\), then post it from Instagram, and add your link with the Link sticker\./)).toBeInTheDocument()
  })

  // Where no video can be made, only the poster (the film's last frame) is
  // shared: the legend, the note and the Instagram line never promise a
  // video, and the Photos line says the photos are never in the poster
  // (review of the one film)
  test.each([
    ['the video setting off, or the lite film', { videoPossible: false }],
    ['a phone that can\'t make one', { video: { status: 'unsupported', progress: 0, file: null, res: null } }],
    ['a video that failed', { video: { status: 'failed', progress: 0, file: null, res: null } }],
  ])('poster only (%s): the end screen says what is shared is the poster', (_, props) => {
    renderEnd({ listed: { ...ALL_LISTED, photos: true }, ...props })
    expect(screen.getByRole('group', { name: 'In your film' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'In your video and poster' })).not.toBeInTheDocument()
    expect(screen.getByText('What you share is the poster, the last frame of this film as you set it here: your numbers, private rounds included, never a course, a day or a photo. Watch again to see the film. It never shows other golfers. Nothing is posted unless you share it.')).toBeInTheDocument()
    expect(screen.getByText(/^Posting to Instagram\? Save the poster, then post it from Instagram, and add your link with the Link sticker\./)).toBeInTheDocument()
    expect(screen.getByText('In the film only, never the poster. A photo can show where you played, or who with.')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Save the video|scorecard, photo and map pin|Video only\./)
  })

  test('a video on its way or ready: the end screen says the video and the poster', () => {
    for (const video of [
      { status: 'probing', progress: 0, file: null, res: null },
      { status: 'encoding', progress: 0.4, file: null, res: null },
      { status: 'ready', progress: 1, file: MP4, res: 1080 },
    ]) {
      const { unmount } = renderEnd({ video })
      expect(screen.getByRole('group', { name: 'In your video and poster' })).toBeInTheDocument()
      expect(screen.getByText(/^Posting to Instagram\? Save the video \(or the poster\)/)).toBeInTheDocument()
      unmount()
    }
  })

  // "Watch again" tapped while the film is made again after a switch: the
  // button says so (busy), and a polite line tells a screen reader (review
  // of the one film: the tap looked dead for seconds)
  test('Watch again while the film is made again: busy, and says so', () => {
    const { onWatchAgain, rerender, props } = renderEnd()
    const again = screen.getByRole('button', { name: 'Watch again' })
    expect(again).not.toHaveAttribute('aria-busy')
    fireEvent.click(again)
    expect(onWatchAgain).toHaveBeenCalledTimes(1)
    rerender(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/recap" element={<EndScreen {...props} replayWaiting />} />
        </Routes>
      </MemoryRouter>,
    )
    const busy = screen.getByRole('button', { name: 'Getting your film ready…' })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Getting your film ready. It plays as soon as it is ready.')).toBeInTheDocument()
  })

  test('the share buttons come right under the poster, before the switches (above the fold on a small phone)', () => {
    renderEnd({ video: { status: 'failed', progress: 0, file: null, res: null } })
    const img = screen.getByRole('img', { name: /^The end of your 2026 film/ })
    const actions = screen.getByTestId('end-share-actions')
    // (a video that failed: only the poster is shared)
    const fieldset = screen.getByRole('group', { name: 'In your film' })
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(img, actions)).toBe(true)
    expect(actions).toContainElement(primary())
    expect(follows(actions, fieldset)).toBe(true)
    // the poster leaves room for them: never taller than the screen minus 260 px
    expect(img.className).toContain('max-h-[58vh]')
    expect(img.className).toContain('supports-[height:100dvh]:max-h-[min(58vh,calc(100dvh-260px))]')
  })

  test('video off: the primary shares the poster with the link alone, after canShare of that exact payload', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    const canShare = jest.fn(() => true)
    setNavigator({ share, canShare })
    renderEnd()
    expect(screen.queryByRole('button', { name: 'Share the poster' })).not.toBeInTheDocument()
    fireEvent.click(primary())
    // navigator.share ran inside the tap itself
    expect(share).toHaveBeenCalledTimes(1)
    const payload = share.mock.calls[0][0]
    // the file and the link, nothing written for the golfer (not even a title)
    expect(Object.keys(payload).sort()).toEqual(['files', 'text'])
    expect(payload.text).toBe(LINK)
    expect(payload.files).toHaveLength(1)
    expect(payload.files[0].name).toBe('dogleg-2026.png')
    expect(payload.files[0].type).toBe('image/png')
    expect(canShare).toHaveBeenCalledWith(payload)
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'poster' }))
  })

  test('the video: progress while it is made (the poster works meanwhile), then the MP4', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    setNavigator({ share, canShare: jest.fn(() => true) })
    const { rerender, props } = renderEnd({ video: { status: 'encoding', progress: 0.37, file: null, res: null } })
    expect(primary()).toHaveTextContent('Getting your video ready… 37%')
    expect(primary()).toBeDisabled()
    expect(primary()).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(primary())
    expect(share).not.toHaveBeenCalled()
    // the poster can go at once
    fireEvent.click(screen.getByRole('button', { name: 'Share the poster' }))
    expect(share).toHaveBeenCalledTimes(1)
    expect(share.mock.calls[0][0].files[0].type).toBe('image/png')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share the poster' })).not.toHaveAttribute('aria-disabled'))

    rerender(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/recap" element={<EndScreen {...props} video={{ status: 'ready', progress: 1, file: MP4, res: 1080 }} />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(primary()).toHaveTextContent('Save or share your video')
    expect(primary()).toBeEnabled()
    fireEvent.click(primary())
    expect(share).toHaveBeenCalledTimes(2)
    expect(share.mock.calls[1][0]).toEqual({ files: [MP4], text: LINK })
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'video', res: 1080 }))
    // "Share the poster" stays while the video is the primary
    expect(screen.getByRole('button', { name: 'Share the poster' })).toBeInTheDocument()
  })

  test('a video this phone can\'t share: the primary shares the poster, no note', () => {
    const share = jest.fn().mockResolvedValue(undefined)
    const canShare = jest.fn((payload) => payload.files[0].type !== 'video/mp4')
    setNavigator({ share, canShare })
    renderEnd({ video: { status: 'ready', progress: 1, file: MP4, res: 720 } })
    expect(canShare).toHaveBeenCalledWith({ files: [MP4], text: LINK })
    fireEvent.click(primary())
    expect(share.mock.calls[0][0].files[0].type).toBe('image/png')
    expect(screen.queryByRole('button', { name: 'Share the poster' })).not.toBeInTheDocument()
  })

  test('one share at a time: a second tap on any share button does nothing until the first ends', async () => {
    let finish
    const share = jest.fn(() => new Promise((resolve) => { finish = resolve }))
    const writeText = jest.fn().mockResolvedValue(undefined)
    setNavigator({ share, canShare: jest.fn(() => true), clipboard: { writeText } })
    renderEnd({ video: { status: 'ready', progress: 1, file: MP4, res: 1080 } })
    fireEvent.click(primary())
    expect(share).toHaveBeenCalledTimes(1)
    for (const name of ['Save or share your video', 'Share the poster', 'Send my link', 'Copy link']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true')
      fireEvent.click(screen.getByRole('button', { name }))
    }
    expect(share).toHaveBeenCalledTimes(1)
    expect(writeText).not.toHaveBeenCalled()
    await act(async () => { finish() })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send my link' })).not.toHaveAttribute('aria-disabled'))
    fireEvent.click(screen.getByRole('button', { name: 'Send my link' }))
    expect(share).toHaveBeenCalledTimes(2)
  })

  test('closing the share sheet (AbortError) says nothing and logs nothing', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' })
    setNavigator({ share: jest.fn().mockRejectedValue(abort), canShare: jest.fn(() => true) })
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderEnd()
    fireEvent.click(primary())
    await waitFor(() => expect(primary()).not.toHaveAttribute('aria-disabled'))
    expect(screen.getByText((_, el) => el?.getAttribute('aria-live') === 'polite' && el.tagName === 'DIV')).toHaveTextContent('')
    expect(click).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_share', expect.anything())
  })

  test('no file sharing on an iPhone (or in the installed app): the press-and-hold sheet, never a download', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderEnd()
    fireEvent.click(primary())
    const sheet = screen.getByRole('dialog', { name: 'Save the poster' })
    expect(sheet).toHaveTextContent('Press and hold the picture, then tap Save to Photos.')
    const img = within(sheet).getByRole('img', { name: 'The end of your 2026 film' })
    expect(img).toHaveAttribute('src', 'blob:poster')
    // (jsdom keeps the vendor property on the style object without serializing it)
    expect(img.style.WebkitTouchCallout).toBe('default')
    expect(click).not.toHaveBeenCalled()
    expect(within(sheet).queryByRole('link')).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'save_sheet' })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('an older iPhone says "Add to Photos"', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148')
    renderEnd()
    fireEvent.click(primary())
    expect(screen.getByRole('dialog')).toHaveTextContent('Press and hold the picture, then tap Add to Photos.')
  })

  test('no file sharing elsewhere: <a download="dogleg-2026.png">', () => {
    const saved = []
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() {
      saved.push({ href: this.getAttribute('href'), download: this.download })
    })
    renderEnd()
    fireEvent.click(primary())
    expect(saved).toEqual([{ href: 'blob:poster', download: 'dogleg-2026.png' }])
    expect(screen.getByText('Saved. Post it anywhere you like.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'download' })
  })

  test('a video share that fails: a note, the poster saved instead, and "Try the video again"', async () => {
    const share = jest.fn()
      .mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
      .mockResolvedValueOnce(undefined)
    setNavigator({ share, canShare: jest.fn(() => true) })
    const saved = []
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() { saved.push(this.download) })
    const { onTryVideoAgain } = renderEnd({ video: { status: 'ready', progress: 1, file: MP4, res: 1080 } })
    fireEvent.click(primary())
    expect(await screen.findByText("Your phone couldn't send the video. Here's the poster instead.")).toBeInTheDocument()
    // a video is never downloaded: the poster is
    expect(saved).toEqual(['dogleg-2026.png'])
    fireEvent.click(screen.getByRole('button', { name: 'Try the video again' }))
    expect(onTryVideoAgain).toHaveBeenCalled()
    expect(share).toHaveBeenCalledTimes(2)
    expect(share.mock.calls[1][0].files[0]).toBe(MP4)
  })

  test('a video that couldn\'t be made: the note, and the primary shares the poster at once', () => {
    const share = jest.fn().mockResolvedValue(undefined)
    setNavigator({ share, canShare: jest.fn(() => true) })
    renderEnd({ video: { status: 'failed', progress: 0, file: null, res: null } })
    expect(screen.getByText("Your phone couldn't make the video. The poster has the same ending.")).toBeInTheDocument()
    expect(primary()).toBeEnabled()
    fireEvent.click(primary())
    expect(share.mock.calls[0][0].files[0].type).toBe('image/png')
  })

  test('a video stopped when they left (three times): the note and "Make it again"', () => {
    const { onMakeAgain } = renderEnd({ video: { status: 'stopped', progress: 0, file: null, res: null } })
    expect(screen.getByText('We stopped making your video when you left.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Make it again' }))
    expect(onMakeAgain).toHaveBeenCalledTimes(1)
  })

  test('a phone that can\'t make video: just the poster, no duplicate button, no note', () => {
    renderEnd({ video: { status: 'unsupported', progress: 0, file: null, res: null } })
    expect(primary()).toHaveTextContent('Save or share the poster')
    expect(screen.queryByRole('button', { name: 'Share the poster' })).not.toBeInTheDocument()
    expect(screen.queryByText(/couldn't/)).not.toBeInTheDocument()
  })

  test('the primary says what it gives: the video, else the poster, else (no poster at all) the link, once', () => {
    setNavigator({ share: jest.fn().mockResolvedValue(undefined), canShare: jest.fn(() => true) })
    const { unmount } = renderEnd({ video: { status: 'ready', progress: 1, file: MP4, res: 1080 } })
    expect(primary()).toHaveTextContent('Save or share your video')
    unmount()
    const view = renderEnd({ video: { status: 'unsupported', progress: 0, file: null, res: null } })
    expect(primary()).toHaveTextContent('Save or share the poster')
    view.unmount()
    renderEnd({ poster: { status: 'fallback', blob: null, url: null } })
    expect(screen.queryByRole('button', { name: /^Save or share/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Send my link' })).toHaveLength(1)
  })

  test('Send my link: the share sheet with the link alone, else the clipboard, else a box to copy from', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    setNavigator({ share })
    const { unmount } = renderEnd()
    fireEvent.click(screen.getByRole('button', { name: 'Send my link' }))
    expect(share).toHaveBeenCalledWith({ url: LINK })
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'link' }))
    unmount()

    const writeText = jest.fn().mockResolvedValue(undefined)
    setNavigator({ clipboard: { writeText } })
    const view = renderEnd()
    fireEvent.click(screen.getByRole('button', { name: 'Send my link' }))
    expect(await screen.findByText('Link copied.')).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(LINK)
    expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'copy' })
    view.unmount()

    setNavigator()
    renderEnd()
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await screen.findByLabelText('Copy this link:')).toHaveValue(LINK)
  })

  test('the switches: listed as the film allows, each change goes up with its analytics', () => {
    const { onToggle, unmount } = renderEnd({ toggles: { courseNames: true, map: true, handicap: true } })
    const group = screen.getByRole('group', { name: 'In your video and poster' })
    expect(within(group).getAllByRole('switch').map((el) => el.labels[0].textContent)).toEqual(['Course names', 'Map', 'Your handicap'])
    expect(screen.getByRole('switch', { name: 'Your handicap' })).toBeChecked()
    fireEvent.click(screen.getByRole('switch', { name: 'Your handicap' }))
    expect(onToggle).toHaveBeenCalledWith('handicap', false)
    expect(trackEvent).toHaveBeenCalledWith('recap_toggle', { year: 2026, item: 'handicap', on: false })
    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    expect(trackEvent).toHaveBeenCalledWith('recap_toggle', { year: 2026, item: 'course_names', on: false })
    unmount()

    renderEnd({ listed: { courseNames: true, map: false, handicap: false } })
    expect(screen.queryByRole('switch', { name: 'Map' })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Your handicap' })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Photos' })).not.toBeInTheDocument()
  })

  test('the Photos switch: fourth, on unless switched off, its change goes up with its analytics', () => {
    const { onToggle, unmount } = renderEnd({ listed: { ...ALL_LISTED, photos: true }, toggles: { ...ALL_ON } })
    const group = screen.getByRole('group', { name: 'In your video and poster' })
    expect(within(group).getAllByRole('switch').map((el) => el.getAttribute('aria-label') || el.labels[0].textContent))
      .toEqual(['Course names', 'Map', 'Your handicap', 'Photos'])
    expect(screen.getByRole('switch', { name: 'Photos' })).toBeChecked()
    // its line: the photos are in the video only, and a photo can show a
    // place or people whatever "Course names" says (review of the photos part,
    // round 1; "or who with" since the final check of film v2)
    const hint = screen.getByText('Video only. A photo can show where you played, or who with.')
    expect(screen.getByRole('switch', { name: 'Photos' })).toHaveAttribute('aria-describedby', hint.id)
    expect(screen.getByRole('switch', { name: 'Course names' })).not.toHaveAttribute('aria-describedby')
    fireEvent.click(screen.getByRole('switch', { name: 'Photos' }))
    expect(onToggle).toHaveBeenCalledWith('photos', false)
    expect(trackEvent).toHaveBeenCalledWith('recap_toggle', { year: 2026, item: 'photos', on: false })
    unmount()
    renderEnd({ listed: { ...ALL_LISTED, photos: true }, toggles: { ...ALL_ON, photos: false } })
    expect(screen.getByRole('switch', { name: 'Photos' })).not.toBeChecked()
  })

  test('the add-rounds line, in season only, opens /recent-rounds?from=recap with the film\'s rounds', () => {
    const { props } = renderEnd()
    expect(screen.getByText("Played a round in 2026 you didn't post? Add the course, date and score, and it'll be in your film.")).toBeInTheDocument()
    expect(screen.getByText('Rounds you add there are saved by the date you played, and nobody gets a notification.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add past rounds →' }))
    expect(screen.getByTestId('where')).toHaveTextContent(`/recent-rounds?from=recap ${JSON.stringify({ fromFilm: true, filmRounds: props.filmRounds })}`)
    expect(trackEvent).toHaveBeenCalledWith('recap_add_rounds_open', { year: 2026 })
  })

  test.each([
    ['out of season', false, 2026],
    ['last year\'s film', true, 2027],
  ])('no add-rounds line %s', (_, season, current) => {
    isRecapSeason.mockReturnValue(season)
    recapYearFor.mockReturnValue(current)
    renderEnd()
    expect(screen.queryByRole('button', { name: 'Add past rounds →' })).not.toBeInTheDocument()
  })

  // One film (founder, 2026-12-05): what plays is what is sent, so there is
  // no preview of "what friends see"
  test('Watch again and Done; no preview', () => {
    const { onWatchAgain, onDone } = renderEnd()
    expect(screen.queryByRole('button', { name: /Preview/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/what friends see/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    expect(onWatchAgain).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(trackEvent.mock.calls.map((c) => c[0])).not.toContain('recap_preview_friends')
  })
})

// ---- Inside the film ------------------------------------------------------

function persona(id, { video = false } = {}) {
  const p = loadPersona(id)
  if (p.wrap) p.wrap.settings.video = video
  return p
}

async function openFilm(id = 'typical', options = {}) {
  const p = persona(id, options)
  const onClose = jest.fn()
  render(
    <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/recap" element={<FilmView recap={p.recap} wrap={p.wrap} year={2026} username={p.username} onClose={onClose} />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByTestId('film-canvas')
  return { p, onClose }
}

async function toEnd() {
  for (let i = 0; i < 12 && !screen.queryByRole('heading', { name: 'Your 2026 film' }); i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))
  }
  return screen.findByRole('heading', { name: 'Your 2026 film' })
}

const lastPosterPlan = () => renderPoster.mock.calls[renderPoster.mock.calls.length - 1][0]
const beatIds = (plan) => plan.beats.map((b) => b.id)
const endLabels = (plan) => plan.beats.find((b) => b.id === 'end').data.cells.map((c) => c.label)

describe('inside the film', () => {
  beforeEach(() => {
    renderPoster.mockImplementation(async () => PNG)
    probeVideo.mockResolvedValue({ ok: true, width: 1080, height: 1920, bitrate: 2500000, scale: 3 })
    exportFilm.mockImplementation(() => new Promise(() => {}))
  })

  test('"Your handicap" is on by default; off takes the handicap part and cell out of the film, and stays listed', async () => {
    await openFilm('typical')
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(1))
    expect(beatIds(lastPosterPlan())).toContain('handicap')
    // (typical: HANDICAP with its ↓2.1, never FIRST HANDICAP; final pass
    // round 5)
    expect(endLabels(lastPosterPlan())).toContain('HANDICAP')
    expect(endLabels(lastPosterPlan())).not.toContain('FIRST HANDICAP')
    const handicap = screen.getByRole('switch', { name: 'Your handicap' })
    expect(handicap).toBeChecked()

    fireEvent.click(handicap)
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(2))
    expect(beatIds(lastPosterPlan())).not.toContain('handicap')
    expect(endLabels(lastPosterPlan()).some((l) => l.includes('HANDICAP'))).toBe(false)
    expect(screen.getByRole('switch', { name: 'Your handicap' })).not.toBeChecked()

    fireEvent.click(screen.getByRole('switch', { name: 'Your handicap' }))
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(3))
    expect(beatIds(lastPosterPlan())).toContain('handicap')
    expect(endLabels(lastPosterPlan())).toContain('HANDICAP')
  })

  test('a first handicap (twoClubs) starts on too', async () => {
    await openFilm('twoClubs')
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(screen.getByRole('switch', { name: 'Your handicap' })).toBeChecked()
    expect(lastPosterPlan().beats.find((b) => b.id === 'handicap').variant).toBe('first')
  })

  test('Map off removes the map; Course names off keeps the map but takes its names off', async () => {
    await openFilm('typical')
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(1))
    const named = lastPosterPlan().beats.find((b) => b.id === 'map')
    expect(named.data.pins.some((p) => p.label)).toBe(true)

    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(2))
    const unnamed = lastPosterPlan().beats.find((b) => b.id === 'map')
    expect(unnamed).toBeTruthy()
    expect(unnamed.data.pins.every((p) => !p.label)).toBe(true)

    fireEvent.click(screen.getByRole('switch', { name: 'Map' }))
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(3))
    expect(beatIds(lastPosterPlan())).not.toContain('map')
    // switching it off never hides it
    expect(screen.getByRole('switch', { name: 'Map' })).not.toBeChecked()
  })

  test('Photos is on by default; off takes the photos part out of the film and changes nothing else; its photos load early and are let go on close', async () => {
    loadPhotos.mockImplementation(async (items) => items.map(() => ({ canvas: { width: 480, height: 360 }, w: 480, h: 360 })))
    const raw = rawWithPhotos('typical')
    raw.wrap.settings = { video: false }
    const onClose = jest.fn()
    const view = render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/recap" element={<FilmView recap={normalizeRecap(raw, 2026)} wrap={normalizeWrap(raw.wrap)} year={2026} username="alex_fairway" onClose={onClose} />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByTestId('film-canvas')
    expect(warmPhotos).toHaveBeenCalled()
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(1))
    const withPhotos = lastPosterPlan()
    expect(beatIds(withPhotos)).toContain('photos')
    expect(screen.getByRole('switch', { name: 'Photos' })).toBeChecked()

    fireEvent.click(screen.getByRole('switch', { name: 'Photos' }))
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(2))
    const without = lastPosterPlan()
    expect(beatIds(without)).toEqual(beatIds(withPhotos).filter((id) => id !== 'photos'))
    // every other part as it was, at the same time (only the end card comes sooner)
    for (const b of without.beats.filter((x) => x.id !== 'end')) {
      const was = withPhotos.beats.find((x) => x.id === b.id)
      expect([b.id, b.start, b.dur]).toEqual([was.id, was.start, was.dur])
    }
    expect(screen.getByRole('switch', { name: 'Photos' })).not.toBeChecked()
    // the poster (the end card) says the same either way
    expect(JSON.stringify(without.beats.find((x) => x.id === 'end').data)).toBe(JSON.stringify(withPhotos.beats.find((x) => x.id === 'end').data))
    view.unmount()
    expect(releasePhotos).toHaveBeenCalled()
  })

  test('the video starts when the end screen opens (not before), from the very plan the poster is drawn from', async () => {
    await openFilm('typical', { video: true })
    // the whole film played: nothing encoded yet
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(probeVideo).not.toHaveBeenCalled()
    expect(exportFilm).not.toHaveBeenCalled()
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    expect(probeVideo).toHaveBeenCalledTimes(1)
    const options = exportFilm.mock.calls[0][0]
    expect(options.plan).toBe(lastPosterPlan())
    expect(options.prep).toBe(renderPoster.mock.calls[renderPoster.mock.calls.length - 1][1])
    expect(options.year).toBe(2026)
    expect(options.size).toMatchObject({ ok: true, width: 1080 })
    expect(options.signal.aborted).toBe(false)
    expect(typeof options.waitIfPaused).toBe('function')
    expect(primary()).toHaveTextContent('Getting your video ready… 0%')
    act(() => options.onProgress(0.42))
    expect(primary()).toHaveTextContent('Getting your video ready… 42%')
    expect(screen.getByRole('button', { name: 'Share the poster' })).toBeEnabled()
  })

  test('the finished video is shared with the link alone', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    setNavigator({ share, canShare: jest.fn(() => true) })
    exportFilm.mockResolvedValue(Object.defineProperty(new File(['mp4'], 'dogleg-2026.mp4', { type: 'video/mp4' }), 'res', { value: 1080 }))
    await openFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(primary()).toHaveTextContent('Save or share your video'))
    fireEvent.click(primary())
    expect(share).toHaveBeenCalledTimes(1)
    const payload = share.mock.calls[0][0]
    expect(payload.files[0].type).toBe('video/mp4')
    expect(payload).not.toHaveProperty('title')
    expect(payload.text).toBe('http://localhost/j/alex_fairway/r')
    expect(trackEvent).toHaveBeenCalledWith('recap_video', expect.objectContaining({ year: 2026, ok: true, res: 1080, restarts: 0 }))
  })

  test('the video failing part-way: the note, and the primary shares the poster at once', async () => {
    exportFilm.mockImplementation(async ({ onProgress }) => {
      onProgress(0.3)
      throw Object.assign(new Error('encoder died'), { name: 'EncodeError' })
    })
    await openFilm('typical', { video: true })
    await toEnd()
    expect(await screen.findByText("Your phone couldn't make the video. The poster has the same ending.")).toBeInTheDocument()
    expect(primary()).toHaveTextContent('Save or share the poster')
    expect(primary()).toBeEnabled()
    expect(trackEvent).toHaveBeenCalledWith('recap_video', expect.objectContaining({ ok: false, stage: 'encode' }))
  })

  test('the stall watchdog: no progress for 8 s gives up on the video, for the poster', async () => {
    await openFilm('typical', { video: true })
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    jest.useFakeTimers()
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    const { signal, onProgress } = exportFilm.mock.calls[0][0]
    act(() => { jest.advanceTimersByTime(5000) })
    // progress resets the watchdog
    act(() => onProgress(0.1))
    act(() => { jest.advanceTimersByTime(7000) })
    expect(signal.aborted).toBe(false)
    act(() => { jest.advanceTimersByTime(2000) })
    expect(signal.aborted).toBe(true)
    expect(await screen.findByText("Your phone couldn't make the video. The poster has the same ending.")).toBeInTheDocument()
    expect(primary()).toBeEnabled()
    expect(primary()).toHaveTextContent('Save or share the poster')
    expect(trackEvent).toHaveBeenCalledWith('recap_video', expect.objectContaining({ ok: false, stage: 'encode' }))
  })

  test('the watchdog doesn\'t count the time Watch again plays (the encode waits then)', async () => {
    await openFilm('typical', { video: true })
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    jest.useFakeTimers()
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    const { signal, waitIfPaused } = exportFilm.mock.calls[0][0]
    let resumed = false
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    waitIfPaused().then(() => { resumed = true })
    fireEvent.click(screen.getByRole('button', { name: 'Pause film' }))
    act(() => { jest.advanceTimersByTime(30000) })
    expect(signal.aborted).toBe(false)
    expect(resumed).toBe(false)
    await toEnd()
    await waitFor(() => expect(resumed).toBe(true))
  })

  test('a switch re-renders the poster and restarts the video (after a short pause)', async () => {
    await openFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    const first = exportFilm.mock.calls[0][0]
    fireEvent.click(screen.getByRole('switch', { name: 'Your handicap' }))
    expect(first.signal.aborted).toBe(true)
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    expect(beatIds(exportFilm.mock.calls[1][0].plan)).not.toContain('handicap')
  })

  test('the phone locking stops the video; it starts again when they are back, twice, then "Make it again"', async () => {
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    // like the real exporter: hidden -> AbortError
    exportFilm.mockImplementation(() => new Promise((resolve, reject) => {
      const onChange = () => {
        if (!document.hidden) return
        document.removeEventListener('visibilitychange', onChange)
        reject(Object.assign(new Error('hidden'), { name: 'AbortError' }))
      }
      document.addEventListener('visibilitychange', onChange)
    }))
    const flip = async (isHidden) => {
      hidden.mockReturnValue(isHidden)
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    }
    await openFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    for (const n of [2, 3]) {
      await flip(true)
      expect(exportFilm).toHaveBeenCalledTimes(n - 1)
      await flip(false)
      // eslint-disable-next-line no-loop-func
      await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(n))
      expect(primary()).toHaveTextContent('Getting your video ready… 0%')
    }
    await flip(true)
    await flip(false)
    expect(await screen.findByText('We stopped making your video when you left.')).toBeInTheDocument()
    expect(exportFilm).toHaveBeenCalledTimes(3)
    expect(primary()).toBeEnabled()
    expect(trackEvent).toHaveBeenCalledWith('recap_video', expect.objectContaining({ ok: false, stage: 'aborted', restarts: 2 }))

    exportFilm.mockImplementation(() => new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Make it again' }))
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(4))
    expect(primary()).toHaveTextContent('Getting your video ready… 0%')
  })

  test('Watch again plays the film the poster is drawn from, then comes back', async () => {
    await openFilm('typical')
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    const list = within(screen.getByRole('list', { name: 'The film, part by part' })).getAllByRole('listitem').map((li) => li.textContent)
    expect(list).toEqual(lastPosterPlan().captions)
    await toEnd()
    expect(screen.getByRole('heading', { name: 'Your 2026 film' })).toBeInTheDocument()
  })
})
