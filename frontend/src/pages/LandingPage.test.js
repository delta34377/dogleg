import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import LandingPage from './LandingPage'
import { trackEvent } from '../utils/track'

// The home page's sign-up and sign-in buttons (LandingPage.js). Each one
// sends the sign-up funnel's landing_cta (utils/signupFunnel.js), saying
// which button it was, and still goes exactly where it went: sign-up opens
// /login on the sign-up form, sign-in opens /login as it is.

jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

function WhereAmI() {
  const location = useLocation()
  return (
    <div>
      <p data-testid="path">{`${location.pathname}${location.search}`}</p>
      <p data-testid="state">{JSON.stringify(location.state)}</p>
    </div>
  )
}

const renderHome = () => render(
  <MemoryRouter initialEntries={['/?gclid=abc123']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<WhereAmI />} />
    </Routes>
  </MemoryRouter>
)

const where = () => ({
  path: screen.getByTestId('path').textContent,
  state: JSON.parse(screen.getByTestId('state').textContent),
})

const SIGN_UP = { path: '/login', state: { mode: 'signup' } }
const SIGN_IN = { path: '/login', state: null }

test.each([
  ['the header\'s Sign In', () => screen.getByRole('button', { name: 'Sign In' }), 'header_signin', SIGN_IN],
  ['the header\'s Get Started', () => screen.getByRole('button', { name: 'Get Started' }), 'header_signup', SIGN_UP],
  ['the first Create Free Account (under the headline)', () => screen.getAllByRole('button', { name: 'Create Free Account' })[0], 'hero_signup', SIGN_UP],
  ['"Already on Dogleg? Sign in"', () => screen.getByRole('button', { name: 'Sign in' }), 'hero_signin', SIGN_IN],
  ['the Create Free Account in the green box at the bottom', () => screen.getAllByRole('button', { name: 'Create Free Account' })[1], 'footer_signup', SIGN_UP],
])('%s: landing_cta, then where it always went', (_, button, cta, destination) => {
  renderHome()
  fireEvent.click(button())
  expect(trackEvent.mock.calls).toEqual([['landing_cta', { page: 'home', cta }]])
  expect(where()).toEqual(destination)
})

test('five buttons lead to sign-up or sign-in, and opening the page sends nothing', () => {
  renderHome()
  expect(screen.getAllByRole('button', { name: /^(Sign In|Sign in|Get Started|Create Free Account)$/ })).toHaveLength(5)
  expect(trackEvent).not.toHaveBeenCalled()
  // The footer's links are links, as before (no event)
  fireEvent.click(screen.getByRole('link', { name: 'Handicap calculator' }))
  expect(trackEvent).not.toHaveBeenCalled()
})
