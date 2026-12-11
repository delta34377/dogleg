import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import PublicShell from './PublicShell'
import { trackEvent } from '../utils/track'

// The public frame's header buttons (PublicShell.js). "Sign up free" opens
// sign-up and comes back to the page it was tapped on, except on the year
// film's landing (/j/<username>/r from 1 December to 15 January on New
// York's calendar, InvitePage.js), where it goes the way of Make my film:
// sign-up, then "Add rounds you played in {year}" (/recent-rounds?from=recap).
// (The whole trip through the real app: InvitePage.recap.test.js.)
// Each tap also sends the sign-up funnel's landing_cta (utils/signupFunnel.js):
// which button, and a short word for the kind of page, never the address.
// Except "Sign up free" on the film landing, which already had its own start
// event (Make my film's recap_landing_start) and sends that alone.

jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

// Fakes only the date (timers stay real): new Date() and Date.now() give
// `when`, on the phone's own clock (TZ=America/Los_Angeles in these runs,
// 3 hours behind New York)
const RealDate = Date
function setToday(when) {
  const fixed = new RealDate(when).getTime()
  global.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed)
      else super(...args)
    }

    static now() { return fixed }
  }
}

function WhereAmI() {
  const location = useLocation()
  return (
    <div>
      <p data-testid="path">{`${location.pathname}${location.search}`}</p>
      <p data-testid="state">{JSON.stringify(location.state)}</p>
    </div>
  )
}

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/login" element={<WhereAmI />} />
      <Route path="*" element={<PublicShell><p>the page</p></PublicShell>} />
    </Routes>
  </MemoryRouter>
)

// Taps a header button; where it went and with what
const tap = (name) => {
  fireEvent.click(screen.getByRole('button', { name }))
  return {
    path: screen.getByTestId('path').textContent,
    state: JSON.parse(screen.getByTestId('state').textContent),
  }
}

const FILM_SIGNUP = { mode: 'signup', from: '/recent-rounds?from=recap' }

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  // A December day in the season
  setToday('2026-12-14T09:00:00')
})

afterEach(() => {
  global.Date = RealDate
  jest.restoreAllMocks()
})

describe('on the film landing (/j/<username>/r in the season)', () => {
  test('Sign up free opens sign-up, then "Add rounds you played in 2026", like Make my film', () => {
    renderAt('/j/alex_fairway/r')
    expect(tap('Sign up free')).toEqual({ path: '/login', state: FILM_SIGNUP })
    // The same start as Make my film (the year only) and, like Make my
    // film, no landing_cta: one start event per tap, so a tap is never
    // counted twice
    expect(trackEvent.mock.calls).toEqual([['recap_landing_start', { year: 2026 }]])
  })

  test('the same with a capital R, an encoded username, or a query on the link (e.g. gclid)', () => {
    for (const path of ['/j/alex_fairway/R', '/j/alex%5Ffairway/r', '/j/alex_fairway/r?gclid=abc123']) {
      const { unmount } = renderAt(path)
      expect(tap('Sign up free')).toEqual({ path: '/login', state: FILM_SIGNUP })
      unmount()
    }
    expect(trackEvent).toHaveBeenCalledTimes(3)
    expect(trackEvent).not.toHaveBeenCalledWith('landing_cta', expect.anything())
  })

  test("in January it is last year's film", () => {
    setToday('2027-01-10T09:00:00')
    renderAt('/j/alex_fairway/r')
    expect(tap('Sign up free')).toEqual({ path: '/login', state: FILM_SIGNUP })
    expect(trackEvent).toHaveBeenCalledWith('recap_landing_start', { year: 2026 })
  })

  test('the first and last minutes of the season in New York', () => {
    for (const day of ['2026-11-30T21:00:00', '2027-01-15T20:59:59']) {
      setToday(day)
      const { unmount } = renderAt('/j/alex_fairway/r')
      expect(tap('Sign up free').state).toEqual(FILM_SIGNUP)
      unmount()
    }
  })

  test('Log in is unchanged: sign-in, back to the link (AuthScreen then goes the invite way)', () => {
    renderAt('/j/alex_fairway/r')
    expect(tap('Log in')).toEqual({ path: '/login', state: { mode: 'signin', from: '/j/alex_fairway/r' } })
    // Only the header's landing_cta: no recap_landing_start
    expect(trackEvent.mock.calls).toEqual([['landing_cta', { page: 'recap', cta: 'header_signin' }]])
  })
})

describe('everywhere else Sign up free is unchanged', () => {
  const expectPlainSignUp = (path) => {
    const { unmount } = renderAt(path)
    expect(tap('Sign up free')).toEqual({ path: '/login', state: { mode: 'signup', from: path } })
    unmount()
  }

  test('the film link outside the season (New York: 30 November, 16 January, July)', () => {
    for (const day of ['2026-11-30T20:59:59', '2027-01-15T21:00:00', '2026-07-04T12:00:00']) {
      setToday(day)
      expectPlainSignUp('/j/alex_fairway/r')
      // an ordinary invite page out of season
      expect(trackEvent).toHaveBeenLastCalledWith('landing_cta', { page: 'invite', cta: 'header_signup' })
    }
    expect(trackEvent).not.toHaveBeenCalledWith('recap_landing_start', expect.anything())
  })

  test('other invite links, a username the app would never have, and the other public pages, in the season', () => {
    for (const [path, page] of [
      ['/j/alex_fairway/c', 'invite'],
      ['/j/alex_fairway/zz', 'invite'],
      ['/j/%3Cscript%3E/r', 'invite'],
      ['/join/alex_fairway', 'invite'],
      ['/join/alex_fairway?ch=recap', 'invite'],
      ['/rounds/AB12CD?via=alex_fairway&ch=share', 'round'],
      ['/handicap?gclid=abc123', 'handicap'],
      ['/c/k7fx9mqa2bcd', 'claim'],
    ]) {
      expectPlainSignUp(path)
      expect(trackEvent).toHaveBeenLastCalledWith('landing_cta', { page, cta: 'header_signup' })
    }
    expect(trackEvent).not.toHaveBeenCalledWith('recap_landing_start', expect.anything())
  })
})

describe("the sign-up funnel's landing_cta", () => {
  test('Log in says which page it was tapped on, and still goes where it went', () => {
    for (const [path, page] of [
      ['/rounds/AB12CD?via=alex_fairway&ch=share', 'round'],
      ['/join/alex_fairway', 'invite'],
      ['/j/alex_fairway/c', 'invite'],
      ['/handicap?gclid=abc123', 'handicap'],
      ['/c/k7fx9mqa2bcd', 'claim'],
    ]) {
      trackEvent.mockClear()
      const { unmount } = renderAt(path)
      expect(tap('Log in')).toEqual({ path: '/login', state: { mode: 'signin', from: path } })
      expect(trackEvent.mock.calls).toEqual([['landing_cta', { page, cta: 'header_signin' }]])
      unmount()
    }
  })

  test('one event per tap, and never the address, a username, a claim token or a gclid', () => {
    for (const path of ['/rounds/AB12CD?via=alex_fairway&ch=share', '/j/alex_fairway/r', '/c/k7fx9mqa2bcd', '/handicap?gclid=abc123']) {
      for (const name of ['Log in', 'Sign up free']) {
        const { unmount } = renderAt(path)
        tap(name)
        unmount()
      }
    }
    // 8 taps, 8 events: a landing_cta for each, except Sign up free on the
    // film landing, which sends Make my film's recap_landing_start instead
    expect(trackEvent).toHaveBeenCalledTimes(8)
    expect(trackEvent.mock.calls.filter(([name]) => name === 'landing_cta')).toHaveLength(7)
    expect(trackEvent.mock.calls.filter(([name]) => name === 'recap_landing_start')).toEqual([['recap_landing_start', { year: 2026 }]])
    const sent = JSON.stringify(trackEvent.mock.calls)
    expect(sent).not.toMatch(/alex|AB12CD|k7fx9mqa2bcd|abc123|\//)
  })
})
