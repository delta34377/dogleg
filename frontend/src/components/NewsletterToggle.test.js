import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import NewsletterToggle from './NewsletterToggle'
import { growthService } from '../services/growthService'

// The "Dogleg newsletter" switch on the Profile page. The saved choice is
// read from email_preferences (database/social_growth.sql); the switch must
// never show a guess as if it were the saved choice.

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}))
jest.mock('../services/growthService', () => ({
  growthService: { getNewsletterPreference: jest.fn(), setNewsletterOptIn: jest.fn() },
}))

const OFFLINE = { message: 'TypeError: Failed to fetch', code: null, status: 0, missing: false }

beforeEach(() => {
  growthService.setNewsletterOptIn.mockResolvedValue({ data: { newsletter: false }, error: null })
})

afterEach(() => {
  jest.restoreAllMocks()
})

const theSwitch = () => screen.getByRole('switch', { name: 'Dogleg newsletter' })

test('shows the saved choice, and switching it off saves "off"', async () => {
  growthService.getNewsletterPreference.mockResolvedValue({ data: { newsletter: true, opted_in_at: '2026-11-01' }, error: null })
  render(<NewsletterToggle />)

  await waitFor(() => expect(theSwitch()).toHaveAttribute('aria-checked', 'true'))
  expect(theSwitch()).toBeEnabled()
  fireEvent.click(theSwitch())
  expect(growthService.setNewsletterOptIn).toHaveBeenCalledWith(false, 'settings')
  expect(await screen.findByText("You won't get the newsletter.")).toBeInTheDocument()
})

test("a failed read doesn't pass for \"off\": the switch is locked and Try again reads it again", async () => {
  growthService.getNewsletterPreference
    .mockResolvedValueOnce({ data: null, error: OFFLINE })
    .mockResolvedValueOnce({ data: { newsletter: true, opted_in_at: '2026-11-01' }, error: null })
  render(<NewsletterToggle />)

  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your newsletter setting.")
  // A subscribed golfer must not be offered a tap that would turn it ON
  expect(theSwitch()).toBeDisabled()
  fireEvent.click(theSwitch())
  expect(growthService.setNewsletterOptIn).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(theSwitch()).toHaveAttribute('aria-checked', 'true'))
  expect(theSwitch()).toBeEnabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(growthService.getNewsletterPreference).toHaveBeenCalledTimes(2)
})

test('a database without the newsletter table yet: nothing is shown', async () => {
  growthService.getNewsletterPreference.mockResolvedValue({ data: null, error: { ...OFFLINE, code: '42P01', missing: true } })
  const { container } = render(<NewsletterToggle />)
  await waitFor(() => expect(container).toBeEmptyDOMElement())
})
