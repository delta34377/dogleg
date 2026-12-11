import { Link, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { filmLandingYear, startFilmSignUp } from './InvitePage'
import { newYorkDay } from '../services/recapService'
import { trackEvent } from '../utils/track'
import { publicPageKey } from '../utils/signupFunnel'

// The username and code of a /j/<username>/<code> address, decoded as the
// router decodes them for the page (InvitePage), or null on any other page
function shortInviteParams(pathname) {
  const match = matchPath('/j/:username/:code', pathname)
  if (!match) return null
  const decode = (part) => {
    try {
      return decodeURIComponent(part)
    } catch {
      return part
    }
  }
  return { username: decode(match.params.username), code: decode(match.params.code) }
}

// Minimal frame for signed-out visitors opening a shared round link
// (/rounds/:roundId). Shows the round itself instead of a sign-in wall, with
// "Log in" / "Sign up free" buttons that bring them back to this same round
// afterwards. (The same frame holds invite links, claim links and the
// handicap calculator: App.js.) On the year film's landing (/j/<username>/r
// in the recap season, InvitePage.js) "Sign up free" goes the way of Make
// my film instead: sign-up, then "Add rounds you played in {year}", then
// their own film.
function PublicShell({ children }) {
  const navigate = useNavigate()
  const location = useLocation()

  // AuthScreen reads `mode` to open on the right form and returns to `from`
  const goToLogin = (mode) => {
    navigate('/login', { state: { mode, from: location.pathname + location.search } })
  }

  // The year film's landing year when this page is that landing, or null.
  // (Judged at the tap, on the landing's calendar: New York's)
  const filmYearNow = () => {
    const invite = shortInviteParams(location.pathname)
    return invite ? filmLandingYear({ ...invite, signedIn: false, day: newYorkDay(new Date()) }) : null
  }

  // The sign-up funnel's landing_cta (utils/signupFunnel.js): which header
  // button, on which kind of page ('round', 'invite', 'recap' for the film
  // landing, 'claim', 'handicap'). A short word, never the address.
  const trackHeaderTap = (cta, filmYear) => {
    trackEvent('landing_cta', { page: publicPageKey(location.pathname, filmYear !== null), cta })
  }

  const signIn = () => {
    trackHeaderTap('header_signin', filmYearNow())
    goToLogin('signin')
  }

  // On the film landing "Sign up free" already had its own start event,
  // Make my film's recap_landing_start (startFilmSignUp), so like Make my
  // film it sends that and no landing_cta: one start event per tap, and
  // adding the two never counts a tap twice. Everywhere else it is a
  // landing_cta.
  const signUp = () => {
    const filmYear = filmYearNow()
    if (filmYear !== null) {
      startFilmSignUp(navigate, filmYear)
      return
    }
    trackHeaderTap('header_signup', filmYear)
    goToLogin('signup')
  }

  return (
    <div className="bg-gray-50 min-h-screen">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-50 shadow-sm">
        <div className="max-w-4xl mx-auto px-4">
          <div className="flex items-center justify-between h-14 gap-2">
            <Link to="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity min-w-0">
              <img src="/icon-192.png" alt="Dogleg" className="w-10 h-10 object-contain flex-shrink-0" />
              {/* Brand name hidden on the narrowest phones so the buttons fit */}
              <span className="hidden min-[380px]:inline font-bold text-xl text-green-700">Dogleg.io</span>
            </Link>

            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={signIn}
                className="px-3 py-1.5 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-100"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={signUp}
                className="px-3 py-1.5 text-sm font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700"
              >
                Sign up free
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="pt-4 pb-8">{children}</main>
    </div>
  )
}

export default PublicShell
