import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import UsernameSetup from './UsernameSetup'
import { supabase } from '../services/supabase'
import { growthService } from '../services/growthService'

// Picking a username (new Google sign-ups), and the newsletter box they get
// here instead of on the sign-up form. The app ships before
// database/social_growth.sql is pasted, so the "yes" must survive
// set_newsletter_opt_in not existing yet: it is also kept on the account,
// where claim_signup_newsletter and the SQL's backfill find it.

const mockAuth = {}
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))
jest.mock('../services/supabase', () => {
  const maybeSingle = jest.fn()
  const query = { select: () => query, eq: () => query, maybeSingle }
  return {
    supabase: {
      from: jest.fn(),
      auth: { updateUser: jest.fn() },
      __query: query,
    },
  }
})
jest.mock('../services/growthService', () => ({
  growthService: { setNewsletterOptIn: jest.fn() },
}))

const NOT_INSTALLED = { message: 'Could not find the function public.set_newsletter_opt_in', code: 'PGRST202', missing: true }

beforeEach(() => {
  Object.assign(mockAuth, {
    // A Google account: no wants_newsletter in its details
    user: { id: 'me', email: 'pat@example.com', user_metadata: { full_name: 'Pat Green' } },
    profile: { id: 'me', username: null, full_name: 'Pat Green' },
    updateProfile: jest.fn(async () => ({ data: {}, error: null })),
    loadProfile: jest.fn(async () => {}),
    signOut: jest.fn(async () => ({ error: null })),
  })
  // (CRA resets mock implementations before every test)
  supabase.from.mockImplementation(() => supabase.__query)
  // The username isn't taken
  supabase.__query.maybeSingle.mockResolvedValue({ data: null, error: null })
  supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null })
  growthService.setNewsletterOptIn.mockResolvedValue({ data: null, error: NOT_INSTALLED })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

const renderSetup = () => render(<MemoryRouter><UsernameSetup /></MemoryRouter>)
const submit = () => fireEvent.click(screen.getByRole('button', { name: /Let's Go/ }))

test('a ticked newsletter box is kept on the account even while set_newsletter_opt_in is not installed', async () => {
  renderSetup()
  fireEvent.click(screen.getByRole('checkbox'))
  submit()

  await waitFor(() => expect(mockAuth.loadProfile).toHaveBeenCalledWith('me'))
  expect(mockAuth.updateProfile).toHaveBeenCalledWith({ username: 'patgreen' })
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { wants_newsletter: true } })
  expect(growthService.setNewsletterOptIn).toHaveBeenCalledWith(true, 'signup')
  // Never in the profile row, which other golfers can read
  expect(mockAuth.updateProfile.mock.calls[0][0]).not.toHaveProperty('wants_newsletter')
})

test('left unticked: nothing is saved about the newsletter', async () => {
  renderSetup()
  submit()
  await waitFor(() => expect(mockAuth.loadProfile).toHaveBeenCalled())
  expect(supabase.auth.updateUser).not.toHaveBeenCalled()
  expect(growthService.setNewsletterOptIn).not.toHaveBeenCalled()
})

test('saving it on the account failing never blocks the username', async () => {
  supabase.auth.updateUser.mockRejectedValue(new Error('offline'))
  renderSetup()
  fireEvent.click(screen.getByRole('checkbox'))
  submit()
  await waitFor(() => expect(mockAuth.loadProfile).toHaveBeenCalled())
  expect(growthService.setNewsletterOptIn).toHaveBeenCalledWith(true, 'signup')
  expect(screen.queryByText(/Failed to set username/)).not.toBeInTheDocument()
})

test('email sign-ups already answered on the sign-up form: no box here', () => {
  mockAuth.user = { ...mockAuth.user, user_metadata: { wants_newsletter: false } }
  renderSetup()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})
