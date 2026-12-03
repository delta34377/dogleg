import { useLayoutEffect, useRef, useState } from 'react'
import { Navigate, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import FullPageSpinner from './FullPageSpinner'
import UsernameSetup from './UsernameSetup'
import WelcomeFlow from './WelcomeFlow'
import { needsWelcome } from '../utils/welcome'
import { pendingCarryRounds } from '../utils/handicapRounds'
import { pendingClaimWaiting } from '../utils/pendingClaim'

// Wraps every page that needs an account (the app shell and the admin pages).
//  - While auth is still loading: spinner.
//  - Signed out: go to /login, remembering this page so we can come back.
//  - Signed in but no username yet (new Google users): pick one first.
//  - A brand-new account (utils/welcome.js): the welcome screen once.
//    A golfer who signed up to save the rounds they typed into the
//    handicap calculator gets "Add your recent rounds" first (that's what
//    they came for) and the welcome screen on the next page they open.
//    The same for a golfer who signed up to claim their round from a
//    friend's claim link (/c/<token>): the claim is saved and Add Round
//    opens filled in first, and the welcome screen shows on the next page
//    they open after that. And for a golfer who signed up from a friend's
//    year film (Make my film on /j/<username>/r, InvitePage.js): "Add
//    rounds you played in {year}" (/recent-rounds?from=recap) first, then
//    their own film (/recap, opened from there), and the welcome screen on
//    the next page they open after the film (nextFilmTripStep below).
//    Closing the film goes back in history, to "Add rounds": the welcome
//    screen covers it there, and its "Take me to my feed" then goes to the
//    Feed (the form beneath was unmounted, so it would come back empty and
//    read as if their rounds were lost; final pass round 1). Over the
//    film's own "Add past rounds" it closes onto that page, which they
//    asked for (final pass round 2).

// Where a brand-new golfer is on the trip from a friend's year film, given
// where they were on the last page shown (step) and the page now:
//  - null: not on it (the welcome screen as usual)
//  - 'adding': on "Add rounds you played in {year}" (/recent-rounds with
//    from=recap; it goes on while they stay on that page, even if the
//    query is dropped)
//  - 'film': on the /recap visit opened straight from there (its done
//    screen's "Watch my {year} film")
//  - 'over': any other page, or any page after the film. For good, until
//    the app is loaded again: the welcome screen shows there, and
//    from=recap never holds it back again, so it can't wait forever
// Both waiting steps hold the welcome screen back; a golfer who never
// opens /recap gets it on the first other page they open.
function nextFilmTripStep(step, { pathname, search }) {
  const onAddRounds = pathname === '/recent-rounds'
  if (step === null) {
    return onAddRounds && new URLSearchParams(search).get('from') === 'recap' ? 'adding' : null
  }
  if (step === 'adding' && onAddRounds) return 'adding'
  if ((step === 'adding' || step === 'film') && pathname === '/recap') return 'film'
  return 'over'
}

function ProtectedRoute({ children }) {
  const { user, profile, loading, rechecking } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  // Set when the welcome screen finishes, so it closes at once
  const [welcomeClosedFor, setWelcomeClosedFor] = useState(null)
  // The golfer the welcome screen is waiting for while they save their
  // calculator rounds (kept while they stay on that page, so saving, which
  // forgets the rounds, doesn't swap their new handicap for the welcome)
  const welcomeWaitsForRef = useRef(null)
  // The golfer the welcome screen is waiting for while a claim from a
  // friend's claim link is saved and posted (see the top)
  const claimWaitsForRef = useRef(null)
  // The trip from a friend's year film (nextFilmTripStep), as of the last
  // page shown. Kept once that page is on screen, not while rendering
  // (React may render a page and throw it away), so a page that never
  // showed can't end the trip or move it on.
  const filmTripRef = useRef({ userId: null, step: null })
  const filmTripStep = user
    ? nextFilmTripStep(filmTripRef.current.userId === user.id ? filmTripRef.current.step : null, location)
    : null
  useLayoutEffect(() => {
    if (user) filmTripRef.current = { userId: user.id, step: filmTripStep }
  })

  // Only show the spinner on first load, or while re-checking a session that
  // might have expired (no spinner if the user is already known)
  if (loading || (!user && rechecking)) {
    return <FullPageSpinner />
  }

  if (!user) {
    // Keep the query string too, so e.g. /profile/x?tab=rounds survives
    return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />
  }

  // Covers every signed-in page, not just the feed
  if (profile && !profile.username) {
    return <UsernameSetup />
  }

  const onRecentRounds = location.pathname === '/recent-rounds'
  if (!onRecentRounds) {
    welcomeWaitsForRef.current = null
  } else if (welcomeWaitsForRef.current !== user.id && pendingCarryRounds(user).rounds.length > 0) {
    welcomeWaitsForRef.current = user.id
  }
  const welcomeWaits = (onRecentRounds && welcomeWaitsForRef.current === user.id)
    || filmTripStep === 'adding' || filmTripStep === 'film'

  // (Not on the admin pages, which also use this guard)
  const welcomeDue = welcomeClosedFor !== user.id && !welcomeWaits && !location.pathname.startsWith('/admin')
    && needsWelcome(user, profile)

  // A claim under way: on the claim page, on Add Round opened by the claim
  // (/add?claim=1; the form then drops ?claim=1 from the address, so the
  // wait goes on while they stay on /add, and on "Add your recent rounds",
  // which the posted claim offers next), or with a claim the app shell is
  // about to save
  let claimWaits = false
  if (welcomeDue) {
    const onClaimPage = !!matchPath('/c/:token', location.pathname)
    const onAdd = location.pathname === '/add'
    const onRecentRounds = location.pathname === '/recent-rounds'
    const claimStarting = onClaimPage
      || (onAdd && new URLSearchParams(location.search).get('claim') === '1')
      || pendingClaimWaiting(user)
    if (claimStarting) {
      claimWaitsForRef.current = user.id
    } else if (!onAdd && !onClaimPage && !onRecentRounds) {
      claimWaitsForRef.current = null
    }
    claimWaits = claimWaitsForRef.current === user.id
  }

  if (welcomeDue && !claimWaits) {
    // After the film trip, over "Add rounds" (back from the film, its form
    // gone): closing the welcome screen goes to the Feed. Not when the
    // film's own "Add past rounds" opened it (router state fromFilm): that
    // is the page they asked for, so closing the welcome shows it (final
    // pass round 2). WelcomeFlow calls onDone before its own
    // navigate(destination), so its other buttons still go where they say.
    const leaveAddRounds = filmTripStep === 'over' && onRecentRounds && location.state?.fromFilm !== true
    const onDone = () => {
      setWelcomeClosedFor(user.id)
      if (leaveAddRounds) navigate('/', { replace: true })
    }
    return <WelcomeFlow onDone={onDone} />
  }

  return children
}

export default ProtectedRoute
