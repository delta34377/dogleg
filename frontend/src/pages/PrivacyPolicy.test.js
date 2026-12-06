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
  expect(text).toMatch(/Last updated: December 6, 2026/)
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
  expect(text).toMatch(/remembers there the friend's invite link or shared round you opened \(for up to 30 days\), a round you started to claim from a friend's claim link \(for up to 30 days\), and how you found Dogleg/)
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
  // one Save takes every round, whatever its date: a round from the last
  // 8 days is saved there too, and is no longer sent to Add Round
  expect(text).toMatch(/A round you played in the last 8 days is saved there too, and is posted like any new round, so the golfers who follow you can be told about it \(section 3\.1\)\./)
  expect(text).toMatch(/Each round is removed from your browser and from your sign-up details as soon as you save it \(or if it is already in your account\)\./)
  expect(text).not.toMatch(/posted with Add Round instead/)
  expect(text).not.toMatch(/open it in Add Round/)
  expect(text).toMatch(/If you don't save them, they are removed after 30 days: your browser forgets them, and the copy in your sign-up details is removed the next time you open Dogleg\./)
  expect(text).toMatch(/Rounds you chose to save from the handicap calculator are kept there too, until you save them to your account, clear them, or 30 days pass \(section 1\.5\)/)
  expect(text).not.toMatch(/USGA|GHIN/)
})

it('covers claim links and the notification switches ("Claim your round", 2026-12-02, founder approves)', () => {
  renderPage()
  const text = document.body.textContent
  expect(text).toMatch(/Last updated: December 6, 2026/)
  // Spec 6.7, with the claimed usernames the group page shows
  expect(text).toMatch(/Names your playing partners type\. When a Dogleg golfer tags who they played with, they can type a friend's first name\. Dogleg stores only that name with the round, never a phone number, email or contact\./)
  expect(text).toMatch(/can see the names still waiting to be claimed and the usernames of golfers who already claimed theirs, with the course, date and the golfer's own score/)
  expect(text).toMatch(/If you claim your name, it is linked to your Dogleg account and you and that golfer follow each other/)
  expect(text).toMatch(/tap "Remove my name" on the link \(no account needed\) or contact us/)
  expect(text).toMatch(/Claim links stop working 30 days after the round/)
  // What is kept and shown after "Remove my name", and the "Opened" chips
  // (the two data points a verifier found undisclosed)
  expect(text).toMatch(/When a name is removed, or a golfer who claimed it takes themselves off the round, Dogleg keeps the name \(in small letters\) with that round only, so it can't be added to that round again, and the golfer sees that it was taken off\./)
  // ...and a claimer the golfer took off can't come back through the link
  expect(text).toMatch(/If you come off a round after claiming a name on it \(the golfer takes you off, or you take yourself off\), Dogleg notes that with that round only, so the claim link can't put you back on it, and the follow your claim made for the golfer is undone unless you are still on another of their rounds\./)
  // A claim that brought you to Dogleg is an invite too (referrals, channel claim)
  expect(text).toMatch(/If you joined by claiming your name on a friend's round \(a claim link\), which friend's round it was\./)
  expect(text).toMatch(/The golfer can also see whether each claim link they sent has been opened \(not by whom\)\./)
  // Section 4: every kind can be switched off
  expect(text).toMatch(/We don't send push notifications\. You can turn off each kind, or all of them, in Profile, Notifications\./)
  // Section 6: what the browser and the sign-up details keep
  expect(text).toMatch(/a round you started to claim from a friend's claim link \(for up to 30 days\)/)
  expect(text).toMatch(/the round you are claiming \(and the score you typed for it\) and a reaction or comment you tapped on a shared round are also kept in your account's sign-up details until they have been applied/)
  expect(text).toMatch(/If you never confirm your email, they stay with that unconfirmed sign-up until it is deleted \(you can ask us to delete it, section 7\)\./)
})

it('covers the year film, its video and poster, and the /j/(username)/r preview (year wrap v2; one film, proposed 2026-12-05)', () => {
  renderPage()
  expect(screen.getByRole('heading', { name: '3.6 Your Year in Review' })).toBeInTheDocument()
  // the last subsection of section 3, before section 4
  const h36 = screen.getByRole('heading', { name: '3.6 Your Year in Review' })
  const h4 = screen.getByRole('heading', { name: '4. Notifications and Emails' })
  expect(h36.compareDocumentPosition(h4) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByRole('heading', { name: /3\.5 Legal Requirements/ }).compareDocumentPosition(h36) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  const text = document.body.textContent
  expect(text).toMatch(/Last updated: December 6, 2026/)
  // the film is made from every round of the year, private ones included
  expect(text).toMatch(/made from the rounds you posted that year, private ones included:/)
  // made on the phone, never received, never posted for you
  // a picture always, a video when the phone can make one
  expect(text).toMatch(/your phone makes a picture of it and, when it can, a video\. They stay on your phone: we never receive them\./)
  expect(text).toMatch(/Nothing is posted for you\. If you save or share them, you choose where they go\./)
  // founder, 2026-12-05 ("Add it"): the film-sized photo copies
  // (recap/film/photoLoader.js filmSizedUrl) are said out loud
  expect(text).toMatch(/nothing new is collected to make it \(our photo storage may keep smaller copies of your photos for a short time, so the film loads faster\), and only you see it in the app/)
  expect(text).not.toMatch(/nothing new is collected or stored to make it/)
  // ONE FILM (founder, 2026-12-05): what the golfer watches is what the
  // video and the picture show (recap/switches.js, FilmView.js)
  expect(text).toMatch(/There is one film: the video is that film, and the picture is its last frame\./)
  // everything the film draws is listed
  expect(text).toMatch(/your @username; your shots, rounds and holes, by month; whether this was your first season on Dogleg/)
  expect(text).toMatch(/your best round's score, its score against par, course, date, scorecard and Dogleg Score, and the milestone it reached \(such as "Broke 90", "First time under 90", "Personal best" or "Course best"\)/)
  expect(text).toMatch(/your birdies, eagles and holes in one, with the course, the month, the hole's length and how hard the hole is; the pars you made; the courses you played, how many rounds at each, and the length of those courses and their holes/)
  expect(text).toMatch(/our course list \(course locations, course and hole lengths, pars and how hard each hole is\)/)
  // the map, with its dates and distances
  expect(text).toMatch(/the states those courses are in, and how many are abroad; a map of them, with the dates of the rounds it replays and the distances between your courses/)
  // the handicap in every direction, on a chart placed by day
  expect(text).toMatch(/your handicap index, how it changed during the year \(on a chart that shows roughly when you played the rounds that count toward it\)/)
  expect(text).toMatch(/for an index that is new this year, how many rounds it is built from/)
  expect(text).not.toMatch(/only if it went down/)
  // no best-ball card (founder, 2026-12-04)
  expect(text).not.toMatch(/your best score on each hole/)
  // the photos page: in the video only, from every round, up to 9, with
  // their months and the best round's score and date; a photo can show a
  // place or people whatever "Course names" says
  expect(text).toMatch(/whether this was your first season on Dogleg, and some of the photos you added to your rounds\./)
  expect(text).toMatch(/The video \(not the picture\) also shows up to 9 of the photos you added to your rounds, each with its month, and your best round's score and date on its photo\./)
  expect(text).toMatch(/A photo can show where you played, or who with, even with course names left out\./)
  // private rounds like any other ("Show everything", founder, 2026-12-05)
  expect(text).toMatch(/Private rounds are in the film like any other round: a private round's course, the day you played it, its scorecard, its photo and its place on the map can all be in the video, and it counts in the picture's numbers\./)
  expect(text).toMatch(/Anyone you send the video or picture to sees what they show\./)
  // the four switches change the film itself
  expect(text).toMatch(/you can leave out course names \(which also takes the names and dates off the map\), the map, your handicap, and your photos\./)
  expect(text).toMatch(/These switches change the film itself, so "Watch again" plays it as you will send it\./)
  // what is never in it (a photo is drawn as it is, and can show anything)
  expect(text).toMatch(/Apart from what your photos themselves show, they never include other golfers' names, a round you deleted or that we removed, or your weekdays, times of day or tee times\./)
  // the link and its seasonal preview
  expect(text).toMatch(/www\.dogleg\.io\/j\/\(your username\)\/r/)
  expect(text).toMatch(/a preview of that link reads "@\(your username\)'s \(year\) in golf"/)
  expect(text).toMatch(/never your film/)
  // the film itself is not seasonal: suggested in the feed in season, on the profile all year
  expect(text).toMatch(/We suggest it in your feed from December to mid-January, and it is on your profile all year\./)
  expect(text).not.toMatch(/From December to mid-January, Dogleg can show you/)
  // the simpler version and its picture (StoryFallback storyPicture): the
  // in-app cards can name the golfer's courses and friends, as they always
  // have; only the picture never does
  expect(text).toMatch(/On a phone that can't play the film, or when the film can't be made, you get a simpler version of your year instead, in the app, where only you see it\./)
  expect(text).toMatch(/Its picture, which you can share with the same invite link, shows your @username/)
  expect(text).toMatch(/your best Dogleg Score, how many reactions your rounds got, how many badges you earned and your longest run of weeks in a row with a round, with your private rounds counted like any other; it never names a course or another golfer, and it shows no dates\./)
  expect(text).toMatch(/If the film fails after you switched your handicap off, that picture leaves your handicap out\./)
  // the stand-in for the film's picture (FilmView filmPicture): only what
  // the film shows, as the switches leave it
  expect(text).toMatch(/If the film works but its own picture can't be drawn, a picture like that one stands in for it, with the same invite link and only what the film shows, as your switches leave it/)
  expect(text).toMatch(/never a name, a date, reactions, badges or weeks in a row\./)
  // the share-safe rule is gone: nothing says private rounds are kept out
  expect(text).not.toMatch(/aren't private/)
  expect(text).not.toMatch(/From a private round, they show only its numbers/)
  expect(text).not.toMatch(/the photos of your private rounds/)
  expect(text).not.toMatch(/the only days they show/)
  expect(text).not.toMatch(/Apart from your handicap, (they|it) shows? nothing/)
  // the film may say "handicap index"; the ads words stay out of this section
  expect(text).not.toMatch(/USGA|GHIN|official/i)
})

test('explains the first-round note, the email code and the share picture (loop 2)', () => {
  render(<PrivacyPolicy />)
  const text = document.body.textContent
  expect(text).toMatch(/When you post your first round, the friend who brought you to Dogleg \(by an invite link, a round they shared, or a claim link\) gets one notification/)
  expect(text).toMatch(/It isn't sent for a private or hidden round, or for a round you add more than a week after playing it/)
  expect(text).toMatch(/It is kept even if you delete that round, nobody can see it in the app, and it is deleted when either account is deleted\./)
  expect(text).toMatch(/The email that confirms your address has a link and a code; either one confirms your account\./)
  expect(text).toMatch(/Dogleg doesn't upload or keep it\./)
})
