import { useRef, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import FullPageSpinner from './FullPageSpinner'
import UsernameSetup from './UsernameSetup'
import WelcomeFlow from './WelcomeFlow'
import { needsWelcome } from '../utils/welcome'
import { pendingCarryRounds } from '../utils/handicapRounds'

// Wraps every page that needs an account (the app shell and the admin pages).
//  - While auth is still loading: spinner.
//  - Signed out: go to /login, remembering this page so we can come back.
//  - Signed in but no username yet (new Google users): pick one first.
//  - A brand-new account (utils/welcome.js): the welcome screen once.
//    A golfer who signed up to save the rounds they typed into the
//    handicap calculator gets "Add your recent rounds" first (that's what
//    they came for) and the welcome screen on the next page they open.
function ProtectedRoute({ children }) {
  const { user, profile, loading, rechecking } = useAuth()
  const location = useLocation()
  // Set when the welcome screen finishes, so it closes at once
  const [welcomeClosedFor, setWelcomeClosedFor] = useState(null)
  // The golfer the welcome screen is waiting for while they save their
  // calculator rounds (kept while they stay on that page, so saving, which
  // forgets the rounds, doesn't swap their new handicap for the welcome)
  const welcomeWaitsForRef = useRef(null)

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
  const welcomeWaits = onRecentRounds && welcomeWaitsForRef.current === user.id

  // (Not on the admin pages, which also use this guard)
  if (welcomeClosedFor !== user.id && !welcomeWaits && !location.pathname.startsWith('/admin')
      && needsWelcome(user, profile)) {
    return <WelcomeFlow onDone={() => setWelcomeClosedFor(user.id)} />
  }

  return children
}

export default ProtectedRoute
