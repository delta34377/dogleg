import { fireEvent, render, screen } from '@testing-library/react'
import PrivacyPolicy from './PrivacyPolicy'
import { FIRST_VISIT_KEY } from '../utils/firstVisit'

// The page only uses navigate(), so a stand-in is enough (no router needed)
const mockNavigate = jest.fn()
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}))

const renderPage = () => render(<PrivacyPolicy />)

beforeEach(() => {
  window.localStorage.clear()
  window.gtag = jest.fn()
  mockNavigate.mockClear()
})

afterEach(() => {
  delete window.gtag
})

it('shows the analytics cookie switch with no option chosen yet', () => {
  renderPage()
  expect(screen.getByRole('group', { name: /analytics cookies/i })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'On' })).not.toBeChecked()
  expect(screen.getByRole('radio', { name: 'Off' })).not.toBeChecked()
  expect(screen.getByText(/haven't chosen yet/i)).toBeInTheDocument()
})

it('turning analytics cookies off saves the choice and tells Google Analytics', () => {
  renderPage()
  fireEvent.click(screen.getByRole('radio', { name: 'Off' }))

  expect(screen.getByRole('radio', { name: 'Off' })).toBeChecked()
  expect(window.localStorage.getItem('dogleg_analytics_optout')).toBe('1')
  expect(window.gtag).toHaveBeenCalledWith('consent', 'update', expect.objectContaining({ analytics_storage: 'denied' }))
  expect(screen.getByText(/analytics cookies are off in this browser/i)).toBeInTheDocument()
})

it('shows a saved choice when the page opens', () => {
  window.localStorage.setItem('dogleg_analytics_optout', '1')
  renderPage()
  expect(screen.getByRole('radio', { name: 'Off' })).toBeChecked()
})

it('only promises what exists: email deletion within 30 days, no settings or push', () => {
  renderPage()
  const text = document.body.textContent
  expect(text).toMatch(/hello@dogleg\.io from the email address on your Dogleg account/)
  expect(text).toMatch(/within 30 days/)
  expect(text).not.toMatch(/through the Service settings/i)
  expect(text).not.toMatch(/privacy@dogleg\.io/)
  expect(text).toMatch(/We don't send push notifications/)
})

it('section 3 matches what the app does with phone numbers, shared links and photos', () => {
  renderPage()
  const text = document.body.textContent
  // DEPLOY-1: createProfile no longer copies the phone number into the profile
  expect(text).toMatch(/phone number, it is kept with your sign-in details, not in your profile, and is not shown to other users/)
  expect(text).toMatch(/newsletter choice is not shown to other users in the app/)
  // DEPLOY-2: round pages send noindex, but anyone with the link can open them
  expect(text).toMatch(/Anyone who has that link can open the page/)
  expect(text).toMatch(/ask search engines not to list round pages/)
  expect(text).toMatch(/doesn't make a round private/)
  // DEPLOY-3: photos are cleaned in the browser with the app's own code
  expect(text).toMatch(/re-saves it on your device, which removes this information/)
  expect(text).toMatch(/nothing is downloaded from another company to do it/)
  expect(text).not.toMatch(/jsdelivr/i)
})

it('Back goes to the home page when there is no earlier page (opened in a new tab)', () => {
  window.history.replaceState({ idx: 0 }, '')
  renderPage()
  fireEvent.click(screen.getByRole('button', { name: /back/i }))
  expect(mockNavigate).toHaveBeenCalledWith('/')
})

it('Back goes back when there is an earlier page in the app', () => {
  window.history.replaceState({ idx: 2 }, '')
  renderPage()
  fireEvent.click(screen.getByRole('button', { name: /back/i }))
  expect(mockNavigate).toHaveBeenCalledWith(-1)
})

it('covers Google Ads measurement and how you found Dogleg (growth tracking, 2026-11-30)', () => {
  renderPage()
  const text = document.body.textContent
  expect(text).toMatch(/Last updated: November 30, 2026/)
  // the sign-up and first-round tag that fires from utils/adsConversion.js
  expect(text).toMatch(/when you create an account, and when you post your first round, the app tells Google Ads/)
  expect(text).toMatch(/Google Ads \(measuring which of our ads bring sign-ups and first rounds\)/)
  // the first-visit record (utils/firstVisit.js)
  expect(text).toMatch(/1\.4 How You Found Dogleg/)
  expect(text).toMatch(/the link, ad or website that brought you, and which friend invited you or whose shared round you opened/)
  expect(text).toMatch(/only yes or no; we never keep the ad's click ID/)
  expect(text).toMatch(/without anything after the "\?"/)
  expect(text).toMatch(/or you had turned analytics off \(section 6\) before you signed up, we keep only which friend invited you/)
  // turning it off later is not said to change what was already saved
  expect(text).toMatch(/Turning analytics off after you have signed up doesn't change what was already saved with your account/)
  expect(text).toMatch(/if you haven't signed up yet, keeps only which friend brought you/)
  // where the visitor was is checked on the first visit, not where they live
  expect(text).toMatch(/If you were in the European Economic Area \(EEA\), the UK or Switzerland when you first opened Dogleg in the browser you signed up in/)
  expect(text).toMatch(/if you were in one of these places when you first opened Dogleg in the browser you signed up in, that is the only part/)
  // the ads tag follows the advertising cookie setting, not the analytics one
  expect(text).toMatch(/It follows the advertising cookie settings in section 6/)
  expect(text).not.toMatch(/It follows the same cookie settings as Google Analytics/)
  // the sign-up details copy doesn't stay for good
  expect(text).toMatch(/a copy also goes into your account's sign-up details until it has been saved/)
  expect(text).toMatch(/if there is no answer it treats you as being in the EEA/)
  // browser storage is used for this now, so the old promise is gone
  expect(text).not.toMatch(/we don't use them for tracking/)
  expect(text).toMatch(/remembers there the friend's invite link or shared round you opened \(for up to 30 days\) and how you found Dogleg/)
  // a shared round's link makes you follow the friend who shared it
  expect(text).toMatch(/or sign up after opening a round a friend shared with you, you follow that friend/)
  // a log-in only follows the friend for an invite link, not a shared round
  expect(text).toMatch(/log in after opening a friend's invite link on that device, you follow that friend too/)
  expect(text).not.toMatch(/log in after opening one of these links/)
  expect(text).toMatch(/A link you get from the Share button while signed in also includes your username/)
})

it('turning analytics off trims a saved first-visit record to the friend tags', () => {
  window.localStorage.setItem(FIRST_VISIT_KEY, JSON.stringify({
    savedAt: 1,
    record: { utm_source: 'reddit', ad_click: true, referrer_host: 'www.reddit.com', landing_path: '/', inviter: 'mike', eu_limited: false },
  }))
  renderPage()
  fireEvent.click(screen.getByRole('radio', { name: 'Off' }))
  const saved = JSON.parse(window.localStorage.getItem(FIRST_VISIT_KEY))
  expect(saved.record).toEqual({ inviter: 'mike', channel: null, via_round_code: null, eu_limited: true, source: 'invite' })
})

it('the handicap calculator: typed scores are sent to calculate but not stored; "Save these" keeps them until saved, then removes them', () => {
  renderPage()
  expect(screen.getByRole('heading', { name: '1.5 The Handicap Calculator' })).toBeInTheDocument()
  const text = document.body.textContent
  expect(text).toMatch(/are sent to our server to calculate your estimate\. They are not stored/)
  expect(text).toMatch(/kept in your browser and, when you sign up with email, in your account's sign-up details/)
  expect(text).toMatch(/until you save them to your account on the "Add your recent rounds" screen, where nothing is saved until you tap Save\./)
  expect(text).toMatch(/A round you played in the last 8 days is posted with Add Round instead, which opens with it filled in; nothing is posted until you tap Save Round there\./)
  expect(text).toMatch(/Each round is removed from your browser and from your sign-up details as soon as you save it or open it in Add Round \(or if it is already in your account\)\./)
  expect(text).toMatch(/If you don't save them, they are removed after 30 days: your browser forgets them, and the copy in your sign-up details is removed the next time you open Dogleg\./)
  expect(text).toMatch(/Rounds you chose to save from the handicap calculator are kept there too, until you save them to your account, clear them, or 30 days pass \(section 1\.5\)/)
  expect(text).not.toMatch(/USGA|GHIN/)
})
