import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getAnalyticsChoice, setAnalyticsOptOut } from '../utils/analyticsConsent'
import { limitSavedFirstVisit } from '../utils/firstVisit'

// Keep this page describing only what Dogleg actually does. If a feature
// changes (new service, push notifications, self-serve account deletion...),
// update the text here and the "Last updated" date.
const LAST_UPDATED = 'December 5, 2026'
const CONTACT_EMAIL = 'hello@dogleg.io'

function EmailLink() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="text-green-700 hover:underline">
      {CONTACT_EMAIL}
    </a>
  )
}

// The on/off choice for Google Analytics cookies. Neither button is selected
// until the visitor chooses, because the default depends on their country
// (Google decides that from their connection, so the page can't know it).
function AnalyticsCookieSetting() {
  const [choice, setChoice] = useState(() => getAnalyticsChoice()) // 'on' | 'off' | null
  const [notSaved, setNotSaved] = useState(false)

  const choose = (next) => {
    const saved = setAnalyticsOptOut(next === 'off')
    // "How you found Dogleg" keeps only the friend tags from now on
    if (next === 'off') limitSavedFirstVisit()
    setChoice(next)
    setNotSaved(!saved)
  }

  const options = [
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' },
  ]

  let status
  if (choice === 'on') status = 'Analytics cookies are on in this browser.'
  else if (choice === 'off') status = 'Analytics cookies are off in this browser.'
  else status = "You haven't chosen yet, so the default applies: off in the EEA, the UK and Switzerland, on everywhere else."

  return (
    <div id="analytics-cookies" className="my-6 rounded-xl border border-green-200 bg-green-50 p-4">
      <fieldset>
        <legend className="font-semibold text-gray-900">Analytics cookies (Google Analytics)</legend>
        <p className="mt-1 mb-3 text-sm text-gray-700">
          Your choice is saved in this browser only, so set it again on other devices or browsers. Off also turns off Google's advertising cookies here and, if you haven't signed up yet, keeps only which friend brought you in "how you found Dogleg" (section 1.4).
        </p>
        <div className="flex gap-2">
          {options.map((option) => (
            <label key={option.value} className="cursor-pointer">
              {/* Real radio buttons (visually hidden) keep this keyboard and screen-reader friendly */}
              <input
                type="radio"
                name="analytics-cookies"
                value={option.value}
                checked={choice === option.value}
                onChange={() => choose(option.value)}
                className="peer sr-only"
              />
              <span className="inline-flex min-w-[4.5rem] justify-center rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 peer-checked:border-green-700 peer-checked:bg-green-700 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2">
                {option.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-sm text-gray-700" aria-live="polite">
        {status}
        {notSaved && ' Your browser would not let us save this choice, so it only lasts until you close this page.'}
      </p>
    </div>
  )
}

function PrivacyPolicy() {
  const navigate = useNavigate()

  // This page is often opened in a new tab (the sign-up form's links do
  // that), where there is no earlier page to go back to. React Router keeps
  // its position in history.state.idx; 0 means this is the first page.
  const goBack = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/')
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-50 shadow-sm">
        <div className="max-w-4xl mx-auto px-4">
          <div className="flex items-center justify-between h-14">
            <button
              onClick={goBack}
              className="flex items-center gap-2 text-gray-600 hover:text-gray-900"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              <span>Back</span>
            </button>
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 hover:opacity-80 transition-opacity"
            >
              <span className="text-2xl">🏌️</span>
              <span className="font-bold text-xl text-green-700">Dogleg.io</span>
            </button>
            <div className="w-16"></div> {/* Spacer for centering */}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-3xl mx-auto px-4 py-8">
        <div className="bg-white rounded-xl shadow-sm p-6 md:p-8">
          <h1 className="text-3xl font-bold text-center text-gray-900 mb-2">Privacy Policy</h1>
          <p className="text-center text-green-700 font-medium mb-2">Dogleg.io</p>
          <p className="text-center text-gray-500 text-sm mb-8">Last updated: {LAST_UPDATED}</p>

          <div className="prose prose-gray max-w-none">
            <p className="text-gray-700 mb-4">
              This Privacy Policy explains what information Dogleg ("we," "us," or "our") collects when you use the Dogleg website and web app at dogleg.io (the "Service"), how we use it, who can see it, and the choices you have.
            </p>
            <p className="text-gray-700 mb-6">
              Questions or requests? Email us at <EmailLink />.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">1. Information We Collect</h2>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">1.1 Information You Give Us</h3>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li><strong>Account information:</strong> your email address, username and full name. If your account was created with a phone number, that number.</li>
              <li><strong>Sign-in information:</strong> your password (we only ever store it in scrambled, hashed form), or, if you use Google Sign-In, the name and email address of your Google account.</li>
              <li><strong>Profile information (optional):</strong> a profile picture, bio, location and handicap, if you add them.</li>
              <li><strong>Golf data:</strong> the rounds you post: course, date, scores (including hole-by-hole scores if you enter them), any caption and photo you add, and the statistics we calculate from them, such as your handicap and Dogleg Scores.</li>
              <li><strong>Social activity:</strong> who you follow, who follows you, and the comments and reactions you post.</li>
              <li><strong>Newsletter choice:</strong> whether you want our newsletter (the optional box when you sign up, or the switch on your Profile page), and when and where you made that choice.</li>
              <li><strong>Invites:</strong> if you joined from a friend's invite link, or from a round a friend shared with you, which friend it was and where in the app they shared the link from (for example their profile or their year in review). If you joined by claiming your name on a friend's round (a claim link), which friend's round it was.</li>
              <li><strong>Messages:</strong> anything you send us by email.</li>
            </ul>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">1.2 Information Collected Automatically</h3>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li><strong>Usage information (Google Analytics):</strong> pages viewed, how you got to Dogleg, device and browser type, and approximate location (such as country or city). See section 6 for cookies and how to turn this off.</li>
              <li><strong>Ad measurement (Google Ads):</strong> when you create an account, and when you post your first round, the app tells Google Ads that a sign-up or a first round happened, so we can see which of our ads bring golfers to Dogleg. It doesn't send your name, email address or anything about your round. It follows the advertising cookie settings in section 6: while those are off, Google gets only a basic, cookieless signal that a sign-up or first round happened.</li>
              <li><strong>Page-view counts (Vercel Web Analytics):</strong> anonymous counts of page visits, collected without cookies.</li>
              <li><strong>Error reports (Sentry):</strong> when something goes wrong in the app (for example, a crash), a report with technical details (such as the error, the page and your browser) and, if you are signed in, your account's random user ID. Reports never include your email address or name.</li>
              <li><strong>Server logs:</strong> our hosting providers keep standard technical logs of requests (such as IP address, time and the address requested) to run the Service and keep it secure.</li>
            </ul>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">1.3 Your Device's Location</h3>
            <p className="text-gray-700 mb-4">
              When you search for a course to add a round, you can choose to search for courses near you, and when you set up a new account you can choose to see golfers who play near you. Your browser will ask for permission first. Your device's location is then used only for that search (nearby courses, or golfers who have posted rounds at nearby courses); we don't save it to your account. You can say no and search by name instead, and you can turn off location access in your browser or device settings at any time.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">1.4 How You Found Dogleg</h3>
            <p className="text-gray-700 mb-4">
              The first time you open Dogleg in a browser, the app notes how you got here: the link, ad or website that brought you, and which friend invited you or whose shared round you opened. That means the campaign tags on the link you opened (the "utm" part, for example utm_source=newsletter), whether you came from a Google ad (only yes or no; we never keep the ad's click ID), the name of the website that sent you (for example www.reddit.com, never the page you were reading), the first page you opened (without anything after the "?"), and the friend's username and where in the app they shared the link from.
            </p>
            <p className="text-gray-700 mb-4">
              This stays in your browser until you sign up. When you sign up, it is saved once with your account. With an email sign-up, a copy also goes into your account's sign-up details until it has been saved, so it still works if you confirm your email in a different browser or app. If you never sign up, it never leaves your browser. We use it to see which links, ads and invites bring golfers to Dogleg, and to credit the friend who invited you.
            </p>
            <p className="text-gray-700 mb-4">
              If you were in the European Economic Area (EEA), the UK or Switzerland when you first opened Dogleg in the browser you signed up in, or you had turned analytics off (section 6) before you signed up, we keep only which friend invited you or whose round you opened, and where they shared it from, because that is needed to credit them. Nothing else is kept. Turning analytics off after you have signed up doesn't change what was already saved with your account (you can still ask us to delete it, see section 7). To tell whether you were in one of those places, the app asks our hosting provider (Vercel) a yes-or-no question, once, based on the country your connection came from. The app gets only the yes or no, never your IP address or country, and if there is no answer it treats you as being in the EEA.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">1.5 The Handicap Calculator</h3>
            <p className="text-gray-700 mb-4">
              On the handicap calculator page (dogleg.io/handicap), the rounds you type in (course and tees, date and score) are sent to our server to calculate your estimate. They are not stored: calculating saves nothing, and you don't need an account.
            </p>
            <p className="text-gray-700 mb-4">
              If you choose "Save these and keep it automatic", those rounds are kept in your browser and, when you sign up with email, in your account's sign-up details, so they are still there if you confirm your email in a different browser or app. They stay there until you save them to your account on the "Add your recent rounds" screen, where nothing is saved until you tap Save. A round you played in the last 8 days is posted with Add Round instead, which opens with it filled in; nothing is posted until you tap Save Round there. Each round is removed from your browser and from your sign-up details as soon as you save it or open it in Add Round (or if it is already in your account). You can also clear them on that screen. If you don't save them, they are removed after 30 days: your browser forgets them, and the copy in your sign-up details is removed the next time you open Dogleg. Once saved, they are rounds in your account like any other (section 1.1).
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">2. How We Use Your Information</h2>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li>Run the Service: create and manage your account and sign you in</li>
              <li>Show and score your rounds, and calculate your handicap, Dogleg Scores and other statistics</li>
              <li>Power the social features: your feed (including choosing the order of posts in it), follows, comments, reactions and in-app notifications</li>
              <li>Send account emails, such as confirming your email address and resetting your password</li>
              <li>Send our newsletter, only if you opted in (you can turn it off at any time on your Profile page)</li>
              <li>Suggest golfers for you to follow, for example people who play near you or who are popular on Dogleg</li>
              <li>Understand how Dogleg is used so we can improve it (analytics)</li>
              <li>See which of our links, ads and invites bring new golfers to Dogleg, and credit the friend who invited you (section 1.4)</li>
              <li>Find and fix bugs (error reports)</li>
              <li>Keep Dogleg safe: moderate content, enforce our Terms of Service, and prevent abuse</li>
              <li>Comply with the law</li>
            </ul>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">3. Who Can See Your Information</h2>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">3.1 Other Dogleg Users</h3>
            <p className="text-gray-700 mb-4">
              Dogleg is a social app. Other signed-in Dogleg users can see your profile (username, name, profile picture and the other details you add, such as your location, handicap and bio), the rounds you post with their scores, captions and photos, your golf statistics, who you follow and who follows you, and the comments and reactions you post. Other users can also find you by searching for your username or name.
            </p>
            <p className="text-gray-700 mb-4">
              If your account has a phone number, it is kept with your sign-in details, not in your profile, and is not shown to other users. Your newsletter choice is not shown to other users in the app.
            </p>
            <p className="text-gray-700 mb-4">
              If you join from a friend's invite link, or sign up after opening a round a friend shared with you, you follow that friend (like an invite link), and they are told you joined so they can follow you back (either of you can unfollow at any time). If you already have an account and log in after opening a friend's invite link on that device, you follow that friend too. Other users can see how many golfers someone has brought to Dogleg, but not who.
            </p>
            {/* Loop 2: the first-round note (database/first_round_notes.sql,
                docs/growth_plan.md 6.12). Approved by the founder and
                live with PR #25 (2026-12-03). */}
            <p className="text-gray-700 mb-4">
              When you post your first round, the friend who brought you to Dogleg (by an invite link, a round they shared, or a claim link) gets one notification saying you posted it and at which course, so they can welcome you. It isn't sent for a private or hidden round, or for a round you add more than a week after playing it, and they can turn these notifications off in Profile, Notifications. So that this happens at most once, Dogleg keeps a small record the first time it checks a round of yours: the first round you post within a week of playing it that isn't hidden (if you had already posted a round, for example before this started, the next such round): your account, your friend's account, that round, when, and whether the notification was sent (or why not, for example because it wasn't your first round, the round was private, your friend had turned these off, or one of the accounts was suspended). It is kept even if you delete that round, nobody can see it in the app, and it is deleted when either account is deleted.
            </p>
            <p className="text-gray-700 mb-4">
              When you post a round, you can say who you played with: golfers who follow you on Dogleg, or just a friend's name. A golfer you tag is told and can log their own score from your round, and the tag shows on your round wherever the round can be seen. A tagged golfer can remove themselves from your round at any time. Your followers are told about your big moments (for example breaking 90 for the first time), and golfers you follow each other with are told when you post a round; private rounds are never announced.
            </p>
            {/* "Claim your round" (docs/growth_plan.md section 6.7, with the
                claimed usernames, the kept removed name and "opened" added).
                Approved by the founder on Dec 2, 2026 (live since the app
                was merged as PR #23). If the founder switches mutual
                follow off (claims.mutual_follow), change "you and that
                golfer follow each other" to "you follow that golfer". */}
            <p className="text-gray-700 mb-4">
              <strong>Names your playing partners type.</strong> When a Dogleg golfer tags who they played with, they can type a friend's first name. Dogleg stores only that name with the round, never a phone number, email or contact. Anyone the golfer sends the round's claim link to can see the names still waiting to be claimed and the usernames of golfers who already claimed theirs, with the course, date and the golfer's own score. If you claim your name, it is linked to your Dogleg account and you and that golfer follow each other (Dogleg notes whether your claim is what made the golfer follow you). If it isn't you, or you don't want to be on it, tap "Remove my name" on the link (no account needed) or contact us. When a name is removed, or a golfer who claimed it takes themselves off the round, Dogleg keeps the name (in small letters) with that round only, so it can't be added to that round again, and the golfer sees that it was taken off. If you come off a round after claiming a name on it (the golfer takes you off, or you take yourself off), Dogleg notes that with that round only, so the claim link can't put you back on it, and the follow your claim made for the golfer is undone unless you are still on another of their rounds. The golfer can also see whether each claim link they sent has been opened (not by whom). Claim links stop working 30 days after the round. You can turn off each kind of notification in Profile, Notifications.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">3.2 Anyone With a Round's Link</h3>
            <p className="text-gray-700 mb-4">
              Each round has its own web page (for example, the link you get from the Share button). Anyone who has that link can open the page, even without a Dogleg account. It shows the round (course, date, score, scorecard and photo), your username, name and profile picture, how many reactions it has, and its comments with each commenter's username, name and profile picture. When a round's link is shared in a messaging or social app, that app may show a preview with the score, course and photo. The picture of your round that you can share from the app is made on your phone or computer; Dogleg doesn't upload or keep it. A link you get from the Share button while signed in also includes your username, so whoever opens it can see who shared it, and a friend who joins Dogleg from it follows you.
            </p>
            <p className="text-gray-700 mb-4">
              We ask search engines not to list round pages in their search results, and the major search engines respect that request. It doesn't make a round private, though: anyone who has the link can still open the page and pass the link on, including anyone who finds it where it has been posted publicly.
            </p>
            <p className="text-gray-700 mb-4">
              Photos you upload (round photos and profile pictures) are stored at public web addresses, so anyone who has a photo's address can view it.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">3.3 Photo Location Data Is Removed</h3>
            <p className="text-gray-700 mb-4">
              Photos taken on phones and cameras often contain hidden information (called EXIF metadata), such as the GPS location where the photo was taken. Before a round photo or profile picture is uploaded, the app re-saves it on your device, which removes this information. This is done in your browser by code that is part of the Dogleg app (nothing is downloaded from another company to do it), and the original photo is never uploaded.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">3.4 Service Providers</h3>
            <p className="text-gray-700 mb-4">
              <strong>We do not sell your personal information.</strong> We use these companies to run Dogleg, and they process information on our behalf:
            </p>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li><strong>Supabase:</strong> hosts our database, user accounts and sign-in, and photo storage. Your account and everything you post is stored with Supabase.</li>
              <li><strong>Vercel:</strong> hosts the Dogleg website, provides Vercel Web Analytics (cookieless page-view counts), and tells the app, as a yes or no, whether a visitor is in the EEA, the UK or Switzerland (section 1.4).</li>
              <li><strong>Google:</strong> Google Sign-In (if you choose to use it), Google Analytics, and Google Ads (measuring which of our ads bring sign-ups and first rounds).</li>
              <li><strong>Sentry:</strong> error monitoring (crash reports, as described in section 1.2).</li>
              <li><strong>An email service:</strong> if we send a newsletter, the email addresses (and usernames) of the golfers who opted in are shared with the email service we use to send it, only to send the newsletter and handle unsubscribes.</li>
            </ul>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">3.5 Legal Requirements and Business Transfers</h3>
            <p className="text-gray-700 mb-4">
              We may disclose information if the law requires it or in response to valid requests by public authorities, or when we believe in good faith that it is necessary to protect the rights, property or safety of Dogleg, our users or the public. If Dogleg is involved in a merger, acquisition or sale of assets, your information may be transferred as part of that deal; we will tell you before your information becomes subject to a different privacy policy.
            </p>

            {/* The year film (/recap, components/YearRecap.js and
                components/recap/). First approved by the founder on
                2026-12-03, with the photos page and its Photos switch
                approved with film v2 on 2026-12-04.
                ONE FILM (founder, 2026-12-05: "No one's video should be
                different from what they see", and for private rounds
                "Show everything"): what the golfer watches is what the
                video and the poster show, private rounds included like
                any other round. The share-safe rule (recap/shareSafe.js)
                is gone. Paragraphs 2 and 3 are rewritten for it, and
                paragraph 1 says private rounds are in the film: wording
                approved by the founder on 2026-12-05 ("Add it. Merge
                it"), with the words on the smaller photo copies in
                paragraph 1 (recap/film/photoLoader.js filmSizedUrl asks
                Supabase Storage's image service for 720 px copies,
                cached about an hour; keep that sentence while it does).
                Keep it describing what ships: one plan (recap/plan.js)
                for the player, the poster (its last frame,
                recap/film/poster.js) and the video
                (recap/film/exportFilm.js), all made on the phone; the
                four switches (recap/switches.js: course names, which
                also takes the names, dates and end line off the map;
                map; handicap; photos) change that one film; the photos
                in the video only, never in the poster; the stand-in
                poster (components/recap/FilmView.js filmPicture: only
                what the film shows, as the switches leave it); the
                simpler version's picture (StoryFallback.js
                storyPicture: what its cards say, never a course, a date
                or another golfer); the /j/(username)/r preview
                (api/_lib/invitePreview.js). A photo is drawn as it is
                and can show anything (a place, people, a name or a day
                written on it), so the "never include" sentence is about
                everything else ("Apart from what your photos themselves
                show"). */}
            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">3.6 Your Year in Review</h3>
            <p className="text-gray-700 mb-4">
              Dogleg can show you a short film of your golf year, made from the rounds you posted that year, private ones included: your shots, rounds and holes, your best round and its scorecard, your birdies, the courses you played, a map of them and the states they are in, your handicap index and how it changed during the year, whether this was your first season on Dogleg, and some of the photos you added to your rounds. We suggest it in your feed from December to mid-January, and it is on your profile all year. The film is put together on your phone from your rounds and our course list (course locations, course and hole lengths, pars and how hard each hole is); nothing new is collected to make it (our photo storage may keep smaller copies of your photos for a short time, so the film loads faster), and only you see it in the app.
            </p>
            <p className="text-gray-700 mb-4">
              At the end of the film, your phone makes a picture of it and, when it can, a video. They stay on your phone: we never receive them. Nothing is posted for you. If you save or share them, you choose where they go. There is one film: the video is that film, and the picture is its last frame. They show only your own golf: your @username; your shots, rounds and holes, by month; whether this was your first season on Dogleg; your best round's score, its score against par, course, date, scorecard and Dogleg Score, and the milestone it reached (such as "Broke 90", "First time under 90", "Personal best" or "Course best"); your birdies, eagles and holes in one, with the course, the month, the hole's length and how hard the hole is; the pars you made; the courses you played, how many rounds at each, and the length of those courses and their holes; the states those courses are in, and how many are abroad; a map of them, with the dates of the rounds it replays and the distances between your courses; and your handicap index, how it changed during the year (on a chart that shows roughly when you played the rounds that count toward it) and, for an index that is new this year, how many rounds it is built from. The video (not the picture) also shows up to 9 of the photos you added to your rounds, each with its month, and your best round's score and date on its photo. Private rounds are in the film like any other round: a private round's course, the day you played it, its scorecard, its photo and its place on the map can all be in the video, and it counts in the picture's numbers. Anyone you send the video or picture to sees what they show. Before you share, you can leave out course names (which also takes the names and dates off the map), the map, your handicap, and your photos. These switches change the film itself, so "Watch again" plays it as you will send it. A photo can show where you played, or who with, even with course names left out. Apart from what your photos themselves show, they never include other golfers' names, a round you deleted or that we removed, or your weekdays, times of day or tee times. They show your personal invite link, www.dogleg.io/j/(your username)/r. From December to mid-January, a preview of that link reads "@(your username)'s (year) in golf", and the page it opens shows your name and photo, as any invite link does, never your film. A friend who joins Dogleg from it follows you (see section 3.1).
            </p>
            <p className="text-gray-700 mb-4">
              On a phone that can't play the film, or when the film can't be made, you get a simpler version of your year instead, in the app, where only you see it. Its picture, which you can share with the same invite link, shows your @username, your numbers of rounds, holes and strokes, how many courses you played, your best round's score (and its score against par, if that is +9 or better), your handicap index and how it changed (or that it is new this year), your birdies, eagles and holes in one, your best Dogleg Score, how many reactions your rounds got, how many badges you earned and your longest run of weeks in a row with a round, with your private rounds counted like any other; it never names a course or another golfer, and it shows no dates. If the film fails after you switched your handicap off, that picture leaves your handicap out. If the film works but its own picture can't be drawn, a picture like that one stands in for it, with the same invite link and only what the film shows, as your switches leave it: your @username, your numbers of rounds, holes and strokes, your best round's score (and its score against par), your birdies, eagles and holes in one or your pars, how many courses you played, your handicap index and how it changed, and your best round's Dogleg Score; never a name, a date, reactions, badges or weeks in a row.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">4. Notifications and Emails</h2>
            <p className="text-gray-700 mb-4">
              Dogleg's notifications (for example, when someone follows you, reacts to or comments on your round) appear inside the app only. We don't send push notifications. You can turn off each kind, or all of them, in Profile, Notifications.
            </p>
            <p className="text-gray-700 mb-4">
              We send account emails, such as email confirmation and password-reset emails, through Supabase. The email that confirms your address has a link and a code; either one confirms your account. We only send newsletters if you opted in. To stop them, turn off "Dogleg newsletter" on your Profile page, use the unsubscribe link in any newsletter, or email <EmailLink /> and we will take you off the list.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">5. Keeping and Deleting Your Information</h2>
            <p className="text-gray-700 mb-4">
              We keep your information for as long as you have a Dogleg account.
            </p>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li><strong>Deleting a round:</strong> you can delete any of your rounds in the app. The round and its photo are removed.</li>
              <li>
                <strong>Deleting your account:</strong> email <EmailLink /> from the email address on your Dogleg account and ask us to delete it. We will delete your account and everything connected to it (your profile, rounds, photos, comments, reactions and follows) within 30 days, and email you when it's done. Account deletion is not yet available in the app's settings.
              </li>
              <li><strong>Removed content:</strong> if we remove content for breaking our Terms of Service, it is hidden from everyone; we may keep a record of it for moderation and safety purposes.</li>
            </ul>
            <p className="text-gray-700 mb-4">
              Copies of deleted information may remain in our providers' backups for a limited time until they are overwritten. Error reports and analytics data are kept for the periods our providers allow and are then deleted.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">6. Cookies, Browser Storage and Analytics</h2>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li><strong>Browser storage:</strong> Dogleg keeps your sign-in session and a few app settings (such as your analytics choice below, and whether you dismissed the "add to home screen" tip) in your browser's local storage. The app needs these to work. Until you sign up, it also remembers there the friend's invite link or shared round you opened (for up to 30 days), a round you started to claim from a friend's claim link (for up to 30 days), and how you found Dogleg (section 1.4), so they can be saved with your account when you join. Once they have been saved, only a note that this is done stays in your browser. With an email sign-up, the round you are claiming (and the score you typed for it) and a reaction or comment you tapped on a shared round are also kept in your account's sign-up details until they have been applied, so they still work if you confirm your email in a different browser or app; after that they are removed from your sign-up details. If you never confirm your email, they stay with that unconfirmed sign-up until it is deleted (you can ask us to delete it, section 7). Rounds you chose to save from the handicap calculator are kept there too, until you save them to your account, clear them, or 30 days pass (section 1.5).</li>
              <li>
                <strong>Google Analytics and Google Ads cookies:</strong> Google Analytics sets cookies (named <code>_ga</code> and <code>_ga_…</code>) to tell visits apart and count returning visitors, and Google Ads can set advertising cookies (named <code>_gcl_…</code>) to measure which ads bring sign-ups and first rounds. We use Google's Consent Mode:
                <ul className="list-[circle] pl-6 mt-2 space-y-1">
                  <li>In the European Economic Area (EEA), the UK and Switzerland, analytics and advertising cookies are <strong>off</strong>. You can turn analytics cookies on below.</li>
                  <li>Everywhere else they are <strong>on</strong> unless you turn them off below.</li>
                  <li>Turning analytics cookies on below allows analytics cookies only; advertising cookies stay as they were.</li>
                  <li>While they are off, Google Analytics and Google Ads do not store or read cookies on your device. Google may still receive basic, cookieless information that a page was visited.</li>
                  <li>Turning them off also deletes the Google Analytics and Google Ads cookies already stored for Dogleg in this browser.</li>
                </ul>
              </li>
              <li><strong>Vercel Web Analytics:</strong> counts page views without using cookies.</li>
            </ul>

            <AnalyticsCookieSetting />

            <p className="text-gray-700 mb-4">
              You can also block or delete cookies and site data in your browser settings. If you block local storage, you won't be able to stay signed in.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">7. Your Rights and Choices</h2>
            <ul className="list-disc pl-6 mb-4 text-gray-700 space-y-2">
              <li><strong>Access and correction:</strong> you can see and edit your profile in the app at any time. To get a copy of your information, email us.</li>
              <li><strong>Deletion:</strong> email us as described in section 5.</li>
              <li><strong>Analytics:</strong> use the analytics cookie setting in section 6.</li>
              <li><strong>Location:</strong> don't use the "near you" course search, or turn off location access in your browser or device settings.</li>
            </ul>
            <p className="text-gray-700 mb-4">
              Depending on where you live, you may have further rights, such as to access, correct, delete or receive a copy of your information, to object to or restrict how we use it, and to withdraw consent. To use any of these rights, email <EmailLink /> from the email address on your account. We will reply within 30 days.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">7.1 California Residents</h3>
            <p className="text-gray-700 mb-4">
              California residents have the right to know what personal information we collect, to ask us to correct or delete it, and not to be treated differently for using these rights. We do not sell personal information. To make a request, email <EmailLink />.
            </p>

            <h3 className="text-lg font-semibold text-gray-800 mt-6 mb-3">7.2 EEA, UK and Swiss Residents</h3>
            <p className="text-gray-700 mb-4">
              We use your information to provide the Service you signed up for (performance of our contract with you); for our legitimate interests in keeping Dogleg secure, fixing errors, understanding basic usage, and crediting the friend who invited you (if you were in one of these places when you first opened Dogleg in the browser you signed up in, that is the only part of "how you found Dogleg" we keep, section 1.4); and, for analytics and advertising cookies, with your consent, which you can withdraw at any time using the setting in section 6. You also have the right to complain to your local data protection authority.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">8. Security</h2>
            <p className="text-gray-700 mb-4">
              We protect your information with measures such as encryption in transit (HTTPS), hashed passwords, and database access rules that limit what each account can read and change. No method of transmission or storage is 100% secure, so we cannot guarantee absolute security.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">9. International Data Transfers</h2>
            <p className="text-gray-700 mb-4">
              Dogleg is based in the United States. Our service providers may store and process your information in the United States and other countries, which may have different data protection rules than where you live.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">10. Children's Privacy</h2>
            <p className="text-gray-700 mb-4">
              Dogleg is not intended for children under 13, and we do not knowingly collect personal information from children under 13. If you believe a child under 13 has given us personal information, please contact us at <EmailLink /> and we will delete it.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">11. Links to Other Websites</h2>
            <p className="text-gray-700 mb-4">
              The Service may link to other websites or services. We are not responsible for their privacy practices, so please read their privacy policies.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">12. Changes to This Privacy Policy</h2>
            <p className="text-gray-700 mb-4">
              We may update this Privacy Policy from time to time. When we do, we will post the new version on this page and change the "Last updated" date at the top. For significant changes, we may also tell you by email or in the app.
            </p>

            <h2 className="text-xl font-bold text-gray-900 mt-8 mb-4">13. Contact Us</h2>
            <p className="text-gray-700 mb-2">
              <strong>Email:</strong> <EmailLink />
            </p>
            <p className="text-gray-700 mb-4">
              <strong>Website:</strong> <a href="https://dogleg.io" className="text-green-700 hover:underline">https://dogleg.io</a>
            </p>

            <p className="text-center text-gray-500 italic mt-8">
              Thank you for trusting Dogleg with your information. ⛳
            </p>
            <p className="text-center text-gray-400 text-sm mt-4">© {new Date().getFullYear()} Dogleg.io</p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PrivacyPolicy
