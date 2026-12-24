# Project status

Last updated: 2026-12-24

## Where things stand

- **Production:** dogleg.io, on Vercel and Supabase. Merging to `master`
  deploys it. As of 2026-11-30, `master` holds everything through PR #17:
  - the hardening pass and the social growth release;
  - the Weekly Card;
  - sign-up source tracking (growth step 1a);
  - the handicap calculator (`/handicap`) and "Add your recent rounds".
- **SQL:** the founder pasted all of it, up to and including
  `handicap_page.sql`, on 2026-11-30.
- **Ads, traffic and invites, reviewed 2026-12-11:** the numbers are in
  `docs/google_ads.md` (The live campaign: "Results", "Traffic" and
  "After sign-up"). In short: Google Search brings every new golfer, at
  $20.69 a sign-up in December, almost all through `/handicap`. They
  enter rounds, but nobody follows anyone or has joined by invite, and
  few come back. The same day:
  - the welcome screen's "Dogleg picks" became the founder's account, so
    it is the first golfer offered (ticked) to follow. Change it at
    `/admin/growth`;
  - the ads thread paused two "how to" keywords and confirmed the
    "Strava for Golf" ad lost its test;
  - the notes for PR #30-#33 reached the ads thread.
- **Ads, traffic and invites, follow-up 2026-12-23** (details in
  `docs/google_ads.md`: "Results, 2026-12-12 to 12-22", "After sign-up"
  and Tracking):
  - Dec 12-22: $268.27, 243 clicks, 9 sign-ups at $29.81 each (Dec 1-11:
    13 at $21.45). All 9 from Google via `/handicap`; still 0 invites or
    referrals. The database matches Google Ads day by day (ET).
  - Question searches ("how to calculate…") took about a third of the
    Dec 12-22 spend for 1 sign-up, but over Dec 1-22 they brought 7 of the
    14 sign-ups Google shows a search for (checked 2026-12-24), so no
    negatives were added. No ad or budget change.
  - Sign-ups enter rounds on day one (24 of 36 since Nov 23), then most
    stop: only 6 of those 24 came back to enter a round on a later day.
    New sign-ups have made 0 follows since the founder became the "Dogleg
    pick". A follow tried in the database as one of them went through
    (undone straight after), so most likely they skip that step; GA4's
    `welcome_follow` will tell once it can be read.
  - GA4 couldn't be read: Google Analytics is disconnected in Adspirer.
    Its custom dimensions are listed in Tracking.
  - Spend: the hold stays (22 recorded Google sign-ups of 30, 0 active
    golfers of 10).
  - Open with the founder: reconnect Google Analytics in Adspirer and
    register the dimensions; the "active golfer" definition (0 of 36 meet
    it, 6 of 36 meet "a round on a later day within 14 days"); an email
    service for a weekly
    handicap note (in-app notes don't reach them: 0 of 76 read; 12 of the
    22 December sign-ups ticked the newsletter box, which starts
    unticked; counted twice on 2026-12-24).
- **Sign-up funnel events and four Invite buttons (live 2026-12-11,
  PR #34):** merged at the founder's yes the same day.
  - **Why.** The 2026-12-11 review saw 0 invites in Google Analytics (four
    of the Invite buttons sent nothing) and had no data on where visitors
    stop on the way to an account.
  - **What.** Five Google Analytics events, one per sign-up step:
    `landing_cta` (which sign-up or sign-in button on a public page),
    `auth_view` (the `/login` screen shows a form), `signup_submit` (a
    sign-up is sent, by email or with Google), `email_confirmed` (an email
    sign-up's address is confirmed, by the code or the link) and
    `username_set` (a new Google account picks its username; email
    sign-ups choose theirs in the form, so they never send it). The
    Invite buttons on Profile, Find golfers, the year in review and the
    empty Feed now send `invite_share`, like the others. What each event
    and its details mean: `docs/google_ads.md` (Tracking, and "App changes
    that touch ads") and `frontend/src/utils/signupFunnel.js`.
  - **What stays the same.** Nothing a golfer sees. No address or route,
    `gclid`, the Google tag, the Sign-up conversion (`trackSignUpIfNew`) or
    the First round conversion changes. No names, emails, usernames or ids
    are sent.
- **The sign-up screen, fixed in five places (live since 2026-12-07,
  PR #33):** the founder asked for the sign-up screen to be fixed, and on
  2026-12-07, after being shown the Google line, said to go ahead and
  merge. This is the sign-up / sign-in screen at `/login`.
  - **What was wrong.** Five things, each as a golfer met it:
    1. A golfer works out an estimate on `/handicap` and taps "Save these
       and keep it automatic". The sign-up screen opened scrolled part-way
       down, so the headline and "Continue with Google" were off the
       screen. (The app changes page without reloading, and the browser
       kept the place they had scrolled to on the page before.)
    2. A golfer at the bottom of the form taps "Create Account" with two
       different passwords. "Passwords do not match" showed in a red box
       above "Continue with Google", out of sight, so the button seemed
       to do nothing. The box also stayed there after they had fixed the
       mistake, until the next tap on the button.
    3. A golfer who had not confirmed their email yet and signed in with
       the right password was told "Invalid email or password". There was
       no way to ask for the email again.
    4. A golfer who signed up with Google never saw the line about the
       Terms of Service, the Privacy Policy and being at least 13 years
       old. Those words were only the label of the tick box in the email
       form.
    5. Inside Instagram's, Facebook's and TikTok's built-in browsers,
       where Google refuses to sign in, "Continue with Google" still
       showed, unless the golfer had come from a claim link, an invite
       link or a friend's year film.
  - **What changes for the golfer.**
    1. **The screen opens at the top** (logo, headline, "Continue with
       Google"), whichever button they tapped to get there. Each form on
       it starts at the top too (Sign Up, Sign In, Forgot password?). The
       first page after signing in on this screen also opens at its top.
    2. **The red message shows just above the button they tapped,** in
       view, with the same words as before. It goes as soon as they change
       anything in the form.
    3. **Signing in before confirming says so.** With the right password,
       the check-your-email step opens for that address. Its green box
       reads: "Your email isn't confirmed yet. Tap the link in the email
       we sent you. Can't find it, or the link no longer works? Send it
       again below." The code from the email, typed there, signs them in
       in the same tab. A wrong password still says "Invalid email or
       password".
    4. **The check-your-email step has a new button, "Didn't get it? Send
       it again"** (after an email sign-up too). It reads "Sending…" while
       it works. One line under it says how it went:
       - in the first minute after their sign-up, or after their own last
         send: "Too soon to send another email. Wait a minute, then try
         again." (Nothing is sent. The same line shows when the sign-in
         service itself says to wait some seconds.)
       - after a sign-up: "Asked for a new email. Use the newest one:
         older ones stop working. Still nothing? You may already have an
         account: sign in below."
       - after a sign-in before confirming: "Sent. Use the newest email:
         older ones stop working."
       - when the sign-in service will not send one for now: "Can't send
         another email right now. Try again later."
       - when it could not be reached: "Couldn't send the email. Check
         your connection and try again."

       After a sign-up the new email's link opens the same page as the
       first one's. After a sign-in before confirming it opens the page
       they were heading for this time. The wrong-code message now points
       at the button: "That code didn't work. Check the numbers and try
       again, or send the email again below." (It ended "or tap the link
       in the email.") The step is placed so that its green box is near
       the top of the screen, with the code box and Confirm in view.
    5. **The line above that step says "Confirm your email…" for more
       ways in.** From the calculator: "Confirm your email and your 3
       rounds will be waiting. Nothing is saved until you tap Save." From
       a shared round: "Confirm your email to react and comment on this
       round.", or with a tapped reaction waiting, "Confirm your email to
       send your 🔥 to @mike." (From a claim link, an invite link and a
       year film it already said so.)
    6. **With every "Continue with Google" button there is one small
       line:** "By continuing with Google, you confirm you are at least 13
       years old and agree to the Terms of Service and Privacy Policy."
       The two names are underlined links. It sits right under the button
       on both forms of `/login`, and under the buttons of the claim
       page's "Save your round" sheet, above "Not now". There is nothing
       to tick: Google still starts with one tap.
    7. **Inside Instagram's, Facebook's, Messenger's, TikTok's and
       WhatsApp's own browsers there is no "Continue with Google" on
       `/login`,** whichever page the golfer came from. They sign up with
       email. Where it helps, a line says how to get Google back:
       - from a shared round: "Want to use Google? Go back to the link and
         open it in Safari or Chrome (in most apps: tap ••• and choose
         Open in browser)." on the sign-up form, and "Signed up with
         Google? Go back to the link and open it in Safari or Chrome (in
         most apps: tap ••• and choose Open in browser)." on the sign-in
         form. Invite links and year films already had these two lines,
         and claim links their own.
       - from anywhere else (the home page, the calculator): the sign-in
         form says "Signed up with Google? Open this page in Safari or
         Chrome (in most apps: tap ••• and choose Open in browser)." When
         calculator rounds are waiting it adds: "Your calculator rounds
         stay in this browser, so they won't be waiting there." The
         sign-up form there shows just the email form.
  - **What stays the same.** The address `/login` and every way of
    reaching it. The headline, the three lines under it, the form and its
    boxes, the tick box for email sign-ups and the newsletter box. The
    words of every message that was there before, except the wrong-code
    line (item 4) and the lines above the check-your-email step
    (item 5). The "choose a username" step after Google. Tracking: no
    change to `gclid`, the Google tag or the Sign-up conversion (still
    once per new account, when it first signs in), and no new event.
    Sending the email again stores nothing and counts nothing. No
    database change, nothing to paste, and no change to the Privacy
    Policy or Terms pages.
  - **Known, and left as it is.**
    - A claim link whose round this browser did not keep still reads
      "Create a free account to claim your round." (or "Sign in to claim
      your round.") above the check-your-email step.
    - After a sign-in before confirming, the step still says "We sent it
      to {email}.", which there means the email from when they signed up.
    - A failed "Continue with Google" shows its red message above "Create
      Account" or "Sign In", like every other message, and the screen
      moves to it.
    - Inside those apps' browsers, a golfer whose account uses Google and
      who comes from the home page or the calculator reads nothing about
      Google on the sign-up form. The line is on the sign-in form.
    - Where a page opens was changed for this screen only: arriving on
      it, and leaving it after a sign-in. Other moves between pages are
      as before.
    - When the red message goes at the first change, the form gets
      shorter by the height of the message, so what is on the screen
      slides down by that much. In the test browser the box they were
      typing in stayed on the screen at every size tried. Nobody has seen
      it with a real keyboard up.
    - After a sign-in before confirming, the line above the step ("…your
      3 rounds will be waiting", or the line about a tapped reaction)
      holds in this browser. Calculator rounds and a tapped reaction go
      to the account only with a sign-up; a sign-in or "Send it again"
      adds nothing. So for an account made before they were typed in, the
      email's link opened in another browser signs them in without them.
      The code typed here, or the link opened in this same browser, finds
      them. Nothing is lost: they stay in the first browser.
  - **Checked.** Lint, all the frontend tests and the production build
    pass, in CI's time zone. The new tests are in
    `AuthScreen.fixes.test.js`, grouped by what the golfer sees, with a
    few more in `AuthContext.test.js`, `ClaimPage.test.js` and
    `pendingAction.test.js`. Four of the new behaviours were each undone
    once to see tests fail (opening at the top, the sign-in before
    confirming, hiding Google from every way in, the Google line). The
    built app was also walked through in a test browser (Chromium set to
    four phone sizes: 390 by 844, 390 by 664, 360 by 640 and 375 by 553)
    against a stand-in for sign-in and the database. There, the screen
    opened at the top from the calculator's Save button at all four
    sizes; "Passwords do not match" was on the screen above "Create
    Account" and gone after the fix; with Instagram's browser name there
    was no Google button; the first email and one sent again asked for
    the same return page; and after the code, "Add your recent rounds"
    opened at its top, with the sign-up event and the Ads conversion sent
    once each.
  - **Not checked.** A real phone, Safari, a real on-screen keyboard, a
    real in-app browser, Google sign-in itself, the live site, and the
    live sign-in service. Two things rest on that service and were only
    tried against the stand-in: that it answers "email not confirmed" to
    a sign-in before confirming (if it does not, the golfer reads
    "Invalid email or password" as before, and nothing breaks), and how
    it limits emails. The red message is brought into view by moving
    focus to it, which should also put a phone's keyboard away; only a
    real phone can show that.
  - **With the founder:**
    1. **The Google line** (item 6 above). The founder was shown it on
       2026-12-07 and said to go ahead and merge. The other new sentences
       are quoted above so the founder can read them, and any word can
       still be changed.
    2. **A look at the email allowance of the sign-in service, and at
       which sender its emails go out through** (Supabase dashboard:
       Authentication → Rate Limits, and the email settings). Still
       open: it was not done before the merge. "Send it again" asks the
       same service for its emails as a new sign-up does, so the
       allowance needs room for both. Nobody has looked at those
       settings, and nothing here says what either is.
    3. **Other looks in the same dashboard.** None is needed for the code
       to work. Nobody has looked, so nothing here says how any of them
       is set:
       - Authentication → Rate Limits: the shortest gap allowed between
         two emails to one address. The app takes it to be one minute. If
         it is longer, a golfer inside that gap can read "Wait a minute"
         when a minute is not enough. If it is shorter, the app still
         waits a minute before asking; no harm.
       - Authentication → Emails → "Confirm signup": the `{{ .Token }}`
         line ([below](#loop-2-and-the-share-picture-2026-12-02-live-since-2026-12-03)).
         **Done:** checked in the dashboard on 2026-12-11 (by the
         founder's Duet assistant): the template already has the "Or type
         this code" line, and Email OTP Length is 6. Nothing was changed.
       - Authentication → URL Configuration → Redirect URLs: check that
         the pages sign-ups come back to are listed, for example
         `https://www.dogleg.io/recent-rounds` for calculator sign-ups,
         claim links (`/c/…`) and shared rounds. For a page that is not
         listed, the link in the email (the first or one sent again) can
         open the home page instead, the same as before this change.
       - How long the link and the code in the email last. Nothing to
         change. If it is short, more golfers will meet a link that no
         longer works; the new sentence after signing in and "Send it
         again" are their way back.
    4. **The note for the ads session** (`docs/google_ads.md`, "App
       changes that touch ads", last row), with one line that it is live
       since 2026-12-07 (PR #33). It was handed to the founder to pass
       on, and is not yet confirmed as passed. No ad or address needs to
       change.
    5. **The go-ahead to merge:** given on 2026-12-07.
    6. **Checks by hand on a real iPhone and a real Android phone,**
       which nobody could do here:
       - on `/handicap`, calculate, tap "Save these and keep it
         automatic", and see the sign-up screen open at the top;
       - with the keyboard up in Confirm Password, type a different
         password and press Go: the red message must be in view, and it
         must go when typing starts again;
       - sign up with a real address and tap "Didn't get it? Send it
         again" straight away (expect "Too soon…"), then again after a
         minute (expect the "Asked for a new email…" line, and a second
         email whose link opens the right page);
       - sign in before confirming and see the new sentence; then tap
         the link in the old confirmation email and note what the app
         shows; then use "Send it again";
       - open `dogleg.io/handicap` from a link inside Instagram, go on to
         the sign-up screen, and check that it has no Google button;
       - type the code on a small phone and see the next screen open at
         its top.
- **One Save after sign-up (live since 2026-12-07: built on 2026-12-06 and
  merged as PR #32 when the founder said to merge):** the founder asked
  for this: one Save after sign-up, so a new golfer gets the handicap the
  calculator showed them.
  - **What was wrong.** A visitor works out an estimate on `/handicap`,
    taps "Save these and keep it automatic", signs up and lands on "Add
    your recent rounds". A round played in the last 8 days was left out
    of that Save. It sat apart in an amber box with a "Post with Add
    Round" button, which opened a second form. So a new golfer could end
    one round short of the number the calculator showed them; with three
    rounds, that is two saved rounds and no handicap yet. For a new
    golfer the round could also be lost behind the welcome screens: the
    button took it out of both saved copies and opened Add Round, the
    welcome screens came up over that page, and a button there could
    lead away before it was posted.
  - **What changes for the golfer.** When the page opens with calculator
    rounds, every round is a row in the form, whatever its date. One tap
    on "Save 3 rounds" saves them all, oldest first, and the same screen
    shows "3 rounds saved" and "Your handicap index: 14.2". The amber box
    and the hand-off to Add Round are gone. On such a visit the date
    boxes go up to today, so a round added by hand there can be from this
    week too. On `/handicap`, the note under "Save these and keep it
    automatic" lost its sentence about the last 8 days. On the Save
    screen a grey note says, before the tap: "Rounds are saved by the
    date you played them. For a round from the last 8 days, golfers who
    follow you can get a notification, like any new round." On such a
    visit, when the account has more rated rounds than this page saved,
    the card adds under the number: "Worked out from all your rounds on
    Dogleg, not only these."
  - **What stays the same.** Without calculator rounds (from Stats, the
    welcome screens or the year film), and after Clear, the page is as
    before. Rounds typed there must be 9 or more days old, the grey note
    still says "so nobody gets a notification", and a newer round is
    refused with "Played in the last 8 days? Post it with Add Round
    instead." There is no database change and nothing to paste.
  - **The check for a second open tab.** The same page left open in a
    second tab still shows the rounds after the first tab has saved them.
    (The sign-up tab moves to that page by itself when the email link
    opens in a new tab.) Tapping Save there would save every round a
    second time. So on every Save tap that still has a calculator round
    to send, the page asks the account which calculator rounds are
    already there, and does not send those again. It asks after it has
    saved rounds itself too. So this is covered as well: a Save stops
    part-way in one tab (say the newest round fails on a bad
    connection), the golfer finishes in the other tab, and then taps
    Save again in the first. The first tab finds the last round already
    saved and does not send it again. That holds too when two of the
    rounds read the same (same course, date and score) and the first tab
    never got the answer back for one of them. If the check can't be
    read, the rounds still to send are sent, so a round the other tab
    saved can then go in twice. Not covered:
    - a round whose course, date or score differs between the two tabs
      (changed in either one);
    - rounds typed by hand;
    - Save tapped in both tabs at the same moment.
  - **After the Save.** The handicap is read first. Then the copy of the
    rounds kept in the sign-up details is emptied, and the card waits for
    that, 3 seconds at most. The wait is there so the welcome screens
    that follow don't say the rounds are "ready to save". If emptying it
    takes longer or fails, the card still shows.
  - **The last welcome screen.** A golfer who already has a handicap
    when they reach it reads "Your handicap index is 14.2, and every
    round you post updates it. Your followers will see your rounds in
    their feed.", and the button says "Post a round". Before, that screen
    told them "Post your last round and Dogleg starts your handicap and
    gives it a Dogleg Score." with a "Post my first round" button, a few
    taps after they were shown their handicap. Add Round does not notice
    a repeat, so following it would have saved that round a second time.
    Golfers without a handicap read the same words as before.
  - **Known, and built this way on purpose.** A calculator round played
    in the last 7 days is now a normal post, like one from Add Round.
    (The database counts the 7 days from its own UTC date on the day of
    the Save. When the golfer's own date is a different one, for example
    in the evening in the Americas or in the morning in Asia and
    Australia, the line sits a day earlier or later on their calendar.
    The words golfers read say "the last 8 days", which covers both.)
    Followers can be told (each follower gets at most one note from one
    Save). It can take one of a new golfer's three Welcome Committee
    places, and it counts on the Weekly Card. And for a new golfer who
    comes from the calculator, the "posted their first round on Dogleg"
    note is now used up at this Save. Usually nobody follows them yet at
    that moment, so nobody receives it, and the next round they post is
    no longer announced as their first round. It goes out as an ordinary
    round, or as a big moment (a personal best and so on) if it is one.
    Keeping that note for their next round would need a database change;
    it is not in this build. The founder was told that these rounds are
    posted like any new round, and that this note is used up at the Save,
    and said yes on 2026-12-06.
  - **Privacy Policy.** Section 1.5 has two new sentences, and the date
    at the top reads "December 7, 2026": "A round you played in the last
    8 days is saved there too, and is posted like any new round, so the
    golfers who follow you can be told about it (section 3.1). Each round
    is removed from your browser and from your sign-up details as soon as
    you save it (or if it is already in your account)."
  - **Checked.** The tests for every changed screen pass in CI's time
    zone: the Save screen (`RecentRounds.test.js`), the calculator page,
    the welcome screens, the Privacy Policy, and a walk through the app's
    own screens put together, from landing on the Save screen to the last
    welcome screen (`App.oneSave.test.js`). For the Save screen, the main new behaviours
    were each undone once to see a test fail. The database tests pass
    with the date-played column as a plain date and as a date with a
    time. A new
    section there (`test_handicap_10_estimate.sql`, section 8) saves
    rounds from the last 8 days the way the app does. It checks that the
    estimate still equals the saved handicap, that a friend is told once
    for the whole Save, and that a friend who follows afterwards hears
    about the next round as an ordinary round.
  - **Not checked.** The live site, the live database and a real phone.
    A desktop browser was used only on a local copy of the app with a
    stand-in for sign-in and the database: the whole path, two open tabs
    (also when the Save stops part-way in one tab and is finished in the
    other), and the sign-up tab moving on by itself all behaved as
    described here. The tests use a stand-in for the database too, so
    they pin the order of the calls after the Save, not the reason for
    it (the Supabase client makes a table read wait while the account's
    details are being updated; that was read in its code).
  - **With the founder:** (1) nothing more to approve. (On 2026-12-06 the
    founder said yes to rounds from the last week being posted like any
    new round, the item above, and to the Privacy Policy wording that
    says so, and then said to merge.) (2) the note for the ads session
    (`docs/google_ads.md`, "App changes that touch ads", last row): it
    was handed to the founder to pass on, and is not yet confirmed as
    passed. No ad or address needs to change; (3) now that it is live, one
    check on a real phone, an iPhone and an Android phone if possible:
    from a throwaway account, bring a round from this week through the
    calculator and tap Save once. Then open the Save screen in two tabs
    of one browser, save in one, tap Save in the other, and see that no
    round is doubled.
- **Handicap calculator: a shorter top, and the Date box fixed on iPhone
  (live since 2026-12-06: merged as PR #31 the day the founder asked for
  it and said to merge):** the founder looked at `/handicap` on a phone
  and asked for two things.
  - **The top text.** The long grey paragraph about how a handicap is
    worked out is gone from under the heading. In its place is one line:
    "Enter 3 to 5 recent rounds and get your handicap estimate. Free, no
    sign-up needed." The line about what Dogleg is stays under it,
    unchanged. On a 390 by 844 phone screen the first round's card now
    starts 156px higher (measured in Chromium: 429px down before, 273px
    now), so all of Round 1 is on the first screen and Round 2 starts
    under it. Before, Round 1's Date and Score boxes were near the bottom
    of the first screen. (In a 390 by 844 Chromium window Round 2 fits as
    well; a real iPhone shows a little less, because Safari's bars take
    room.)
  - **The explanation is still on the page**, as the last thing on it,
    under the heading "How a golf handicap is calculated": below the
    calculator and the result, and also in "coming soon". It is there for
    people who searched how to calculate a handicap and for the ad
    headline "Uses Course Rating and Slope". Every promise the ads make is
    still shown before a visitor calculates; `docs/google_ads.md` ("Where
    the page shows each one") lists where, and the tests check it.
  - **The Date box.** On an iPhone the empty "Date played" box was drawn
    wider than its half of the row and ran into the Score box. iPhone
    Safari sizes a date box its own way unless the box's built-in look is
    switched off; the box now switches it off on iPhone and iPad only, and
    the Date and Score boxes share one fixed height (46px). The same rows
    are used by "Add your recent rounds", so it is fixed there too.
    Android and desktop are left as they were, except that the Date box is
    2px taller (now level with the Score box). **This could not be tried
    on an iPhone here** (no iPhone browser in the session): the cause was
    read in the source code of iPhone Safari's engine, and Add Round's
    date box, which has its built-in look switched off everywhere (here
    it is switched off on iPhone and iPad only), has had no such report.
  - **Checked:** lint, all the frontend tests and the production build
    pass. Pictures from Chromium at phone size are in the session's
    scratch folder, not in the repo.
  - **Left for the founder:** (1) look at `/handicap` on your iPhone, on
    the live site: an empty row (the Date and Score boxes the same size
    with a clear gap), then pick a date (it stays on one line and the row
    doesn't jump). The founder was sent a preview link for this before the
    merge; whether it was looked at on an iPhone is not recorded. If the
    two boxes still touch, say so: the fallback is one word
    in `RoundRows.js` (`DATE_IPHONE_FIX` becomes `'appearance-none'`, what
    Add Round uses) and the matching line in `HandicapPage.test.js`;
    (2) pass the note in `docs/google_ads.md` ("App
    changes that touch ads", last row) to the ads session (the founder was
    given it, ready to paste, on 2026-12-06): no ad or
    address needs to change. One wording choice is yours:
    the new section spells out "World Handicap System (WHS)" once. It is
    not on the banned list ("official", "USGA", "GHIN", "Handicap Index"),
    and it can be cut back to "That is the WHS method." if you prefer.
- **Course search finds several words (live in production since
  2026-12-06; merged as PR #30, `4ffe5d0`, after CI passed):**
  the search behind the calculator's course picker (`/handicap`) and "Add
  your recent rounds" wanted the whole typed phrase inside one of club
  name, course name or city, so "torrey pines south", "bethpage black" and
  "papago phoenix" found nothing. Now every typed word only has to be
  found somewhere in the club name, course name, city or state, in any
  order: "torrey pines south", "bethpage black", "papago phoenix", "papago
  az" and "pinehurst no. 2" find their course, and little words never rule
  one out ("papago golf course" finds Papago Golf Club). Only
  `database/handicap_page.sql` changes (the search inside it; the app
  calls it the same way and gets the same kind of list), so **the app
  needs no deploy**: the live page uses the new search as soon as the file
  is pasted. Checked on a copy of the real course list (22,587 courses):
  typed as club and course, or club and city, the course meant is in the
  picker's 8 rows 97 to 99 times in 100 (0 before), 89 in 100 with "golf
  course" typed in place of the club name's last word. What the old
  search found is still listed first ("little club" starts with The
  Little Club, "kansas city" with the clubs of Kansas City). On the live
  server (timed on 2026-12-06 by reading only, old and new side by side)
  an ordinary search took about 65 ms against about 105 for the old one;
  the first letters of a name that nearly every club shares ("go", "golf
  c") took 150 to 195 ms against about 110. The rules are in the comment above
  `dogleg_hcp_course_search` and in
  [database/README.md](../database/README.md#the-course-search). **Applied on
  2026-12-06** after the founder said to: the three functions the file
  changes (`dogleg_hcp_limits`, `dogleg_hcp_pattern`,
  `dogleg_hcp_course_search`) were replaced in one step. Before, the
  other eight functions of the file were checked to be the same in
  production as in the file, so production now matches the whole file
  and pasting it again changes nothing. After, the three were checked to
  be letter for letter the file's, with the same owner and the same
  permissions as before, and the live search was called the way the page
  calls it, signed out: "torrey pines south", "bethpage black", "papago
  phoenix", "papago golf course" and "pinehurst no. 2" each return their
  course, and a tee list and an estimate still work. **Left for the
  founder:** type "torrey pines south" on the live calculator once; and
  pass the note in `docs/google_ads.md` ("App changes that touch ads") to
  the ads session, which this session could not reach. Nothing an ad
  measures changed: no page, address, sign-up step, tag or conversion.
- **iPhone "A problem repeatedly occurred" on /admin (2026-12-01):** this
  appeared after /admin was left open for about an hour. It was not
  reproduced in Chromium (cold loads with an expired token, resume after an
  hour, an hour left open, every token-refresh outcome), so the likeliest
  cause is iOS ending the page's process when the phone woke.
  The wake-up path was hardened anyway:
  - with a saved sign-in, the app now waits up to 10 s (was 2 s) for the
    token renewal, instead of bouncing through /login;
  - a token refresh with an unchanged user keeps the same user object, so
    pages don't re-render.

  The second change also removes a runaway loop on /profile that needs the
  phone's clock about an hour ahead, or a JWT expiry of 90 s or less. Tests
  are in `AuthContext.resume.test.js`. If it happens again, note the app the
  link was opened from and the iOS version, and try Safari itself.
- **iPhone white screen after a long time away (2026-12-02; both parts
  live: PR A as #21, PR B as #22; the founder's real-iPhone check is
  pending):** after another hour away, the installed app (home-screen icon)
  showed a pure white screen. Every screen the app can draw has colour or
  text, so pure white means its code never started: when iOS reloaded
  /admin after throwing the page out of memory, the page, `main.css` or
  `main.js` did not arrive or failed. One cause was reproduced exactly: a
  missing `main.js` after a deploy came back as a web page (Vercel's
  catch-all) and ran as code. The fix, in two pull requests:
  - **PR A:** a boot guard in `public/index.html` shows a grey "Loading
    Dogleg…" screen and, if the app doesn't start, a card with Try again
    and a code (E1-E5); in the installed app it also retries by itself
    (at most 3 automatic reloads in a row, 15/30/60 s apart, never
    offline; a slow start is never thrown away by a quick app switch). `ErrorBoundary`
    now also catches thrown `undefined`/`null`, and errors past every
    boundary show the card (E5). `vercel.json` answers a missing `/static` file with a 404.
  - **PR B:** a small service
    worker, in the installed iPhone app only, so the app opens from the
    phone's own copy when the network is slow (3 s) or gone. Page loads
    still go to the server first, so right after a deploy a slow launch
    can open the previous version; it reloads into the new one when it
    next needs an old page file (another tab), otherwise at the next
    launch. **So database changes must keep working with the previous
    frontend for at least one deploy** (no renaming or removing an RPC,
    column or parameter the live app still calls).
    Kill switch: `REACT_APP_SW_OFF=1` and a redeploy (phones drop the
    worker the next time they open the app with signal); never delete
    `src/service-worker.js`.

  Runbook, codes and kill switch: [ai_context.md](ai_context.md#when-the-app-doesnt-open-boot-guard-and-service-worker).
  If it happens again, a screenshot of the card's code says which step
  failed. Pure white for up to about 12 s can also be a slow or stuck
  `main.css` (nothing, the splash included, can be drawn before it
  arrives); pure white for well over 12 s means the page itself never
  arrived, or WebKit is not drawing. Still to do by hand (list in the
  runbook, "Checks by hand"): on the PR A preview, `/`, `/admin`,
  `/handicap?gclid=x` and `/rounds/x` must still return the page and a
  missing `/static/js/main.00000000.js` must be a 404 (a hard gate before
  merging); then a real iPhone (Airplane Mode relaunch, photo and avatar
  uploads and Google sign-in with the worker on, a device with Screen
  Time "Limit Adult Websites" on, and the grey splash and card on real
  WebKit with `main.js` blocked).
- **Claim your round v1 (2026-12-02):** merged (PR #23, then #24 "Played
  with: adding someone saves at once") and live. Its section below was
  written while it was being built; the founder steps there are history.
- **Loop 2 and the share picture (2026-12-02):** merged as PR #25 and
  live since 2026-12-03, SQL applied. Tagging inside Add Round, the
  6-digit sign-up code, the "your friend posted their first round" note,
  and the round's picture shown by itself after Save Round with a big
  Share button. The founder adds the `{{ .Token }}` line to Supabase's
  "Confirm signup" email. Details:
  [below](#loop-2-and-the-share-picture-2026-12-02-live-since-2026-12-03).
- **Year in review v2, "Your 2026 film" (2026-12-02):** merged as PR #26
  (`fe3bf07`) and live since 2026-12-03; `year_wrap.sql` applied in
  production straight after ("self-test | ok (17 golfer-years)", "video
  switch | true", "get_year_wrap | ok"). Privacy 3.6 approved; the ads
  session was told before and after. Left for the founder: the Redirect
  URL check and the phone check (founder steps 4 and 5). Details, the
  video kill switch and known limits:
  [below](#year-in-review-v2-your-2026-film-2026-12-02-live-since-2026-12-03).
- **Year film: founder feedback round 1, the Daylight look and the
  share-safe rule (built 2026-12-03 and 2026-12-04):** merged as PR #27
  (`7b8eff8`) and live since 2026-12-04. Privacy 3.6's second and third
  paragraphs carry the wording the founder approved with "merge it"
  (`2bebcc4`). Left for the founder: watch the film once on the phone, to
  the end, and share it once. The founder's notes on their own film, the
  look they picked from three drafts, the fixes from its review and the
  final checks:
  [below](#year-film-founder-feedback-round-1-and-the-daylight-look-built-2026-12-03-live-since-2026-12-04).
  The ads session was told on 2026-12-03, before the merge (the restyled
  landing card, the new preview picture, the Feed banner and button
  colours; same URLs, no flow, conversion or tracking change). On
  2026-12-04 the founder decided one share-safe rule for everything that
  can be shared from the film (built on the same branch, with the fixes
  from its first six reviews, rounds 0 to 5, all in PR #27:
  [the share-safe rule](#the-share-safe-rule-founder-decision-2026-12-04)).
  The fixes from its seventh, eighth and ninth reviews (rounds 6 to 8:
  the tap-through cards only the golfer sees, the field inventory and
  wording; nothing that can be shared changes) shipped with film v2 in
  PR #28 (`861bd90`), **live since 2026-12-04** (Pacific time).
- **Year film v2 (live since 2026-12-04):** the "My year in photos" page,
  the best round's marks for bogeys too, and no best-ball card. Approved
  by the founder; merged as PR #28 (`861bd90`) with the round 6 to 8
  fixes, the Claude Code setting and the photo storage fix's files. The
  new `year_wrap.sql` was applied right after the release was live
  (report: self-test ok, video switch true, get_year_wrap ok; the live
  function's body hashes to `4211d62fea7d9342a6176e6f77258788`).
  [Below](#year-film-v2-photos-page-scorecard-marks-and-no-best-ball-card-live-2026-12-04).
- **Year film: founder feedback on film v2 (2026-12-05), approved:**
  one film (what the golfer watches is what the video and the poster
  show, private rounds included), the share button's new label ("Save or
  share your video") and a faster start, with the rewritten Privacy
  Policy 3.6. The founder approved the wording, with the words on the
  smaller photo copies added ("Add it. Merge it").
  [Below](#year-film-founder-feedback-on-film-v2-one-film-button-label-faster-start-2026-12-05).
- **Older notes:** the sections below describe each release as it was
  being built. Their "on a branch" and "not yet on master" lines are
  history.

## Year film: founder feedback on film v2, one film, button label, faster start (2026-12-05)

**Status: approved by the founder on 2026-12-05** ("Add it. Merge it"):
the Privacy Policy 3.6 wording as drafted, plus the words on the smaller
photo copies in paragraph 1. It ships together with that 3.6, "Last
updated: December 5, 2026".

The founder's feedback on the live film (2026-12-05), in their words:

1. "Send to my golf group should instead say save/share your video or
   something like that"
2. On the "Different in your video" chip under the best round's
   scorecard: "No one's video should say different in tube video on the
   bottom. That's stupid and unclear", "No one's video should be
   different from what they see. What is the point of that" and "No -
   the video showing locations is fine". Asked what one film should show
   for private rounds, they chose **"Show everything"**: private rounds
   appear like any other round (course, date, scorecard, photo and map
   pin) in the film and in the video and poster.
3. "It takes a while to load the video to start"
4. "Do the birdies load faster on individual basis if there are more to
   load" (answered: they already land faster when there are more; no
   pacing change).

What was built (`git log 2d6aa3b..HEAD` on the branch):

- **The label** (`58ecf50`): the primary button says what it gives:
  "Save or share your video", else "Save or share the poster", else
  "Send my link"; "Getting your video ready… N%" while it is made.
- **A faster start** (`23c8f71`, with a review fix in this round): the
  photos part loads a film-sized copy of each photo from Supabase
  Storage's image service (about 50 KB instead of about 4 MB), all at
  once; the film's font, the dog and the map's outlines start loading as
  the page opens; the year's data is asked for during the first render.
  In the lab, on a phone-like setup, the film starts about twice as fast,
  keeps all its photos and almost stops stuttering.
- **One film** (`18e0b47`, `ce99314`): the share-safe rule
  (`recap/shareSafe.js`, `audience.js` and their tests) is gone. One plan
  is played, drawn as the poster (its last frame) and encoded as the
  video. No "Different in your video", "Not in your video" or "What
  friends see" chips and no "Preview what friends see". The four switches
  (Course names, Map, Your handicap, Photos) change that one film, and
  "Watch again" plays it as it will be sent. Private rounds, Dogleg
  Scores, badge milestones and the handicap chart by rated day are in it.
- **Review fixes, Privacy Policy 3.6 draft and docs** (this round's
  commit): four verifiers (code review, one-film check with pixels and
  the real app, speed lab, full checks) found no code mismatch between
  what plays and what is sent. Fixed:
  - the year's data was asked for up to 4 times on a cold open (React
    throws away renders of a page it can't show yet): now one request
    per opening, kept outside React (`wrapService.js`
    `yearWrapRequest`), with a StrictMode test;
  - a stalled image service made the start slower than before: a
    film-sized copy now has 2.5 s of its own, so the original still
    loads within the photos' 5 s;
  - "Watch again" after a switch looked dead for seconds (up to about
    8 s with one photo that never answers): the film made again keeps
    the photos it had and waits only 300 ms for a missing one, and the
    button says "Getting your film ready…" (busy) while it waits;
  - where no video can be made (video setting off, the lite film, a
    phone that can't, a failed video), the end screen says "In your
    film" and that what is shared is the poster, instead of promising a
    video;
  - the stand-in poster (only when the poster itself can't be drawn)
    now shows the end card's under-par cell as it is (e.g. BIRDIES &
    EAGLES with "including N holes in one"), never a split count the film
    doesn't show;
  - the simpler version's highlights card counted a hole in one as an
    eagle too ("2 eagles" for one eagle and one ace) while its picture
    named them apart: the card now names them apart as well (and the
    test fixture counts v1 eagles as the SQL does);
  - after "Your handicap" was switched off and the film then failed, the
    simpler version showed a handicap card its picture left out: the card
    is gone too;
  - the best round's caption ("Show as text", screen readers) now says
    its Dogleg Score pill, as the film shows it.
  - Privacy Policy 3.6 rewritten for one film (paragraphs 1 to 3) and its
    test rewritten; `docs/share_safe_inventory.md` is now the one-film
    inventory; `docs/ai_context.md` and `database/README.md` updated.

**The founder's decisions (2026-12-05):**

1. The new 3.6 is approved as drafted. On the smaller photo copies (since
   the faster start, the app asks the photo storage's image service for
   720 px copies, which it may cache for about an hour) the founder chose
   to say it ("Add it"): paragraph 1 now reads "nothing new is collected
   to make it (our photo storage may keep smaller copies of your photos
   for a short time, so the film loads faster), and only you see it in
   the app". Keep that sentence while `photoLoader.js` `filmSizedUrl`
   asks for copies.
2. "Merge it". After the merge: the phone checks in `database/README.md`
   ("Year wrap v2", the checks by hand). No SQL to paste: `year_wrap.sql`
   changed only in a comment.

Not raised as decisions, and true as the policy reads: the video's
handicap chart has a point per rated day (before, one per month); the
simpler version's in-app cards show more than its picture (course names,
the best round's day, your biggest fan and playing partner; the cards
are in the app only); the picture is the end card (numbers only), so
private rounds' details are said to be in the video.

Left as they are (not one-film mismatches; noted for later): on a short
phone the player moves the cover's and end card's art into its visible
band (the facts are the same as the video's); turning "Your handicap" off
can refill the end card with another cell (ROUNDS, or the best round's
DOGLEG SCORE in a nearly empty card); with Course names off, a one-club
year whose club has no US state has no courses part; a year of more than
150 rounds mixes v1's totals with counts from its newest 150 rounds.

## Year film v2: photos page, scorecard marks and no best-ball card (live, 2026-12-04)

Built in a scratch copy of the app on 2026-12-04, after the photos page
mock. The founder watched renders of their own film and approved it:
"push it live and merge it". Ported
the same day onto `claude/sleepy-carson-xx3ek6`, on top of the round 6 to
8 fixes, and shipped with them in PR #28 (`861bd90`), **live since
2026-12-04** (Pacific time; the merge was at 00:01 UTC on 2026-12-05).
`year_wrap.sql` was applied straight after Vercel's production release
was Ready. The read-only check afterwards: the function is this file's
version and sends photos, only signed-in golfers can call it, the video
switch is on, and no round photo in production would be skipped by the
app's address rule.

The founder's feedback on the photos mock: "Why only 5 photos? Also the
best scorecard should do something showing birdies and bogeys etc - either
a color or the square vs circle or something. And let's get rid of the
best ball scorecard". Their decisions:

- **Marks for bogeys too, whatever the score.** The best round's
  scorecard circles a birdie and double-circles an eagle (green line,
  light green inside), and squares a bogey and double-squares a double
  bogey or worse (orange line, light orange inside). Before, past +9 (+5
  on a nine) the card showed birdie circles only, and bogey squares were
  pale gray and hard to see. The big to-par number and the par totals
  still stay hidden past +9 on an 18 and past +5 on a nine, as before. A private best round in the shared video still has
  no card at all. Three looks were drawn and judged (lines only, lines
  with colour inside, colour boxes with no lines); lines with colour
  inside won, because the shape still tells a birdie from a bogey for a
  colour-blind viewer. The judges' tweaks are in: orange lines for
  squares, a darker green for circles, one light orange for every score
  over par, the colour fading in just behind its line, a little more room
  for double marks at the card's edges, slightly rounded square corners,
  and two-digit scores (10 and up) at 13 u inside their square.
- **No best-ball card.** Gone from the film, the shared video, the text
  view, the captions and the proposed Privacy Policy 3.6 wording. It held
  8.0 s. `get_year_wrap` sent nothing only for it (a course's pars still
  feed the courses part's skyline), so `year_wrap.sql` doesn't change for
  this.
- **The freed time goes to the photos page and to undoing its
  squeezes.** The page now always has its full version, up to 9 photos,
  with the finished page held 2.3 s. The map is never sped up for it and
  the end card is always 5 s. The longest possible film is 51.85 s
  without the page and 57.35 s with nine photos, under the 60 s cap, so
  the shorter page, the shorter end card and the quicker map replay are
  gone from the code. Should a part ever grow, the page takes fewer
  photos, then leaves itself out; it never touches another part.

Code: `recap/plan.js` (`noteFor`, `cardBlocks` with `parTotals`,
`fitPhotos`), `derive.js` and `shareSafe.js` (`notation` 'marks' or
'none'), `film/notation.js`, `film/kit.js`, `film/theme.js` (`rust`,
`peach`), `recap/photos.js`, `contracts.js`, `audience.js`, `copy.js`,
`film/beats/index.js` (`bestball.js` deleted), `mapTour.js` (back as it
is live). Tests use made-up rounds only; the share-safe invariance test
adds seasons whose 18s are all past +9, so the shared best round's
squares are proved to come from its own scores and pars alone, and it
now gives a moved private round another photo (or none), so a private
photo in the shared video would show. `recap/shareSafe.marks.test.js`
(new) re-scores private cards and compares every frame of the shared
video.

**The port to the branch (2026-12-04).** The scratch build started from
`7b8eff8`, so it was merged onto the branch three ways: committed on
`7b8eff8` and cherry-picked (no conflict; `shareSafe.invariance.test.js`
keeps round 7 and 8's key and name fuzzing and gains the photo and marks
cases), and the docs merged with round 8's as their base (the inventory
keeps every round 6 to 8 row). The final check's two small points are
fixed: the **Photos** switch's line now reads "Video only. A photo can
show where you played, or who with." (it said only "where you played",
while Privacy Policy 3.6 and the inventory say "or who with"; the
founder's end-screen render shows the old line), and a code comment's
example date is a made-up one.

**Round 8's wording leftovers (fixed with the port, wording only; nothing
drawn or shared changes).** The inventory said the handicap is shared only
with "Your handicap" on, but the simpler version's picture and a stand-in
made before the film's data have no switch and show it (as Privacy Policy
3.6 says); its rows now say where the switch applies. The best round's
dot can open a line whenever one word of the place fills the card's line
(from about 29 letters on its side at 568 wide, 32 upright at 320, 40 at
390), not only for a 40-letter word (`ai_context.md`, `StoryFallback.js`
`placeAndDay`, round 8's section). Round 8's step counts treated 500 px
upright as a size class: 125,172 steps within a class and 2,440 across
one (not 124,440 and 3,172); the conclusions hold. A card's lines stay put
as the window grows taller, not wider, and 500 px on its side is a size
class too. `cardFit.js`, `StoryFallback.js` and `ai_context.md` no longer
say every card fits with no scroll: below `FIT_FLOOR` a card scrolls.

**Review of the port (2026-12-04).** Four small points, all fixed on the
branch:

- **Photo addresses.** `photoUrlOf` (`normalizeWrap.js`) refused `..` in a
  photo's address but let `%2e%2e` through, which a browser reads as `..`:
  a golfer could have pointed their own round's photo out of the
  round-photos bucket, to another address on the project's server (fetched
  with no sign-in, and only in their own film). The path now takes no
  %-escapes (the app's own addresses never have any, and none of the live
  ones do), and the address the browser will fetch must still be inside
  the bucket. `photos.test.js` tries the escaped forms.
- **Privacy Policy 3.6.** A photo is drawn as it is, so it can show a name
  or a day written on it (a photo of a scorecard). The sentence "They never
  include other golfers' names, ... or tee times; the only days shown are
  ..." now starts "Apart from what your photos themselves show", so it is
  about everything the film itself writes. The photo sentence ("A photo
  can show where you played, or who with, even with course names left
  out") and the Photos switch's line are unchanged.
- **Photos freed when the page closes.** The page starts loading the
  photos before the film opens (and while it waits for a late profile),
  but only the film freed them. Closing the page before any film was
  shown left up to about 7 MB of shrunk photos until a reload. YearRecap
  now frees them when it closes too (`YearRecap.test.js` checks it).
- **Inventory.** The picture's BEST ROUND tile's "+N vs par" row said
  "+5 on a nine", but that tile is only ever an 18 and shows its to-par
  at +9 or better; the row says so again.

**The SQL, and the order of the release.** The photos page needs each
round's photo from `get_year_wrap`, so `database/year_wrap.sql` changes:
each round in `wrap.rounds` gets `photo` (its `photo_url`, or null). Paste
the whole file after the release is live, as
[database/README.md](../database/README.md#the-photos-page-december-2026)
says. It is one transaction that replaces `get_year_wrap` (same
arguments; its grants are given again as they are) and its self-test (the
same as live), and ends with the same report. No table or column changes
(`rounds.photo_url` is already there), so `security_hardening.sql` needs
no re-run, and nothing else needs pasting. Either order works:

- New app, old SQL (until the paste): no round has a `photo`, so the film
  has no photos page and no **Photos** switch and plays as before, never
  the v1 story and nothing reported (`recap/photos.test.js` and
  `FilmView.test.js`, "a get_year_wrap from before the part": every
  persona, every switch set; they fail if a missing photo throws).
- Old app (`7b8eff8`, live), new SQL: its `normalizeWrap` builds each
  round field by field, so the extra field is dropped. Checked by running
  `7b8eff8`'s own code on every persona with a `photo` on every round (a
  harness outside the repo, 62 tests): the normalized wrap, both films'
  plans (prepared and valid) and every shared output are the same as
  without it, and `getYearWrap` gives the full film with nothing
  reported.

Read-only check after pasting (the function's code is the file's, which
mentions `photo_url`; before the paste: `85dd25d666336c4032ad6caa40500139`
and false):

```sql
select md5(p.prosrc), position('photo_url' in p.prosrc) > 0 as sends_photos
from pg_proc p where p.oid = 'public.get_year_wrap(integer, text)'::regprocedure;
-- 4211d62fea7d9342a6176e6f77258788 | true
```

## Year film: founder feedback round 1 and the Daylight look (built 2026-12-03, live since 2026-12-04)

Built on 2026-12-03 on `claude/sleepy-carson-xx3ek6` (code as of the
sixth review's fixes, three commits after `4089451`, the founder's
share-safe rule of 2026-12-04
([below](#the-share-safe-rule-founder-decision-2026-12-04)), the
seventh review's map fixes on top of it, and the fixes from the rule's
reviews: round 0 (`047f79a`), round 1 (`da8273e`), round 2 (`4722b38`),
round 3 (`ec86bbb`), round 4 (`6e68bc7`) and round 5 (`39d87d8`)), on
top of the film of PR #26 (`fe3bf07`). **Merged as PR #27 (`7b8eff8`, with the
approved Privacy 3.6 wording, `2bebcc4`) and live since 2026-12-04**
(the local `master` branch is an old copy at PR #11, so compare with
`origin/master`). The fixes from the rule's seventh, eighth and ninth
reviews (rounds 6 to 8, below) came after the merge and shipped in
PR #28 (`861bd90`), live since 2026-12-04.
There is no SQL to paste for these (`year_wrap.sql` is unchanged; film
v2, which ships with them, changes it:
[its section](#year-film-v2-photos-page-scorecard-marks-and-no-best-ball-card-live-2026-12-04))
and the video kill switch works as before. The film's code map
and rules: [ai_context.md](ai_context.md#year-in-review-the-film); its
known limits: in the film's section
[below](#year-in-review-v2-your-2026-film-2026-12-02-live-since-2026-12-03).

**What the founder sees (live since 2026-12-04).**
- The film in Dogleg's own look ("Daylight"): white, the app's greens, gray
  text, one orange flag, big numbers and titles in Outfit ExtraBold, the
  dog large on the cover, the end card and the poster, and a dogleg hole
  drawn from above on the cover and under the end card's link.
- Slower where they asked: the best-ball card holds 8.0 s; birdies land
  one at a time and the full grid stays at least 3 s; every count runs 1,
  2, 3 ... with "1 birdie", not "1 birdies".
- The season of shots as towers of rounds, one column per month; the best
  round on a green card with its scorecard as a white app-style card; the
  courses as a list (name, "N rounds", a bar that long).
- The map zooms in on groups of nearby courses, so short trips show, and
  rests at least 1.6 s on each close-up (their own film: 1.7 s and 1.6 s),
  unless a very busy replay has to be squeezed into the map's 11.5 s
  (down to about 1.0 s, with six one-club stops in a row).
- The end card without the "season print" band. Films run up to 60 s
  (the longest possible plan is 59.5 s).
- The Feed banner, the `/j/{username}/r` landing (a white card) and the
  link preview picture (`og-recap-v2.png`) in the same look.

**Founder steps.**
1. Done 2026-12-04: "merge it" (PR #27 merged; it also approved the
   Privacy 3.6 wording, applied in `2bebcc4`).
2. Now that it is live: watch your film once on your phone, to the end,
   and share it once with "Send to my golf group".

**Ads heads-up, sent 2026-12-03, before the merge (not a founder step):**
the restyled `/j/{username}/r` landing card, the new preview picture's file
name (`og-recap-v2.png`; `og-recap.png` kept), and the Feed banner and
"Watch my 2026 film" button colours (signed-in screens only). No URL,
route, redirect, gclid, gtag, conversion, `trackSignUpIfNew` or sign-up
change, and no new tracking. Nothing since (the fourth to seventh
reviews' fixes, the share-safe rule and its review's fixes) touches
those, so no second message is needed. Two details
the message put more briefly than the change (seventh review; recorded
here, not resent): the Feed banner did not only change colour, it also
gained a small picture of the dog left of its words (same words, same
link, signed-in screens only); and the landing card's new look includes
the dog-and-hole picture at its top (the same art as `og-recap-v2.png`).
The banner is on signed-in screens only, the message named the landing's
restyle, and nothing ads measure changes.

**Privacy 3.6, applied 2026-12-04 (`2bebcc4`, approved with the
founder's "merge it"):** the wording for the share-safe rule. Since that
rule, the video, the poster and every picture show less than 3.6's
second and third paragraphs listed before (no Dogleg Score, badges or
weeks in a row anywhere shared; the courses counted are those with
public rounds; without the year's rounds no best round or birdies on a
picture), so the old text listed more than is shown. Four things it
didn't name were already shown before the rule (in PR #26's film): a
new index's "built from N rounds" (the shared handicap part and the stand-in's HANDICAP tile; part
of the handicap, the rule's one exception: it counts the year's rated
rounds, private ones included, so a private round's course can change
it), how many of the public courses are abroad ("Across 3 states · 1
abroad"), eagles and holes in one in the video ("14 birdies & eagles",
"Hole in one", "Eagle on a par 5"; the old second paragraph named only
birdies), and the simpler version after the film fails (the old third
paragraph named only a phone that can't play the film); none of the last
three moves with a private round's day or course. The approved wording
names all four. Five things can now appear where they didn't (each the
same whatever a private round's day or course): for a golfer with a
course played only in private rounds, the shared film's states line
("across 3 states", "in Arizona") now names the public courses' states
(before, it was left out for them); on a stand-in picture, a public best
round's score against par when a private round has the same score (the
tie now always goes to the public round; before, the poster's stand-in
left the to-par out for any tie, while the shared film and, in PR #26,
the early stand-in and the simpler version's picture already
showed it), both allowed by the old 3.6; on a picture, a hole in one
named as one ("+ 1 hole in one", "+ 1 eagle, 1 hole in one" or a HOLE IN
ONE tile), where PR #26's picture counted it as an eagle ("+ 1 eagle";
the old third paragraph said "birdies and eagles", and the approved
wording names holes in one); on a picture, birdies, eagles and holes in
one at nine-hole courses (PR #26's picture took `get_year_recap`'s
counts, which leave out every card of 9 pars, so a golfer whose
hole-by-hole rounds were all at nine-hole courses had no BIRDIES tile;
the pictures now take the film's own counts, as the video already did;
allowed by the old 3.6); and as the shared best round (the video,
its poster and end card, and the pictures), a lower 18 that the engine
doesn't count for records (a differential outside -10 to 150 at its own
course): a private one with its score only (since the rule's round 0), a
public one with its course, date and card (since round 2), where
PR #26's video showed `get_year_recap`'s lowest counting 18; the golfer's
own film keeps that one and marks the part "Different in your video"
(3.6 names the best round's score, to-par, course, date and card, not
how the best round is picked). The two paragraphs, word for word as
live since `2bebcc4`, are in
[the share-safe rule](#the-share-safe-rule-founder-decision-2026-12-04).


**What changed.** From the founder's notes on their own film: the
best-ball card holds 8.0 s; birdies land one at a time, 0.34 s apart
(about 3 a second) for up to 13 badges, a little faster from 14 (a bigger
grid speeds up so the last has landed by about 5.4 s: after the sixth, 14
badges land 0.325 s apart and 20 land 0.19 s apart) and the
finished grid holds at least 3 s (the part is 6.5 to
9.5 s; 6.0 s in a lite film); every count runs 1, 2, 3 ... with the
singular at 1 (count-ups no longer start at 10); the map's camera zooms in on groups of nearby courses
(`mapTour.js`; the map is 8.0 to 11.5 s) and its replay never stops at the
same place twice in a row; the end card's season print is gone; both caps
are 60 s (longest plan 59.5 s; `rich` 56.0 s). Then the founder picked the
"Daylight" look: white, Dogleg's greens, gray text, one orange flag,
Outfit ExtraBold for big numbers and titles (in place of Instrument
Serif), the dog on the cover, the end card and the poster, a dogleg hole
drawn from above, the best round's scorecard as a white app-style card on
a green card, and the courses as a labelled list (name, "N rounds", a bar
that long). The Feed banner, the `/j/{username}/r` landing (a white card),
"Add rounds" and the link preview picture (`og-recap-v2.png`) follow it.

Fixes from the Daylight review (same branch):
- Less like the other golf app's film: B2 is now the season as towers of
  rounds (one column per month, each round a block as tall as its strokes,
  biggest at the bottom; "11 rounds in 9 months" under it), not rows of
  per-hole bars with "N rounds · N holes"; the cover says "My season in
  golf", never "My season, hole by hole".
- Short phones: the player passes the film the band between its bars. At
  390x664 and 375x553 in Safari the cover's hole is drawn smaller towards
  its green, the end card's hole smaller under the link (left out at
  375x553), and the end card's header card and tiles start 24 or 48 u
  lower. The poster and the video never change.
- The birdie grid no longer cuts a club name mid-word (two lines up to 16
  holes, else whole words; only a single word wider than its badge is
  still shortened with "…"); a club named after a state keeps "GC" or
  "CC" ("Colorado GC", never "Colorado" under "Across 3 states").
  Elsewhere (the courses list, the best round's course line, the map's
  captions and end line) a very long name is still shortened with "…".
- The map: the label two nearby clubs share is the replay caption's club
  while it is on (since the fifth review: that club's name or none); a close-up names its state in a free corner; a label an
  arc still crosses sits on a white tag; its border layers are cached by
  the view they paint (the app and share films shared one cache keyed by
  the view's index, so a share frame could show the app film's borders).
- Layout: 2 to 4 clubs sit in the middle of the frame, with bigger rows; a
  shared private best round is centred on its green card; a two-line
  milestone tag ends above the to-par; the end card's year steps down
  when the display face doesn't load; a lite film's lone 12-hole round
  shows its holes and strokes on the end card; the save sheet's white
  poster has an edge; the preview picture's hole sits wholly inside it,
  clear of the landing's crop.
- Privacy 3.6 is unchanged: nothing new is shown (the corner state is a
  public course's own state, one of "the states" 3.6 lists; in the shared
  film only clubs with public rounds have a pin, so it is never a
  private-only club's state; with such a club the courses part named no
  state then, and the corner was the only state the shared film named;
  since the share-safe rule the states line names the public clubs'
  states),
  and B2 no longer carries any hole score.

Fixes from the second Daylight review (same branch):
- The stand-in picture (v1's share card, when the film's poster can't be
  drawn or the engine fails on the end screen) has no WEEK STREAK tile:
  the streak counts private rounds, so it could tell a private round's
  week. See Known limits for the 3.6 wording this asks of the founder.
- Count-ups: the unit waits past the widest count still to come in its
  run (its number of digits, and at the total's length its first digit),
  not the widest of the whole length, so "shots" sits much closer while a
  four-digit count slows to its total; it still never moves with each
  number (`unitSlots`, `unitXFollow`).
- The hole-of-the-year line sits about 23 u under four rows of two-line
  club names (13-16 badges) or five rows (17-20), not 9 u, so it no longer
  reads as one more row (`holeLineY`).
- The pars version of the birdies part (no birdies, 5 or more pars) sits
  in the middle of its band with fewer than 8 rounds, with bigger squares
  for 4 or fewer (`parsGrid`).
- The map: labels keep 10 u from each other and 16 u from every other pin
  where they can (`LABEL_GAP`, `PIN_AIR`), so two clubs a few miles apart
  no longer read as one two-line block; they fade in once the camera is
  at rest, never while it is still zooming; a close-up's corner state is
  ink2 (6.9:1 on the card; ink3 was 4.4:1).

Fixes from the third Daylight review (same branch):
- The map's camera rests at least 1.6 s on every close-up, its labels
  fully in for 1.45 s (`TOUR.zoomRest`): a close-up with one stop holds
  that stop longer (it was at rest for 0.85 s, its labels fully in for
  0.7 s, against 1.7 s for a close-up of two stops). The opening view of
  the whole map pays for it first, from 1.5 s down to 1.0 s (its pins and
  their names pop in a little faster, all in before the camera moves);
  only then is the replay squeezed into 11.5 s, every stop and move alike
  (so the longest plan is still 59.5 s; a replay with three one-stop
  close-ups and five moves is still squeezed, to about 1.25 s each, and
  six one-club stops in a row to about 1.0 s, its labels fully in for
  about 0.86 s).
- On the whole map a club's name is never on another club's row beside
  its pin (within 40 u, `ROW_AIR`), nor nearer than 10 u to another name;
  with no such place the name is left out of that view (if the club is
  one of the replay's stops, its caption names it while that stop is on).
  A close-up's card still names every club it can. (Two clubs' names had
  stacked as one block, the first on the row of the other club's pins.)
- The scorecard: nine hole columns of 30.4 u and a 38.4 u OUT / IN column
  (was ten of 31.2 u), so "OUT" keeps about 5 u from the card's rounded
  corner instead of touching it.
- A milestone tag that needs two lines breaks where the lines are most
  even ("First time" / "under 80"), never leaving the number alone on the
  second line (seen with the system sans when Outfit doesn't load).
- The replay's stops: with more than 6 trips between groups of courses,
  6 trips spread over the season, each another place than the one before
  (they were sampled evenly and a pick that repeated the place before it
  dropped, so 10 trips back and forth gave 2 stops).
- Comments: the orange's uses in `theme.js` (the map's newest arc and its
  ring too).
- Privacy 3.6 is unchanged: these change timing and layout only (the
  shared replay's stops still come from public rounds alone, and the whole
  map can only name fewer clubs).

Fixes from the fourth review (same branch; it checked `0b05414` and the
docs commit `4089451`, which no review had seen):
- The stand-in picture's rules now hold from the start: on a phone that can
  play the film, the v1 story the golfer gets when the film fails (its
  data can't be built, preparing fails or takes over 8 s, the share film's
  own prepare fails while the app film plays, the cover or end card can't
  draw, a render error) shows no WEEK STREAK tile and no private best
  round's to-par, and follows the film's handicap reading. They used to
  apply only once the end screen had opened, so a failure before it drew
  v1's own picture, whose WEEK STREAK could tell a private round's week
  (`FilmView` fills `storyShareRef` as soon as the film's data is built,
  and `StoryFallback` leaves the streak out whenever FilmView passes the
  ref). Only a phone that can't play the film (`YearRecap`) shows v1's own
  picture.
- The map's last view: the year's last trip ran into its club's name and
  vanished (the name went left of its pin, on a tag, across the incoming
  line; only a 3 u stub reached the pin, on their own film too). On the
  whole map a name never takes a place a line to or from its own pin runs
  through; with no other place it is left out (on their film the last
  stop's caption, on screen to the end of the map, names it). In a
  close-up such a place comes last among the places that fit (replaced in
  the fifth review: in a close-up too, such a place is never used; the
  club goes unnamed there).
- The whole map's names: `PIN_AIR` (16 u from other pins) is a preference
  again; the hard rules are no other club's row, 10 u from other names,
  nearer its own pin than any other, and no line of its own under it. The
  most played club (the first pin, the anchor of "Farthest from ...")
  keeps its name whenever any place is free, taking the one that breaks
  the fewest rules. In about 3,000 synthetic seasons (a home metro and 1
  to 5 trips, with or without one far trip) the strict rules had left it
  unnamed in 2% to 14% of them (the review's own run: 25%); now in
  0.1% to 3%, as at `14ad65f`, only where no place is free at all. (The
  fifth review found this held for the map's own names only: while a
  replay caption was on, the view was placed again round the caption's
  club and could drop it, and "the fewest rules" could put it on another
  club's row. Replaced by the five rules below.) The
  whole map names 2% to 4% fewer clubs than at `0b05414` there (names that
  sat over their own line); their own film names 3 clubs on it where it
  named 4.
- The opening whole map: every name is fully in at least 0.35 s before
  the camera can first move (`INTRO_HOLD`). With the 1.05 s intro of
  their own film the last name used to be fully in just as the camera
  moved off (all of them readable together for about 0.2 s); the pins
  now pop in closer together (all at 0.4 s with the shortest intro).
- A test added its "labels fully in" time per view, so two short visits
  to one close-up could pass as one long one; it now counts each visit.
- Docs: the close-up rest (above), the birdies length, the club-name
  shortening, the 1-round film, the caption that names a club left off
  the whole map, and the ads heads-up (sent).

Fixes from the fifth review (same branch; it checked `46f6f21`, which no
review had seen):
- The stand-in picture when the film's data can't be built at all
  (`buildFilmData` throws): it printed the best round's to-par when a
  tied private round came before the public best and left it out when it
  came after (v1 gives a tie to the later round), so it told where the
  private round fell in the season. With no film data the tie can't be
  checked, so that picture never has the to-par now (`fallbackVsPar`;
  since the share-safe rule `shareSafe.js` `pictureBest`, which has no
  best round at all without the film's data).
  The lite film's stand-in had the same gap (no rounds to check a tie
  against); it now prints the score alone too (the same check: a film
  with no rounds). (The sixth review found one more: a year of more than
  150 rounds; see below.)
- The map's names keep five rules, in this order, in every view and
  under every caption (`placeLabels`, the lead's rules after four rounds
  of patched edge cases):
  1. a name is only next to its own pin: nearer it than any other pin
     (pins within 10 u are one spot and share one name), on no other
     club's row; with no such place it is left out of that view (if it
     is a replay stop or in the end line, the caption or the end line
     names it);
  2. the most played club is named on the whole map: it is placed first,
     so other names give way to it, and only where every place next to
     its pin lies over a line of its own does it take one of those (on a
     tag); it is never on another club's row any more;
  3. while a replay caption is on, its club's spot wears that club's name
     or none, and every other name stays where it was (a view placed
     again round the caption's club had dropped the most played club's
     name for that stop, and the ring had worn its neighbour's name:
     "Kierland" while the caption said Papago in a test season);
  4. no other name lies over a line to or from its own pin, in a close-up
     too;
  5. the end line's clubs are placed right after the most played, so they
     are named wherever 1 to 4 allow.
  Effect, over 19 test seasons with a season's rounds (13 of them with a
  map), 12 shuffled copies of each, and the founder's own film (327 maps,
  app and share): the whole map names as many clubs as before (3.2 a
  film); rings wearing another club's name 11 to 0; the most played name
  dropped under a caption 3 to 0; close-ups name a little less (3.48 to
  3.24 names a view: names over their own line, or beside another pin,
  are left out). On the founder's own film the whole map is unchanged;
  in one close-up a club's name is left out (its only room was over its
  incoming trip's line, which now reaches the pin; its caption names it
  while its stop is on).
- The stand-in picture's tiles: an odd last tile sits in the middle of
  its row (with no WEEK STREAK tile, five tiles left BADGES alone on the
  left).
- Docs: the birdies' pace (about 3 a second up to 14 badges, faster
  above), the download sizes (one set of numbers), the review rounds'
  phone sizes.
- Tests: `map.labels.test.js` checks the five rules as properties over
  1,200 synthetic layouts, the personas with a map, a season shaped like
  a real golfer's, a three-club season and 40 seeded seasons, app and
  share, every view and caption, and as drawn; the derive-failure tie
  pair; the centred tile.

Fixes from the sixth review (same branch; it checked `5b280dd`, which no
review had seen):
- The stand-in picture's BEST DOGLEG SCORE: when the year's best Dogleg
  Score is a private round's, the stand-in picture (whenever it stands in
  for the film's picture: the poster's fallback and the v1 story after
  any engine failure) leaves that tile out (`recapShareTiles` `dogleg`,
  `standInDogleg`), as the film never shows a private round's Dogleg
  Score. That number moves with the round's day (its baseline is the
  median of the 20 differentials before it) and its course (rating and
  slope): a private 85 read 9.5 on May 3 and 8.4 on May 28, the same
  month. Privacy 3.6 lists "your best Dogleg Score" for that picture, so
  this was allowed as written, but the founder's sign-off named only the
  weeks in a row and the badges; what is left is in Known limits.
  (`origin/master` has the same tile.)
- The stand-in picture's to-par in a year of more than 150 rounds:
  `get_year_wrap` keeps the newest 150, so a private round that ties the
  public best but falls outside them can't be seen; the picture printed
  the to-par when it fell outside (Jan 1) and not when it fell inside (Jan
  27). With the film's rounds truncated it never has the to-par now
  (`fallbackVsPar`), and that clause is gone from Known limits.
- The map's names while a replay stop's ring is on (rule 3 now reads
  "while its ring is on"; the caption itself stays to the end of the map):
  - a ring left without a name has no other club's name over or under it
    (within 30 u of its pin, across the ring's column, `besideRing`): that
    name gives way for the stop, except the most played club's on the
    whole map (rule 2). On the founder's film the fifth review's fixes had
    left two stops so: the close-up's second stop (its neighbour's name
    26 u above the ring, the ring under the middle of its text) and the
    last stop (the next spot's name 22.5 u under the ring); `rich` had one
    (24 u).
  - names that change for a stop fade in with its caption and ring (0.15
    s), and the view's own names come back as the last ring fades at the
    replay's end (0.2 s), instead of switching in one frame ("Kierland" at
    full strength in one frame and gone in the next); the stop's set no
    longer outlives its ring, so a club the end line names that has a
    name on the whole map is named under the end line (when the season's
    last stop was on that club's spot, its name had been swapped out or
    blanked to the end of the map) (`focusAt`, `namesAt`).
  Effect, drawn at 40 frames a second over 727 maps (the 19 test seasons
  with 12 shuffled copies each, the founder's film and 200 seeded
  synthetic seasons, app and share): names in or out in one frame 1,364
  (in 310 maps) to 0; stops whose bare ring had another club's name over
  or under it 49 to 0 (5 to 2 where that name is the most played club's on
  the whole map); end-line clubs named on the whole map but not drawn
  under the end line 81 to 0. The names each view places are unchanged
  (3.2 a whole map, 3.24 a close-up). On the founder's film: during the
  close-up's second stop (0.85 s) the ringed club and its neighbour have
  no name and the first stop's club keeps its; at the last stop the next
  spot's name is out for its 0.65 s and back as the end line comes in.
- Docs: the fifth review's stand-in note (the lite film had the same gap,
  closed by the same change), its effect numbers' test seasons (19 with a
  season's rounds, not 23), two stale name-rule sentences, the opening
  map's hold (0.35 s, not about 0.4 s), the date at the top.
- Tests: `map.labels.test.js` adds the bare ring to rule 3's audit of
  every planned map, and checks every map as drawn, 30 frames a second
  (the personas with a map, the real-shaped and three-club seasons and 40
  seeded seasons, app and share): no name in or out in one frame, no other
  club's name over or under a bare ring, the end line's clubs drawn under
  it; and the Kierland fade. `FilmView.test.js` and `YearRecap.test.js`:
  the private Dogleg Score tile on both stand-in paths, the 160-round tie
  pair. Each new test fails on `5b280dd`.

**Final checks** (2026-12-04, on the code of the sixth review's fixes):
- Jest: 156 suites, 2,841 tests passed, 1 todo. (The fourth review's
  code also passed with the clock moved to 2027-02-10, a setup file kept
  outside the repo; not run again since.)
- ESLint: 0 errors, the 2 known AuthContext warnings. Production build OK.
  API tests (`node --test`): 76 of 76.
- Against a build of the live code: main bundle 66 B gzip smaller, CSS
  284 B gzip smaller, the `/recap` chunk 65.3 kB gzip (was 55.9 kB; 64.9
  kB before the sixth review's fixes). The service worker precaches 37
  files, about 715 kB to download with default gzip (was 36 files and
  687 kB): Outfit (14 kB) and the dog (25 kB) in place of Instrument
  Serif (21 kB).
- The MP4 in headless Chromium through the app's own encoder, for the
  40-round persona `rich` (made at `0b05414`; the fourth, fifth and sixth
  reviews' fixes change no part's length): H.264 High, 1080 x 1920, 30
  fps, 56.0 s (the plan), moov before mdat, no audio, 7.0 MB, about 11 s
  to make; with no WebCodecs the button shares the 1080 x 1920 poster
  instead.
- The founder's own film was rendered the same way for their preview
  (files kept outside the repo, never committed); its map was rendered
  again after the fourth, fifth and sixth review's fixes (app and share,
  390 x 844 and 375 x 553): the last trip's line reaches its pin, the
  opening map's three names hold 0.35 s before the camera moves,
  the whole map's names are as after the fourth review, and one club in
  one close-up has no name now (its incoming line reaches its pin; its
  caption names it while its stop is on); after the sixth, no name sits
  over or under a bare ring at its two such stops (the close-up's
  second stop and the last stop: that name fades out with the ring and
  back after it). With `rich`, `richPrivate`, `roadTrip`, `mapMixed`,
  `typical` and two synthetic seasons (390 x 844 and 375 x 553, app and
  some share), every map frame where names change was compared before and
  after: of the personas with a map only `rich`, `richPrivate` and the
  founder's film draw other names (the rest draw the same names at every
  frame); in the synthetic seasons the end line's most played club is
  named under it and no name pops.

Fixes from the seventh review (same branch, 2026-12-04; it checked
`f1dd4a4` and the draft PR description; these sit on top of the
share-safe rule, `cf3341c`, below):
- The map, a name swap on one spot: where a replay stop gives its spot
  the stop's club's name, the spot's own name and the new one cross-faded
  in place, printed over each other for about 0.1 s (`rich` and
  `richPrivate`, shared film, "Kierland" under "Papago" at 39.74 to 39.78
  s). Now where names go and others come at once, the ones going fade out
  over 0.1 s and only then do the new ones fade in over 0.1 s (`namesAt`,
  `NAME_SWAP`): the name going is out before the ring is fully in (0.15
  s), the new one fully in 0.05 s after it. Changes with nothing going,
  or nothing coming, fade as before.
- The map, a name back while the camera leaves: at the replay's end the
  names a last stop in a close-up had hidden faded back in, to about 19%,
  while the camera was already flying out to the whole map (the ring's
  0.2 s fade against the view's 0.15 s fade out). A view the camera is
  leaving now keeps the names it had as the move began, all fading out
  (seen in one seeded season's shared film).
- The map, the end line's clubs: the end line could name a club whose pin
  had no name while the only name by it was another club's (`rich`,
  `richPrivate`, app and share: "Bobby Jones" under the unnamed Winter
  Park pin). From the replay's end the whole map wears its end-line set
  (`endLabels`, like rule 3 under a caption): an end-line club left
  unnamed has no other club's name on its spot or over or under its pin
  (`besideRing`), except the most played club's (rule 2) and the other
  end-line club's. And the shared film's "Farthest apart" counts the clubs
  on the most played club's spot of the whole map (within 10 u there) as
  that club (`deriveMap`): it had named a club in that spot a few miles
  farther out than the most played club, whose pin had no name of its own
  while the spot wore the most played club's (16 of the 100 test maps, and
  the founder's shared film). See Known limits for what that costs.
- The map, the founder's film: it named 3 clubs on the whole map where
  `0b05414` named 4, and at the last stop a neighbour's name went out for
  0.65 s and came back. The last trip's club had one place left, centred
  over its pin, clear of its incoming line; rule 1 barred it as "on the
  row" of the trip's first pin, 35 u to the left, whose dot reached 2 u
  into the name's top row (its centre 3 u above it). A pin is now level
  with a name when its centre is on the name's rows within 40 u across
  (`ROW_AIR`, as before), or when its dot only reaches into them within 16
  u (`PIN_AIR`; was 40 u) (`levelWith`). Their whole map names 4 clubs
  again, the last club over its own pin (its line still reaches the pin),
  so its stop hides no neighbour's name. Over 20,000 synthetic layouts
  (the property test's generator, land map and close-up card) this names
  3.7% more clubs: 12.5% of layouts gain a name, 0.6% lose one to a newly
  named neighbour. Over the 100 maps of the test seasons, 4 place a name
  elsewhere and none gains or loses one (`rich`: "Bobby Jones" left of
  its own pin, on its own row, where it sat under the Winter Park pin).
  One close-up of their film still names 2 of its 3 clubs (rules 1 and 4).
- Docs: `ai_context.md`'s note on where the film's code lives (the main
  bundle has `services/recapService.js`, for the Feed banner and the
  season's dates) and the `/recap` chunk's size; the link preview's cache
  (our edge keeps the page up to a day; chat apps keep their own copies
  as long as they like); the ads heads-up's details (recorded above, not
  resent). The PR description now says "the lite film" for the short film
  made when the full one can't be built and "the simpler version" only for
  the version on phones that can't play the film.
- Tests (`map.labels.test.js`, every test map as drawn at 30 fps: the
  personas with a map, the real-shaped and three-club seasons and 40
  seeded seasons, app and share): no two names on screen at once on one
  spot or over each other while the camera rests; no name fading in while
  the camera leaves a view; under the end line no other club's name by an
  unnamed end-line club. Statically: the end-line set, and no end-line
  club on the most played club's spot but that club. The swap's timing
  (`richPrivate`'s shared Papago stop, and its app Papago stop), the
  fly-out (seeded season 7, shared). Rule 1's row test follows
  `levelWith`, and the 1,200-layout property test counts names with a
  grazing pin. `map.tour.test.js`: `levelWith` cases, the last trip's
  club named over its pin. `derive.test.js`: the shared end line and the
  most played club's spot. Each new check fails with its fix taken out.
  Effect over the 100 test maps, drawn at 30 fps (before, after): frames
  with two names at once on one spot or over each other 452 (in 47 maps),
  0; frames with a name fading in while the camera leaves 2, 0; maps with
  another club's name by an unnamed end-line club under the end line 9,
  0; end lines naming a club on the most played club's spot 16, 0;
  end-line clubs unnamed on the whole map 41, 25.

**Checks** (2026-12-04, on these fixes): Jest 157 suites, 2,894 tests
passed, 1 todo; ESLint 0 errors (the 2 known AuthContext warnings); API
tests 76 of 76; production build OK (main bundle 253.46 kB gzip and CSS
10.99 kB, unchanged; the `/recap` chunk 66.25 kB gzip, about 0.25 kB more
than the share-safe rule's; the service worker precaches 37 files, about
717 kB with default gzip). From that build, at 390x844 and 375x553, app
and shared film (the founder's film, `rich`, `richPrivate`, `roadTrip`,
`mapMixed`): a text timeline of every frame at 10 fps (no two map names
over each other in any of the 20; every name that goes and comes back
does so with a camera move), and the map at 10 fps around every name
change, looked at frame by frame: the Papago swap is out, then in; the
founder's last club is named over its pin and nothing goes out at that
stop; `richPrivate`'s app film drops "Bobby Jones" as the end line comes
in, and both end-line clubs of the founder's shared film are named under
it. Founder renders stay outside the repo. Reviewed: round 0 of the
share-safe rule's review checked `3956cdf`, which includes these fixes
(its visual reviewer rendered the map at 10 fps from that build, app and
shared, at all four phone sizes); round 1 checked `047f79a`, round 2
`da8273e`, round 3 `4722b38`, round 4 `ec86bbb` and round 5 `6e68bc7`.

### The share-safe rule (founder decision, 2026-12-04)

The founder's decision ("Just do what you think is best"), for everything
that can be shared from the year film area: **a shared output may only
show numbers and text that a private round's day (moved anywhere within
its month) or course (swapped for another course, holding the round's own
score, par, holes and hole scores fixed) cannot change.** The one
exception is the handicap index, which has its own "Your handicap" switch
and is named in the policy. Shared outputs: the share film (its video, its
poster, "Preview what friends see"), the lite film's share and poster,
every picture that stands in for the film's (the poster's fallback, the v1
story's picture after any failure), the simpler version's picture on a
phone that can't play the film, the save sheet, the share text and file
names, and anything public about a golfer's year (the `/j/{username}/r`
landing and its link preview, which read no year data at all). The film
the golfer watches in the app is not restricted and is unchanged, except
that its best round part now says "Different in your video" when the
video's milestone tag or date is another one, or when the app shows a
Dogleg Score chip there (round 1), "Not in your video" when the video
has no best round (the lite film's share; below), and a part the video
draws another way (a year of more than 150 rounds: the lite shots part)
says "Different in your video" too (round 1).

**What friends see now** (each moved with a private round's day or
course: checked against the real `get_year_recap` / `get_year_wrap` on a
local test database with synthetic golfers, pairs that differ in one
private round only):
- No Dogleg Score anywhere: no "Dogleg Score" chip on the best round, no
  DOGLEG SCORE end cell, no BEST DOGLEG SCORE tile on any picture. (A
  round's Dogleg Score is measured against the rounds before it, private
  ones included: a public May 4 round read 7.0 with a private round on
  May 3 and 7.2 with it on May 28.) On the founder's own film this
  changes one thing in the video: their best round's Dogleg Score chip is
  gone (their poster is unchanged: its DOGLEG SCORE cell only ever came
  with fewer than 2 other cells). The stand-in picture, used only if the
  film fails, loses its BEST DOGLEG SCORE and BADGES tiles, and once the
  film's data is built its course count is the same number as the video's
  end card (the clubs with public rounds; the golfer's own film's end card
  also counts clubs played only in private rounds), and before that, the
  early stand-in has no course count at all.
  Since round 1 the golfer's own film marks a best round part with a
  Dogleg Score chip "Different in your video" (the founder's included).
- No badges: no BADGES tile, and a best round's milestone tag is only what
  its score says ("Broke 90"), never a badge's "First time under 80",
  "Personal best" or "Course best" (badges are worked out from every
  earlier round in date order, and per course: v1's count read 4 or 8 for
  the same private round on May 3 or May 28). The golfer's own film keeps
  the badge's tag; its best round part then says "Different in your
  video".
- No weeks in a row (3 or 2 weeks for that pair): the simpler version's
  own picture loses its WEEK STREAK tile too (its tap-through cards, which
  only the golfer sees, still say it).
- Course counts are the clubs with public rounds: "N courses" on the
  courses part, the map's title and the end card's COURSES count them, and
  the states line names their states (a private round at a course with no
  public round made v1 count 2 or 3 courses, and get_year_wrap 2 or 3
  clubs). A club played only in private rounds is left out of the shared
  film altogether (its tile, its count, and the gate that left out the
  states line). The pictures say "N courses" only when they have the
  year's rounds to count them from; the lite film's share has no courses
  part (the golfer's own lite film keeps its "N courses" part, from v1's
  count, marked "Not in your video").
- The best round: a private one shows only its score, and a tie always
  goes to the latest public round of the tie (with no public round in
  it, to the tied private round with the lowest score, never by day:
  round 1, below). Since the rule's review
  (round 0, below) the shared best round is picked again from the year's
  rounds without a private round's records flag, and since round 2
  without any round's (`derive.js` `pickShareHero`, `mayCount`), and the
  pictures show that round (its to-par when it
  isn't private), never v1's `best_round`; without the year's rounds (the
  lite film, a year of more than 150 rounds, a picture before the film's
  data is built) nothing shared shows a best round, and never one from
  `best_dogleg_round`.
- A year of more than 150 rounds shares the lite film made from its v1
  numbers (which 150 rounds `get_year_wrap` returns moves with a private
  round's day); the club and course lists (`get_year_wrap`'s 40 most
  played, ranked counting private rounds) are used only when the clubs
  (courses) with public rounds plus the private rounds are at most 40, else
  the shared film has no course tiles, map or states line (it still counts
  the clubs, from the year's rounds). These close the "more than 40 clubs
  or 150 rounds" leftover in Known limits.
- The pictures (stand-in and simpler version alike) now have at most four
  tiles: BEST ROUND (MY ROUND in a year of one round, since round 3),
  HANDICAP, BIRDIES (BIRDIE for one, since round 4; EAGLE(S) or HOLE(S) IN
  ONE when there is no birdie, since round 1), REACTIONS (reactions don't move: a
  private round moved within its month stays in the year). Two to a row,
  an odd last one across the whole row (as on the end card), in the
  middle of the band above the link. BEST ROUND and BIRDIES only with the
  year's rounds (round 0, below).
- Unchanged and allowed by the rule: totals of rounds, holes and shots, the
  month towers, birdies by hole number (a private hole of the year says
  Birdie, Eagle or Hole in one; since round 0 a private round's birdie is
  numbered by the hole of the round it was, below), the public best
  round's course, date, card and to-par, the best-ball card, the public
  clubs, the map, the handicap (the exception), the link, the share text
  and file names.

**Fixes from the rule's first review (round 0, 2026-12-04).** Real-engine
probes (local test Postgres, synthetic golfers only, rolled back and
dropped) found three ways a private round's course still moved something
shared, and the fixes keep the rule whole rather than narrowing it:
- A private birdie's hole number. `get_year_wrap` marks a round at a
  nine-hole course (`nine_course`, from the course row) and the film
  numbers its 14th hole played "hole 5". The same private 87 at an
  18-hole course whose back nine repeats its front nine, or at that
  nine-hole course, gave the share film "HOLE 14" or "HOLE 5" (and two
  birdies "3, 12" or "3, 3"). Shared, a private round's birdie is now
  numbered by the hole of the round it was (its slot, 1 to 18), whatever
  the course (`audience.js` `shareHoles`); the golfer's own film keeps the
  course's number.
- v1's hole counts. `get_year_recap` counts birdies, eagles, pars and holes
  with scores only on cards of 18 pars, and a round at a nine-hole course
  keeps the course's 9 pars, so the same private round counted 1 birdie at
  the 18-hole course and 0 at the nine-hole one (another pair: 4 or 2).
  The pictures' BIRDIES tile came and went, and the lite film's birdies
  part and BIRDIES / PARS cell with it. The pictures now take the film's
  own counts (`get_year_wrap` reads a nine's card twice), eagles with
  holes in one as v1 counted them; without the year's rounds there is no
  BIRDIES tile, and the lite film's share has no birdies or pars part or
  cell. A year without a birdie or eagle has no BIRDIES tile (it read "0";
  a year with an eagle or a hole in one but no birdie still read "BIRDIES
  0 / + 1 eagle" until round 1, below).
- Whether a private round counts for records. v1's `best_round` is the
  lowest counting 18, and an 18 counts only with a plausible differential
  from its course's rating and slope. A private 148 counted at one course
  (v1's best: the private 148) and not at another (the public 152 on
  March 1, with its course and date); a private 59 the same against a
  public 66. Every shared output showed which. The shared best round is
  now picked from the year's rounds: every private 18 stands (since round
  1, one that could count on some course, from its own score and par), a
  public 18 when it counts (since round 2, by the same test as a private
  one: a public round's flag moves with a private round too, below), a
  tie to the latest public round (`pickShareHero`).
  Without the year's rounds there is no shared best round: the lite
  film's share (and so a year of more than 150 rounds) has no best round
  part or BEST ROUND cell, and a picture made before the film's data has
  no BEST ROUND tile.
- On the founder's own year these fixes change no part of the film, the
  poster or the video (all 8 share plans, posters and end cards byte for
  byte the same as before them); the pictures show the same numbers in
  the new layout, and the early stand-in (before the film's data is
  built) loses its BEST ROUND and BIRDIES tiles.
- The lite film's share now keeps only the rounds by month, the totals of
  rounds, holes and shots, and the handicap; the golfer's lite film marks
  its best round, birdies and courses parts "Not in your video" and its
  end card "Different in your video" (its video's end card has no BEST
  ROUND, BIRDIES or COURSES cell). A year of more than 150 rounds shares
  the same lite film: its own film marks its best round, courses and map
  parts (and its best-ball card and birdies parts, where it has them)
  "Not in your video", and its shots, handicap and end parts "Different
  in your video" (corrected in rounds 6 and 7: round 6's wording left out
  the best-ball card, which the lite share never has). A best round part
  whose video shows another date now says
  "Different in your video" too.
- A year of more than 150 rounds without its lite twin (which
  `buildFilmData` always makes) shares nothing from `get_year_wrap`'s
  newest 150 rounds (`shareSafe.js` `bareLite`; it kept their month counts
  and hole counts).
- The pictures' layout: one row of tiles is 170 u tall (two rows 135 u),
  the block sits in the middle of the band above the link (one row used
  to end at 374 u over 186 u of bare green), the label, number and line
  sit as one block in each tile's middle, and a picture with no tile at
  all has its big number moved down into the band. The stand-in's
  HANDICAP tile for an index that is new this year says "new this year",
  as the simpler version's does.
- The invariance test now moves private rounds between an 18-hole course
  and a nine-hole course with the same pars, flips their records flag,
  has a private round in every season (four seeds had none), builds v1's
  hole counts as `get_year_recap` does, gives the 46 Texas clubs their own
  stroke indexes, and has five more real-engine pairs (the nine-hole
  course, the records flag, two public ties of the best round, a private
  round from other tees, the 40-course list) and the truncated film
  without its lite twin. Ten mutations that bring back a leak each fail
  it (the course's hole number, v1's hole counts, v1's best round,
  the private records flag, the lite film's v1 counts or best score, the
  truncated fallback, the 40-course check, the course row's skyline, a
  tie given to a private round); the 40-course check is caught by its
  pair, not by the seeded seasons. The real engine's own answers for five
  such pairs (four for the records flag, from two probes, and one for the
  nine-hole course), with the handicap and the other values the rule lets
  move set the same and the round ids matched, now give byte-for-byte the
  same shared outputs, the lite film's included; at `3956cdf` all five
  differ.

**How.** One boundary, `frontend/src/recap/shareSafe.js`:
`shareSafeFilm(film)` is the first thing `forAudience(film, 'share')`
does, so a share plan (and its poster, video and preview) is made only
from share-safe data; `shareSafeRecap(recap, { film, handicap })` is the
only input of the pictures (`StoryFallback` `drawRecapImage` /
`recapShareTiles` make anything else share-safe first): FilmView's
`standInShare` for every stand-in path, YearRecap's `simplerPicture` for
the simpler version. No SQL changes.

**Proof.** `frontend/src/recap/shareSafe.invariance.test.js`: 52 seeded
synthetic seasons (public and private rounds, nines and 18s, a private
best, a private round tying the public best, every round private, one
round, one month, nines only, nines whose best is two private nines tied
on to-par (round 1), a first season, a first season of 18s only (a new
index "built from N rounds"; round 3), no 1 January index, totals only
at one club (an end card short enough for its ROUNDS cell; round 3), more
than 150 rounds, more than 40 clubs, and the lite film; every season has
at least one private round), each built the way the SQL builds it
(`buildPersona`); for each, the private rounds' days mirrored within
their month (so a month's private rounds come in the reverse order,
every time; round 1), and moved to another day of
their month and another course with the same par on every hole (an 18 or
a nine-hole course played twice), their records flag flipped at random
(since round 2, a public hole-by-hole 18's too, from its own draw), and
whether a round is rated flipped too (round 3: a private round's with its
course; a public hole-by-hole round's or nine's with the index on its
day), and every value the rule says moves fuzzed (every round's Dogleg
Score and badges, same-day counts, whether it is rated (round 3), every
18's records flag, public or private (round 2), v1's weeks in a row,
badges, best Dogleg Score round, average 18-hole score, course count,
first and last days, best round (any 18 of the year, or none: round 2;
before, only which round of a tie), `get_year_wrap`'s club and course
order, counts, days, pars and hole lengths, and its totals); then every
shared output must be byte for byte the same: the share plan of all 8
switch sets, the poster and the end card as drawn, the stand-in picture
with and without the film's data and with "Your handicap" on and off,
the simpler version's picture, and the share text and file names. (Where
a move changes the share film's own handicap reading, which happens only
in a first season of 18s, whose "built from N rounds" counts the rated
rounds, the outputs with "Your handicap" on are left out of that one
comparison: the handicap is the exception.) And with "Your handicap" off
(round 3), the handicap itself and everything derived from it is fuzzed:
v1's start, end and change, the series, every round's rated flag, and
the film's own reading (its kind, chart, start, change, low, points and
"built from N"), on the year as it is and moved and fuzzed; every output
with the switch off (the 4 share plans, the poster and end card, the
stand-in picture with it off, the share text and file names) must stay
byte for byte the same. Plus twelve targeted pairs with the probes'
numbers, one pair for the handicap's exception (round 3: a first index
built from 5 or 4 rounds, as a private round's course makes it rated or
not; with "Your handicap" off every output is the same) and the
truncated film without its lite twin (66 tests, about 17 s). Of
the twelve pairs, seven are leaks the rule closed (they differ at
`f1dd4a4` and on `origin/master`: every Dogleg Score; badges and weeks in
a row; how many courses; the lite film's best round; a private birdie's
hole number at a nine-hole course; a private round's records flag;
`get_year_wrap`'s 40 courses), one is the leak round 1 found (two private
nines tied on to-par), one the leak round 2 found (a public round's
records flag, moved by a private round's day or course; it also checks
the engine's own handicap with "Your handicap" off), and three are
guards that none of `origin/master`, `f1dd4a4`, `cf3341c`, `3956cdf` or
`047f79a` failed (a tie with the best round, two public ties of it, a
private round from other tees).
`FilmView.test.js` renders each fallback path (the film's data failing,
preparing failing, the share film failing while the app film plays, a
render error, the poster's fallback) for such a pair and compares the
pictures and what the share sheet gets. The test as it was at round 1,
run against `f1dd4a4` (with its own picture options): 56 of its 59 tests
failed (all 47 seeded seasons, the 8 pairs that are not guards, and the
truncated film without its lite twin; only the three guards passed);
against `047f79a` (round 0's fixes): the 5 added in round 1 failed (the
four tied-nines seasons and their pair). The test as it was at round 2,
run against `da8273e` (round 1's fixes): 20 of its 60 fail (19 seeded
seasons, through the public records flags now moved and fuzzed, and
round 2's pair). The leaks round 0 found are each caught by mutation
(above), and so are round 1's (the old tie-break back fails those 5) and
round 2's (reading a public round's flag again fails those 20). The test
as it is now passes on `4722b38` (round 3 found no new leak, only that
no test changed a rated flag or the handicap); six mutations that read
them where the rule forbids fail this one, five of which passed the
round 2 test (the sixth failed 1 of its 60; round 3, below).

**Checks** (2026-12-04): Jest 157 suites, 2,892 tests passed, 1 todo;
ESLint 0 errors (the 2 known AuthContext warnings); API tests 76 of 76;
production build OK (the `/recap` chunk about 0.7 kB gzip bigger, main
bundle unchanged). Rendered from that build at 390x844 and 375x553
(`sql_founder`, `rich`, `richPrivate`, `allPrivate`, `v1Only`, `typical`):
the app film, "Preview what friends see", the end screen and poster, the
poster's stand-in and the simpler version's picture. Reviewed (round 0,
above).

**Checks** (round 0 fixes, 2026-12-04): Jest 157 suites, 2,903 tests
passed, 1 todo; ESLint 0 errors (the 2 known AuthContext warnings); API
tests 76 of 76; production build OK (main bundle 253.46 kB gzip and CSS
10.99 kB, unchanged; the `/recap` chunk 66.28 kB gzip). From that build:
every picture (the simpler version, the early stand-in, the poster's
fallback with "Your handicap" on and off) for `thinTotal`, `typical`,
`allPrivate`, `parsOnly`, `v1NoBest`, `v1Bare` without reactions, `rich`,
`big`, `v1Only`, the founder's year and a synthetic private round at a
nine-hole course, at 390x844 (and `typical` at 375x553), 48 renders, no
page errors; and the app film and "Preview what friends see" for that
nine-hole year and its 18-hole twin, `v1Only`, `big`, `rich`, `typical`
and the founder's year. Founder renders stay outside the repo. Reviewed
(round 1, below).

**Fixes from the rule's second review (round 1, 2026-12-04).** One more
leak, found with the real engine (local test Postgres, synthetic golfers
only, rolled back and dropped), and smaller fixes:
- Two private nines tied on to-par. In a year of nines only, nines are
  ranked by score against par, and a tie with no public round in it went
  to the later of the tied rounds. Real engine: public 49, 48 and 50 on a
  par-36 nine (March 4, April 12, August 2), a private 42 on a par-36 nine
  (June 15) and a private 41 on a par-35 nine on June 5 or June 25, both
  +6. The video's "Best nine" (the best round part, 8.6 to 13.6 s, its
  caption, the end card's BEST NINE and the poster) read 42 one way and
  41 the other: all 8 share plans, the poster and the end card differed.
  Such a tie now goes to the tied private round with the lowest score,
  then the lowest id, never by day (`derive.js` `pickShareHero`). The
  pictures were not affected (their best round is only ever an 18). The
  invariance test has four seeded seasons built for it, and every season's
  private rounds are now also mirrored within their month (a month's
  private rounds in the reverse order every time; a random move kept two
  of them in the same order half the time), plus the real-engine pair.
- A private 18 that could never count. Since round 0 every private 18
  stood for the shared best round, so a nine typed in as an 18 (a private
  40) became the video's "Best round 40", the end card's BEST ROUND 40
  and the pictures' BEST ROUND tile, while the golfer's own film showed
  their real best (85). A private 18 now stands only when its own score
  and par say it could count on some course (`privateMayCount`; since
  round 2 `mayCount`, used for every 18): 45 to
  160 strokes (the engine's own bound) and no more than 10 under its par
  (the engine's lowest plausible differential, -10, at the neutral slope
  it uses for an unrated course). It reads only the round's score and
  par, which the rule holds fixed, so it stays share-safe. A private round
  more than 10 under par that did count (at a course rated well under its
  par) is then not the shared best round while another 18 stands (with
  none standing, the shared film shows the lowest 18 of all, so a nine
  typed in as an 18 can still be it; round 2 corrected this "never"); the
  golfer's film marks that part "Different in your video".
- The pictures' birdies tile without a birdie: a year with an eagle but no
  birdie drew "BIRDIES 0 / + 1 eagle", and a hole in one was called an
  eagle there. Now an EAGLE / EAGLES tile with the count (and "incl. 1
  hole in one" when some were), or HOLE IN ONE / HOLES IN ONE; with
  birdies, the line under them says "+ 1 hole in one" when every eagle was
  one.
- The lite film's share (and a year of more than 150 rounds, which shares
  it): with no best round part since round 0, the shots part went on to
  the handicap instead of the best round's wipe, and its line ("8 rounds
  in 5 months") was fully in for only about 1.3 s (1.8 s before). The
  shots part now runs 0.5 s longer whenever no best round part follows, so
  the line is fully in for 1.75 s either way.
- The golfer's own film: a best round part with a Dogleg Score chip is now
  marked "Different in your video" (the video never has the chip; the end
  card's DOGLEG SCORE cell was already marked), and so is a part the video
  draws another way (a year of more than 150 rounds shares the lite shots
  part, every block the year's average, while the app stacks its newest
  150 rounds; with 151 rounds even the footers differ). On the founder's
  own year this is the only change: their best round part now carries the
  mark; all 8 share plans, the posters, the end cards, every picture and
  the share text are byte for byte the same as at `047f79a`.
- A nine-hole course's one-club card when the course list is cut (public
  courses plus private rounds over 40): with no course row, the card read
  "18 holes, 5,582 yards" for a nine of 2,791 yards. It now reads the nine
  from the public rounds there. (Not a leak: the cut doesn't move with a
  private round; it needs 39 or more private rounds.)
- The tap-through cards (the simpler version, and the stand-in story after
  a film failure): on a 375x553 phone the last card's "That's a wrap /
  Share your 2026" sat above the top of its box, where no scroll reached
  it (already so on the live film). The box no longer centres the card;
  the card centres itself, so a tall one starts at the top and scrolls.
  (That moved the Share button down: at 375x553 the bottom bar cut it,
  33 of its 48 px showing; round 2 gives short screens a smaller
  preview.)
- Code: one `WRAP_CAPS` (`shareSafe.js` reads `normalizeWrap`'s, and
  `normalizeWrap.test.js` pins it to `year_wrap.sql`); `fallbackVsPar` is
  gone (its tests used `pictureVsPar`, itself gone since round 2: they
  read `standInShare(...).best`); `bestFromV1`'s unused `source` is
  gone; the plan's DOGLEG SCORE guard stays as a second lock.
- Wording in these docs and the PR: the "never less" claim (three things
  shown and not named, all already live), the stand-in's to-par in a
  tie, the early stand-in's tiles, the test counts, the seventh review's
  fixes (round 0 reviewed them), and the proposed 3.6 wording (below).

**Checks** (round 1 fixes, 2026-12-04): Jest 157 suites, 2,916 tests
passed, 1 todo; ESLint 0 errors (the 2 known AuthContext warnings); API
tests 76 of 76; production build OK (main bundle 253.46 kB gzip,
unchanged; CSS 11.00 kB, about 10 B more; the `/recap` chunk 66.58 kB
gzip, 0.30 kB more). Shared outputs of all 24 test personas against
`047f79a`: only the lite shares (`v1Only`, `v1Up`, `v1NoBest`, `big`)
change, by the shots part's 0.5 s; every poster, end card and picture is
the same. From that build: the text of the film at 10 fps for `v1Only`
and `big` shared (the shots line fully in from 7.3 s to 9.0 s, about
1.8 s; it was 7.3 s to 8.5 s) and `v1Only` in the app (unchanged); the
pictures of `typical` with its birdies turned into pars and one eagle
(the simpler version, the stand-in, the poster's fallback with "Your
handicap" off: an EAGLE 1 tile), `typical` at 390x844, and `typical`
and `twoClubs` at 375x553 (the last card's "That's a wrap" now at 90 px
in a box from 68 px, at 375x553 and 375x667; before, above the box); 1
fps sheets of the founder's film (app and "Preview what friends see"),
`v1Only` and `big` (the best round part marked "Different in your
video" in the founder's film, the shots part in `big`'s). No page
errors. Founder renders stay outside the repo. Reviewed (round 2,
below).

**Fixes from the rule's third review (round 2, 2026-12-04).** One more
leak, found with the real engine (local test Postgres, synthetic golfers
only, rolled back and dropped), and smaller fixes:
- A public round's records flag. Since round 0 the shared best round read
  no private round's flag, but still read a public 18's ("a public 18
  when it counts"), on the belief that a public round's flag is its own.
  It isn't: a hole-by-hole round's holes are capped by the golfer's index
  on its day (net double bogey; par + 5 before there is an index), that
  index counts private rounds, and a differential outside -10 to 150 is
  none, so the round doesn't count. Real engine: two rated 2025 rounds
  (100 and 102, no index yet), a public hole-by-hole 126 (7 on every
  hole) on May 15 at a course of 18 par 3s (par 54, slope 55, rating
  52), a public 155 on June 20, and a private 150 at a par-72 course on
  May 3 (the 126's differential 96.6, it counts) or May 28 (none, it
  doesn't), or on May 3 at another course with the same pars, slope 55
  and rating 60 (none either). The video's best round read "126" with
  its course, date and card, or "150" (score only); all 8 share plans,
  the poster, the end card and every picture differed, "Your handicap"
  off too. Now no round's records flag is read: an 18 stands for the
  shared best round when its own score and par say it could count on
  some course, public or private (`derive.js` `mayCount`, which was
  `privateMayCount`: 45 to 160 strokes, no more than 10 under its par).
  It needs a public 18 whose differential sits at the engine's edges
  (about 150: a very high score on a course of slope about 79 or less;
  or about -10); the founder's year has none (all 8 share plans, the
  posters, end cards, every picture and the share text are byte for
  byte the same as at `da8273e`). A side effect: a public 18 the engine
  doesn't count (a differential outside -10 to 150 at its own course)
  can now be the shared best round while the golfer's own film skips it
  (that part is then marked "Different in your video"), and a public 18
  more than 10 under its par that did count (at a course rated well
  under par) is not the shared best round (Known limits).
- The invariance test now flips a public hole-by-hole 18's records flag
  when the private rounds move, fuzzes every 18's flag, public or
  private, fuzzes v1's best round to any 18 of the year or none (and v1's
  average 18-hole score), and has the real-engine pair (n1 and n2 by
  day, n1 and n3 by course; with the engine's own handicap, 24.8, 23.8
  and 22.8, every output with "Your handicap" off is checked the same
  too). Run against `da8273e`, 20 of its 60 tests fail; reading a public
  round's flag again fails the same 20. Persona rounds can take their
  own card (`card`), since `makeCard` stays within par + 3 a hole.
- The tap-through cards' last card at 375x553 (the simpler version, and
  the stand-in story after a film failure): since round 1 it starts at
  its top, which pushed Share down, cut by the bottom bar (33 of its 48
  px showing; a tap on the strip still shared). On a screen 600 px tall
  or less the preview is now 128 px wide (it was 160): Share sits at 404
  to 452 px in a box ending at 493 (375x553) and 488 (375x548), fully in.
  375x667, 390x664 and 390x844 are unchanged.
- The pictures' BIRDIES tile: with an eagle and a hole in one it read "+
  2 eagles", calling the hole in one an eagle (only a year whose eagles
  were all holes in one named them). Now "+ 1 eagle, 1 hole in one"
  (`rich`: "BIRDIES 12 / + 1 eagle, 1 hole in one", `richPrivate`:
  "BIRDIES 13 / + 1 eagle, 1 hole in one"; the only test personas that
  change). A year with no birdie keeps "EAGLES 2
  / incl. 1 hole in one", as the film's "including 1 hole in one".
- Code: `pictureVsPar` (only its tests used it) is gone; they read
  `standInShare(...).best`.
- Wording in these docs and the PR: the "never less" leftover in Known
  limits; "none moves" for a new index's "built from N rounds" (it is
  the handicap exception: a private round's course can change it);
  eagles and holes in one named in the proposed 3.6 second paragraph
  (the video names them; the live second paragraph names only birdies),
  and in the lists of what is shown but not named and what can now
  appear; "never the shared best" for a nine typed in as an 18 holds
  only while another 18 stands (in a year with no such 18 the shared
  film, as the golfer's own, shows the lowest 18); the Known limit on the
  shared best round (it predated round 1's `privateMayCount`); the
  `/recap` chunk size and the shots part's 7.0 s in `ai_context.md`.

**Checks** (round 2 fixes, 2026-12-04): Jest 157 suites, 2,917 tests
passed, 1 todo; ESLint 0 errors (the 2 known AuthContext warnings); API
tests 76 of 76; production build OK (main bundle 253.46 kB gzip,
unchanged; CSS 11.02 kB, about 20 B more; the `/recap` chunk 66.63 kB
gzip, 0.05 kB more, 198,663 B raw). Shared outputs of all 24 test
personas and the founder's year against `da8273e`: only the pictures of
`rich` and `richPrivate` change (the BIRDIES line); every share plan,
poster and end card is the same. From that build: the last card at
375x553, 375x548, 375x667, 390x664 and 390x844 (the simpler version for
`typical`, `allPrivate`, `v1Only` and `twoClubs`, the stand-in story for
`typical`; Share fully in everywhere, and a tap on it shares); the
pictures of `typical` with 2 birdies, an eagle and a hole in one (the
simpler version and the poster's fallback), with an eagle and a hole in
one but no birdie, with a hole in one alone, and of `rich` and
`richPrivate`; 1 fps sheets of the real-engine pair as test personas
(the app film and "Preview what friends see": the video's best round is
the public 126 with its card in all three, the app film's 126, 150 or
155, marked "Different in your video" when it differs). No page errors.
Founder renders stay outside the repo. Reviewed (round 3, below).

**Fixes from the rule's fourth review (round 3, 2026-12-04).** It
checked `4722b38` and found no new leak; it found a gap in the proof, a
label and a layout that fell short, and wording:
- The invariance test never changed a round's rated flag or the
  handicap. Both count private rounds' differentials (a round is rated
  when it has a differential at all: a private round's with its course's
  rating and slope, a public hole-by-hole round's or nine's with the
  index on its day), so a leak that read either one, with "Your
  handicap" off too, passed every test: the checker's mutations (a tie
  between public rounds given to the rated one; a new index's "built
  from N rounds" shown with the switch off) passed all 60. Now the moves
  also flip whether a round is rated, the fuzz sets every round's rated
  flag, three seeded first seasons of 18s only have a new index "built
  from N rounds", two seeded seasons of totals at one club have the end
  card's ROUNDS cell, and with "Your handicap" off the handicap and
  everything derived from it is fuzzed (v1's start, end and change, the
  series, every rated flag, and the film's own reading: its kind, chart,
  start, change, low, points and N, through `sharedOutputs`' new
  `patchFilm`), every output with the switch off compared byte for byte.
  A pair shows the exception itself: a first index built from 5 or 4
  rounds, as a private round's course makes it rated or not (with the
  switch on the shared handicap part says either; with it off nothing
  differs). 66 tests (was 60), all passing on `4722b38` and now: nothing
  shared reads a rated flag, or the handicap with the switch off. Six
  mutations that read them where the rule forbids fail this one: a tie
  between public rounds given to the rated one (4 of the 66 fail), a
  private 18 that isn't rated left out of the shared best round (9), a
  first index's "built from N" kept with the switch off (19), the
  stand-in's HANDICAP tile ignoring the switch (54), the end card's
  HANDICAP cell kept with the switch off when there is a "built from N"
  (47), and the end card's ROUNDS cell counting the rated rounds (2, the
  new seasons of totals). Five of them passed the round 2 test; the
  sixth (the stand-in's HANDICAP tile) failed only 1 of its 60 (corrected
  in round 4: this said all six passed it).
- A year of one round: the shared film's best round part says "My round"
  and its end card and poster MY ROUND, but every picture (the stand-ins
  and the simpler version's) said BEST ROUND. The pictures now take the
  end card's label (`pictureBest`'s `label`: MY ROUND in a year of one
  round, a private one included; BEST ROUND otherwise).
- The tap-through cards' last card on a phone on its side (the simpler
  version, and the stand-in story after a film failure): at 844x390 its
  Share button started below the box (a scroll reached it). In landscape
  on a screen 500 px tall or less the card is now two columns, the
  preview on the left and the words and buttons on the right: Share at about
  160 to 208 px in a box from 68 to 330 at 844x390, and in view at
  568x320, 667x375, 740x360, 896x414 and 932x430; a tap on it shares
  without a scroll. Portrait sizes are unchanged. The installed app asks
  for portrait (`manifest.json`), but a phone's browser turns the page.
  (A `screens` entry in `tailwind.config.js` would break the app's
  `min-[...]` and `max-[...]` variants, so the card uses an arbitrary
  media variant.) The film's own end screen already has "Send to my golf
  group" in view on its side (218 to 266 px at 844x390, 148 to 196 at
  568x320).
- Wording in these docs and the PR: what can now appear where it didn't
  (four things: a lower 18 the engine doesn't count can be the shared
  best round, a private one since round 0, a public one with its course,
  date and card since round 2), the Known limit's "(a private one with
  its score only)" (a public one shows its course, date and card), the
  review rounds in the Daylight section (rounds 0 to 3 with their
  commits), round 1's and round 2's checks marked reviewed, `richPrivate`'s
  "BIRDIES 13" (it read 12), the Share button at 375x553 "partly" under
  the bar (33 of its 48 px showing; the PR said "half"), and the 56 of 59
  at `f1dd4a4` (47 seasons, 8 pairs and the truncated film without its
  lite twin).

**Checks** (round 3 fixes, 2026-12-04): Jest 157 suites, 2,924 tests
passed, 1 todo; ESLint 0 errors (the 2 known AuthContext warnings); API
tests 76 of 76; production build OK (main bundle 253.46 kB gzip,
unchanged; CSS 11.26 kB, about 0.24 kB more, the landscape card's long
class names; the `/recap` chunk 66.88 kB gzip, 0.25 kB more, 200,164 B
raw). Shared outputs of all 24 test personas and the founder's year
against `4722b38`: only the pictures of the one-round years (`thinTotal`,
`thinHbh`, `nineTwice`) change, BEST ROUND to MY ROUND and nothing else;
every share plan, poster and end card, and every output of the
founder's year, is the same. From that build: the last card at 844x390,
568x320, 667x375, 740x360, 896x414 and 932x430 (the simpler version for
`typical`, and for `allPrivate`, `v1Only`, `twoClubs` and `thinTotal` at
844x390; the stand-in story for `typical` at 844x390, 568x320 and
932x430) and at 375x553, 375x548, 375x667, 390x664 and 390x844
(unchanged): Share fully in view everywhere, and a tap on it, with no
scroll, shares the picture; the pictures of `thinTotal` and `thinHbh`
(MY ROUND) and `typical` (BEST ROUND) as the simpler version, the
stand-in and the poster's fallback with "Your handicap" on and off; the
film's end screen at 844x390 and 568x320. No page errors. Founder
renders stay outside the repo. Reviewed (round 4, below).

**Fixes from the rule's fifth review (round 4, 2026-12-04).** It
checked `ec86bbb` (round 3's fixes). No new leak and no broken film;
polish, a stray number and wording:
- The shared best round with its scorecard (the video, "Preview what
  friends see"; every best round with a card, the founder's included):
  the share plan drops the Dogleg Score chip, which sat in the 64 u
  between the scorecard's foot (490 u) and the green card's (554 u), so
  the shared card had a bare green strip at its foot (about 69 px at
  390x844) and 22 u over its heading. The block from the heading to the
  scorecard's foot is now centred in the green card when there is no
  chip: 43 u of green over and under an 18-hole scorecard (about 47 px
  at 390x844; a nine's one-block card, a shared best nine with all its
  hole scores, about 76 u; corrected in round 5: this gave 43 u for every
  card). The
  green card itself never moves or changes size, and the golfer's own
  film, with its chip, is unchanged (`best.js` `bestLayout`, from the
  beat's own data: its chip and its card's blocks, which the invariance
  test's share plans already compare byte for byte).
- The pictures said "BIRDIES 1" where the end card and poster of the same
  year say "1 BIRDIE": one birdie is now a BIRDIE tile.
- A year of one round: the simpler version's best round card said "Your
  best round" next to a picture saying MY ROUND (round 3). It says "Your
  round" when the year has one round (as `derive.js` does for the film's
  "My round"; a nine-hole course played twice is one round too).
- The tap-through cards on a phone on its side (the simpler version and
  the stand-in story): every card was taller than its box (262 px at
  844x390) and started its lines below it, while a tap moves on. In
  landscape at 500 px tall or less a card is now two columns, the emoji,
  heading, big number and unit (a little smaller) on the left and the
  lines, chips and note on the right; a card with nothing under its
  number keeps one column. Every story card is wholly in its box at
  844x390, 667x375, 740x360 and 932x430; at 568x320 three cards still
  scrolled: the crew card (64 px in a busy year, 32 px in `v1Only`'s),
  the handicap card of a falling index (its unit on two lines, 28 px) and
  the last card (74 px: its invite line and Invite friends), and at
  740x360 the last card's Invite friends needed a 34 px scroll (corrected
  in round 5, which fixed all of them: this said only the busy crew card
  scrolled). Portrait is unchanged.
- "Watch again" on the last card started below the box on a phone on its
  side (and at 375x553 and 375x667 it needed a scroll); it is now in the
  bottom bar between Back and Done, outside the box that scrolls, as the
  film's end screen pairs "Watch again" with Done, and in view at every
  size.
- A phone on its side shows the film as a 9:16 box sized to the height
  between the bars (234 x 416 px at 844x390), so its smallest text is
  about 8.4 px there (8.0 px at 667x375). Unchanged code, also live; the
  docs' "no text under 13 CSS px" now says it holds upright, and it is a
  Known limit.
- Two code comments carried numbers from the founder's own year (a shot
  total and a birdie count); they now use a test season's numbers
  (corrected in round 5: the same birdie count was still in two comments
  and a test's name, `plan.js`'s `BIRDIE_PACE` note, `plan.test.js` and
  `beats.test.js`'s count-up test; round 5 took those out).
- Wording: round 3's six mutations "each passed the round 2 test" (here,
  in the PR and in `ec86bbb`'s message, which is pushed and stays as it
  is): five did, and the sixth (the stand-in's HANDICAP tile ignoring the
  switch) failed 1 of its 60;
  the "Four things can now appear" lists (here and in the PR) left out
  birdies, eagles and holes in one at nine-hole courses on a picture,
  now the fifth; `ai_context.md` said v1's reaction counts never reach
  anything shared, but the pictures' REACTIONS tile is that count; the
  stand-in's course count is the video's end card's (the clubs with
  public rounds; the golfer's own end card also counts clubs played only
  in private rounds); the pictures' tile list gains MY ROUND and BIRDIE;
  the birdies land 0.34 s apart up to 13 badges (0.325 s with 14).

**Checks** (round 4 fixes, 2026-12-04): Jest 157 suites, 2,927 tests
passed, 1 todo (the invariance test's 66 unchanged and passing); ESLint 0
errors (the 2 known AuthContext warnings); API tests 76 of 76;
production build OK (main bundle 253.46 kB gzip, unchanged; CSS 11.29
kB, about 30 B more; the `/recap` chunk 67.26 kB gzip, 0.38 kB more,
201,856 B raw). Every shared output of the 27 test personas and the
founder's year (the 8 share plans, posters and end cards, the stand-in
with and without the film's data and "Your handicap" on and off, the
simpler version's picture, the share text and file names, the lite twin
of each) against `ec86bbb`, and every frame of the share and app films
at 4 fps: the share plans, posters, end cards and share text are byte
for byte the same; the shared best round part changes for every best
round with a scorecard (`bestBall`, `nineTwice`, `parsOnly`, `rich`,
`richPrivate`, `skyNine`, `thinHbh` and the founder's year), with the
first two frames of the part after it (its wipe shows the best round
part); the app film's best round part changes only where a best round
with a scorecard has no Dogleg Score chip (`parsOnly`, `nineSwap`,
`nineSwap18`); the pictures change only for the one-birdie years
(`allPrivate`, `thinHbh`: BIRDIE). From that build: 1 fps sheets, app
and "Preview what friends see", of the founder's film and `rich` at
390x844, `rich` at 375x667 and `thinHbh` at 375x553 (the shared best
round's green card has as much green over its heading as under its
scorecard; the app film unchanged; smallest film text 14.08, 13.54 and
13.00 px); every tap-through card of `typical`, `thinHbh`, `v1Only` and
`allPrivate` (simpler version and stand-in story) at 568x320, 667x375,
740x360, 844x390 and 932x430 and upright at 375x553 and 390x844 (in
landscape every story card in its box from 667x375 up; corrected in
round 5: at 568x320 the crew, falling-handicap and last cards scrolled,
and at 740x360 the last card's Invite friends needed a 34 px scroll);
the last card at eight sizes (Share in view and a tap shares, "Watch
again" in the bar, and a tap on it goes back to the first card, at
844x390, 568x320, 375x553, 375x667 and 390x844); the one-birdie pictures
as the simpler version, the stand-in and the poster's fallback. No page
errors. Founder renders stay outside the repo. Reviewed (round 5, below).

**Fixes from the rule's sixth review (round 5, 2026-12-04).** It
checked `6e68bc7` (round 4's fixes). No new leak and no broken film;
small-screen layout of the tap-through cards (the simpler version and
the stand-in story, which only the golfer sees), a stray number and
wording:
- Every tap-through card is now wholly in its box (the screen less 128
  px of bars), with nothing to scroll, at 11 upright sizes from 320x568
  to 414x896 and 6 on its side from 568x320 to 932x430, for the test
  seasons the harness rendered (corrected in round 6: a busier
  Highlights card ran 36 px past its box at 568x320, and browser-tab
  sizes between those cut cards; since round 6 every card is measured
  and fitted to its box, below). Before, at
  568x320 the handicap card of a falling index had its unit on two lines
  and "January" cut through by the box's edge (28 px over), the crew card
  ran 32 to 64 px over and the last card 74 px (its invite line and
  Invite friends below the box); at 740x360 the last card's Invite
  friends was cut in half (34 px over) and its preview ran past the box;
  upright, Invite friends was cut in half at 375x667 (39 px over; on the
  live app it is in view there, with the card centred and its top and
  "Watch again" cut instead) and below the box at 360x640 (66 px), and
  at 375x553 the invite and the busy crew card's last line were below it.
  Now (`StoryCard` and the last card in `StoryFallback.js`; arbitrary
  media variants, the phone-on-its-side sizes in two exclusive ranges):
  on its side 359 px tall or less the head is a step smaller (emoji
  text-2xl, the big number's and unit's spaces 4 px, the unit text-base)
  and the lines small text, and the last card leaves out "That's a wrap";
  on its side the last card's preview is 112 px wide at 360 to 500 px
  and 96 px below that (it was 128); on its side at any height "Bring
  your golf buddies into 2027." sits beside its Invite friends button; on
  any screen 700 px tall or less the stage has 8 px over and under its
  card (was 16); upright
  at 601 to 700 px the last card's preview is 128 px wide (was 160) with
  less space over Share and the invite line; at 600 px or less the emoji
  (text-4xl) and the big number (text-6xl) are a step smaller, the lines
  closer, and the last card's preview 96 px wide (was 128) without
  "That's a wrap". Upright screens taller than 700 px are unchanged
  (390x844 and 414x896 pixel for pixel).
- The crew card on a phone on its side opened its right-hand column with
  a lowercase fragment, "and 6 comments, from 3 golfers", which finishes
  the unit "reactions on your rounds" in the left one. It is now the
  card's `more`, drawn under the unit with the big number in every
  layout (upright it sits where it did).
- The founder's birdie count was still in `plan.js`'s `BIRDIE_PACE`
  note, `plan.test.js`'s pace test and `beats.test.js`'s count-up test
  and its name (round 4 said those numbers were gone). They now say "a
  whole grid" and `rich`'s 14 cells (12 birdies, an eagle and a hole in
  one).
- Wording: `ai_context.md`'s B4 said a grid goes on at 0.34 s past the
  sixth badge, then faster (a grid of 7 to 13 never speeds up, and one of
  14 or more is faster from the seventh; `plan.js`'s note and
  `contracts.js` said the same), and the PR's first item still said "up
  to 14"; the shared best round's 43 u of green (here, in
  `ai_context.md` and in `6e68bc7`'s message, which is pushed and stays
  as it is) holds for an 18-hole scorecard, and a nine's one-block card
  gets about 76 u; round 4's "every card is wholly in its box" on its
  side (above) and `ai_context.md`'s "so nothing starts below the box".

**Checks** (round 5 fixes, 2026-12-04): Jest 157 suites, 2,929 tests
passed, 1 todo (the invariance test's 66 unchanged and passing; five new
or changed tap-through card tests fail on `6e68bc7`'s `StoryFallback.js`);
ESLint 0 errors (the 2 known AuthContext warnings); API tests 76 of 76;
production build OK (main bundle 253.46 kB gzip, unchanged; CSS 11.52
kB, 0.23 kB more, the new size classes; the `/recap` chunk 67.74 kB gzip,
0.48 kB more, 204,878 B raw). No shared output's code changed (the
picture, the share text and the film are drawn by code this round
doesn't touch; `plan.js` and `contracts.js` changed in comments only).
From that build: every tap-through card, simpler version, of `rich`,
`allPrivate`, `v1Only`, `typical`, `roadTrip`, `thinHbh` and the
founder's year at 320x568, 360x640, 375x553, 375x667, 390x844, 568x320,
667x375, 740x360, 844x390 and 932x430, and of `typical`, `allPrivate`,
`v1Only` and `rich` in the stand-in story at eight of those sizes, with
CSS animations off: every card wholly in its box (and at 375x548,
390x664, 360x740, 414x736, 375x812 and 896x414 for `rich`, `typical`,
`thinTotal` and the founder's year, on an earlier build with the same JS
and CSS files); on the last card Share, Invite friends
and "Watch again" each tapped where they are drawn, with no scroll, at
nine sizes (the picture and the invite link shared, the first card
back); 390x844 and 414x896 the same pixel for pixel as `6e68bc7`'s
build. No page errors. Founder renders stay outside the repo.
Reviewed (round 6, below).

**Fixes from the rule's seventh review (round 6, 2026-12-04).** Made
after PR #27 was merged, so not in it: on `claude/sleepy-carson-xx3ek6`
(`454b52a`, on top of `7b8eff8`) for a follow-up PR, with rounds 7
and 8's fixes (below). It checked `39d87d8` (round 5's fixes). No new leak and
no broken film; the
tap-through cards' fit, a stale comment, the field inventory and wording:
- The tap-through cards (the simpler version and the stand-in story,
  which only the golfer sees) still ran past their box at sizes between
  the ones round 5 checked: a browser tab is 50 to 110 px shorter than
  the phone's screen. The last card's Invite friends was cut by the box's
  edge at 375x601 to 614 (13 px of it below the edge at 601) and at
  360x512; the crew card ran past the box at 360x512, 360x480 and
  320x460 and, on its side, at 640x290, 568x300 and 667x300 (its new
  "and 6 comments, from 3 golfers" line cut through); the handicap card's
  "January" was cut in half at 640x290; Highlights' "First round" badge
  ran 16 px over at 320x460; the last card's preview ran 3 px past the box at
  740x304 and 800x304; and a busier Highlights card (an eagle, four
  birdies in a round, 120 pars, three badges) ran 36 px over at 568x320.
  More size classes would only move the edge, so the story now measures
  each card against the room in its box and fits it
  (`components/recap/cardFit.js`, a pure helper with its own tests; a
  layout effect and a `ResizeObserver` in `StoryFallback`): a card that
  fits has no style at all and is measured without being touched, so it
  is drawn exactly as before; a taller one is laid out for the
  largest scale, in thousandths, at which it fits (its wrapper box /
  scale wide and its own max width divided by the scale through `--fit`,
  so the drawn card is as wide as before and its lines and chips wrap as
  little as they can) and drawn at that scale from its top centre, in
  the middle of the room (replaced in round 7: laid out wider for its
  scale, a card re-wrapped and jumped 20 to 42 px as a window grew by 4
  px; it is now laid out at the box's width, below). Below a floor of
  0.6 it would stay at the floor and the box would scroll, with a
  "Scroll for more" cue until its end; no test season comes near it
  (corrected in round 7: the lowest the sweep saw was 0.653, and after
  Invite friends opens its "copy it yourself" box the last card drops to
  the floor at 568x280 and scrolled by 1 px, with the cue). The size classes stay: they lay the card out for the
  kind of screen first. The stage no longer scrolls sideways
  (`overflow-x-hidden`: the wrapper is wider than the box before its
  scale; corrected in round 7: that also cut a word wider than the card,
  a typed partner's name or a 20-letter username, at the screen's edge,
  where before a sideways scroll reached it).
- The best round's line ("Balboa Park · Jul 4") broke inside the date
  ("... Golf Resort · Nov" over "22", for the one-round test season at
  390x844, 375x667 and 375x553) or opened a line with "· Apr 12" (on its
  side). The place, the dot and the day are now joined with non-breaking
  spaces (`placeAndDay`).
- `StoryFallback`'s comment over its default export said the picture
  leaves out the to-par wherever a private round ties the best; since
  round 0 a tie goes to the latest public round and its to-par is shown
  (`pickShareHero`, `pictureBest`). It now says so.
- `docs/ai_context.md` sent a new shared number to an inventory that was
  not in the repo and had gone stale (it marked v1's `avg_score_18`,
  `aces`, `pars` and `most_birdies_in_a_round` SAFE, listed the pictures'
  BIRDIES and BEST ROUND as v1's, the lite share's best round and birdies
  as shown, and named code that is gone). Nothing shared read those
  keys. The inventory is now in the repo,
  [`docs/share_safe_inventory.md`](share_safe_inventory.md): every field
  a shared output reads (and every v1 and `get_year_wrap` field none
  does), SAFE, UNSAFE or the handicap's exception and why, from the SQL,
  and how to classify a new one. `ai_context.md` points there.
- Wording: round 5's "every tap-through card is wholly in its box" (here,
  in the PR and in `39d87d8`'s message, which is pushed and stays as it
  is) held for the seasons it rendered at the sizes it checked; the PR
  said the emoji and big number shrink on short screens (only at 600 px
  tall or less, or on its side) and that the film's smallest text is 13
  px or more upright (from 360 px wide; about 11.6 px at 320; corrected
  in round 7: only from 553 px tall, as a shorter tab scales the film to
  its height); and the
  lite share's marks left out its courses part and its end card (above,
  in the share-safe rule's section, and in the PR).

**Checks** (round 6 fixes, 2026-12-04): Jest 158 suites, 2,944 tests
passed, 1 todo (the invariance test's 66 unchanged and passing;
`cardFit.test.js` new; five new or changed tap-through card tests in
`YearRecap.test.js` fail on `39d87d8`'s `StoryFallback.js`); ESLint 0
errors (the 2 known AuthContext warnings); API tests 76 of 76;
production build OK (built from clean copies of `39d87d8` and this round
the same way: main bundle 252.09 kB gzip, 7 B more; CSS 11.64 kB, 122 B
more; the `/recap` chunk 69.00 kB gzip, 1.27 kB more; the service worker
precaches 37 files, about 719 kB). No shared output changes: every one of
the 24 test seasons and the founder's year (`__fixtures__/sharedOutputs.js`:
the 8 share plans, posters and end cards, the stand-ins with and without
the film's data and "Your handicap" on and off, the simpler picture, the
share text and file names; 725 in all) is byte for byte the same as at
`39d87d8`, and from the production builds the pictures and share payloads
(the simpler version, the stand-in story and the poster's fallback with
"Your handicap" on and off, nine seasons: 36 pictures as the share sheet
gets them, and the text and file name with each) are too. The sweep (the
harness, outside the repo): every tap-through card of `rich`,
`richPrivate`, `typical`, `thinTotal`, `allPrivate`, `v1Only`, the
founder's year and two busier versions of `rich` (the review's busier
Highlights, and one with every Highlights chip, three long badge labels
and a full crew card), in the simpler version and the stand-in story,
resized through every 4 px of height from 440 to 940 at widths 320, 360,
375, 390, 412 and 430 upright and from 280 to 430 at 568, 640, 667, 740,
800, 844 and 932 on its side, CSS animations off: 124,684 card views,
none cut by the box or the screen's sides (corrected in round 7: the
sweep compared the elements' boxes with the screen, not the words in
them; the busiest variant's 20-letter name ran 2 to 42 px past the
screen's right side at 320x568, 320x720, 360x740 and 568x320), none
with anything to scroll,
the stage never scrolling sideways, and the scale drawn always the one
the page's layout asks for; 9,310 drawn smaller, exactly the views that
on `39d87d8`'s build were cut (7,322) or needed a scroll (1,988, among
them the last card at 704 px tall, by 2 px). The smallest scale 0.769
upright (the last card at 320x440) and 0.796 on its side (568x280) for the test
seasons and the founder's year (corrected in round 7: the review's
busier Highlights went down to 0.755 on its side, at 560 to 640x280),
0.724 and 0.664 for the busiest (its
Highlights card; 0.653 at 560x280, where every card of the nine
seasons was swept the same way: 4,636 more views, none cut or
scrolled). Every card of the nine seasons at 390x844, 414x896, 360x740, 320x720 and 375x701, in both stories (610
shots): 556 the same pixel for pixel as `39d87d8`'s build; the others are
the best round's card, whose line now keeps the dot and the day with the
place's last word (32), the last card at 375x701, which ran
5 px past its box on `39d87d8`'s build and is now drawn at 0.99 (18), and
the busiest season's crew card at 320x720 and 360x740, whose 20-letter
name let the box scroll sideways before (and was cut at the screen's
edge since: corrected in round 7) (4; its bar's Next button differs
by at most 3 of 765 in a few pixels). Looked at: the
review's sizes (375x601, 390x605, 360x512, 360x480, 320x460, 640x290,
568x300, 667x300, 740x304, 800x304, the busier Highlights at 568x320),
the date line at 390x844, 375x667, 375x553 and 844x390, the busiest year
at 320x440 and 560x280, and the "Scroll for more" sign at 320x340. No
page errors. Founder renders stay outside the repo. Reviewed (round 7,
below).

**Fixes from the rule's eighth review (round 7, 2026-12-04).** Also
after the merge, on `claude/sleepy-carson-xx3ek6` for the same follow-up
PR. It checked `454b52a` (round 6's fixes, rebased onto the merged PR
#27; the film and card code are the same as when they were made on top
of `39d87d8`). No
new leak and no broken film; the tap-through cards (which only the golfer
sees), the field inventory and wording:
- Round 6 laid a card that was too tall out box / scale wide, so a line
  or a row of chips that missed fitting by less than a pixel un-wrapped
  at 0.999: a window 4 px taller could switch the card between two
  layouts and draw it 20 to 42 px taller, with more wrapped lines
  (Highlights at 375x472 and 375x476, 292 and 332 px, its chips in two
  rows and then three; the handicap card at 568x284 and 568x288; the crew
  card at 390x464 and 390x468, "(14 reactions)" breaking in the taller
  window; 273 such steps in the review's sweep). The card is now laid out
  as always, at the box's width (`max-w-sm` and `max-w-2xl` again, no
  `--fit`), and drawn smaller by the room over its height, in
  thousandths. Between the size classes (600 and 700 px tall upright, 360
  and 500 on its side, where a card is laid out again for the new size,
  as on live) its lines never change with the height, and a window that grows
  draws the same card a little bigger, never smaller and never in a jump
  (corrected in round 8: said without that condition). `cardFit.js` is
  simpler for it: one measure of the card as it is, no search, nothing
  set on the page to measure it. The cost: a scaled
  card is drawn narrower than the box, and a card whose lines un-wrapped
  when laid out wider is drawn a little smaller than in round 6
  (the founder's year keeps its smallest scale, 0.769 upright (the last
  card at 320x440) and 0.796 on its side (568x280), and so do the test
  seasons, except their crew card: 0.708 at 560x280 in five of the six,
  its smallest words 8.5 px (0.809 in round 6), and 0.842 at 390x464
  (0.901); corrected in round 8: said only `rich`'s, and 0.796 in round
  6; the review's busier Highlights goes down to 0.718 upright and
  0.618 on its side, its smallest words about 7.4 px (0.769 and 0.755
  in round 6); and the
  harness's busiest variant goes down to 0.691 upright (0.724) and on its
  side its Highlights card now scrolls at 560x280 to 304 and 568x280 to
  292, by 36 to 60 px, drawn at 0.585 (it fitted at 0.653 to 0.664). If
  the founder minds, a step of widening below a scale of about 0.85 would
  win some of it back for one re-layout per card).
- The "Scroll for more" cue was sticky over the card's last 32 px, so
  just below the swept sizes (568x212 and 568x232, about an iPhone SE of
  the first generation on its side in Safari) it covered "Post it to your
  story ..." and the Share button's label, and at 568x280, after Invite
  friends opened its "copy it yourself" box (no share sheet, no
  clipboard), it showed for a scroll of 1 px with nothing more to see
  (the review's checker found that the pill sat in empty space there).
  The cue now has a row of its own under the box, never over the card
  (the room is worked out with that row given back, so a card fits the
  same after one that scrolled). A card at most 4 px too tall at the floor
  (0.6) is drawn that little bit under it instead of scrolling, and one
  that scrolls is drawn at that same scale (the floor less 4 px of its
  height), so its words never change size where a growing window ends
  the scroll. A new card starts at its top (the box kept the last card's
  scroll), and whether the cue's card is at its end is read again
  whenever the card or its fit changes, not only on a scroll.
- Long words: a word wider than the card ran past the screen's side, and
  round 6's `overflow-x-hidden` cut it there, where before a sideways
  scroll reached it. A typed partner's name (1 to 40 characters of any
  text, `round_partners`) of 32 characters with no space, in a year with
  no reactions, ran 13 px past the screen at 375x667, 28 at 360x640 and
  68 at 320x568; the busiest variant's 20-letter username 2 to 42 px. The
  card's unit, `more`, lines, chips and footnote now wrap anywhere in a
  long word (`[overflow-wrap:anywhere]`; a line that fits is laid out as
  before), and the stage is as it was before round 6. The harness's side
  check now measures the words (every text run), not only the elements'
  boxes.
- `docs/share_safe_inventory.md` said it lists every field a shared
  output reads, but its `get_year_wrap` table had no row for a round's
  `nine_course` (UNSAFE for a private round: its course decides it. It
  numbers a cell and keeps a stroke index off a nine; a private cell is
  numbered by its slot and has no stroke index, `shareHoles`, so nothing
  leaked), `id`, `code` or keys, or for the course rows' names, keys and
  `private_only`; its section F was titled "What no shared output reads"
  while its rows include keys that shared outputs read; and it said `shareRound`
  keeps a private round's "month and total" (it keeps its holes, score,
  par and flags too, each read only as its row says). Fixed; section F is
  now every field the two functions return.
- Wording: the docs said PR #27 was not live and the Privacy 3.6 wording
  waited for approval (both happened on 2026-12-04: `7b8eff8`, `2bebcc4`)
  and filed round 6 under PR #27; the PR description draft was still
  PR #27's (now the follow-up PR's); a year of more than 150 rounds marks its
  best-ball card "Not in your video" too; the film's smallest text is 13
  px or more upright only from 553 px tall (about 11.9 px at 360x512,
  11.0 at 360x480 and 10.4 at 320x460); and round 6's smallest scales left
  out the review's busier Highlights (0.755 on its side) and said no test
  season comes near the floor.

**Checks** (round 7 fixes, 2026-12-04): Jest 158 suites, 2,947 tests
passed, 1 todo (`cardFit.test.js` rewritten for the new fit, with a walk
through the room in 4 px steps; the invariance test's 66 pass, and its
fuzz now also changes every private round's `nine_course`, every round's
short code, every course row's `private_only` and the names of a course
played only in private rounds: with a share film that numbered a private
cell by its course's hole, 23 of the 66 fail, against 6 without the new
fuzz); the five new or changed tap-through card tests in
`YearRecap.test.js` (a phone on its side, the three fit tests, long
words) fail on round 6's `StoryFallback.js`, and 11 of the 12 in
`cardFit.test.js` on its `cardFit.js`; ESLint 0 errors (the 2 known
AuthContext warnings); API tests 76 of 76; production build OK (from a
clean copy, as round 6: main bundle 252.08 kB gzip, as live and 1 B under
round 6; CSS 11.58 kB, 61 B over live and 60 B under round 6; the
`/recap` chunk 68.76 kB, 1.03 kB over live and 0.24 kB under round 6).
No shared output changes: the 725 shared outputs of the 24 test seasons
and the founder's year (`__fixtures__/sharedOutputs.js`) are byte for
byte the same as at `39d87d8` (live's film code), and from the
production builds the 36 pictures as the share sheet gets them, with
their text and file names (the simpler version, the stand-in story and
the poster's fallback with "Your handicap" on and off, nine seasons), are
byte for byte the same as `39d87d8`'s build. The sweep (the harness,
outside the repo; its side check now on every text run): the same
124,684 card views as round 6, and 4,636 more at 560 wide on its side:
none cut by the box or the screen's sides and nothing to scroll but the
busiest variant's Highlights at 560x280 to 304 and 568x280 to 292 (with
the cue in its row), never a sideways scroll, and the scale drawn always
the one the page's layout asks for; 9,310 of the 124,684 drawn smaller,
as in round 6 (the views where the card as it is is taller than the
room), and 658 of the 4,636. Over each of the 125,172 steps of 4 px in height that
cross no size class (corrected after round 8: 124,440 counted 500 px
upright as a size class; it is one only on its side), no card re-wraps a line or a row of chips, none is
drawn smaller or at a smaller scale as the window grows, and none grows
by more than 4.3 px (round 6: 273 steps re-wrapped or jumped). The
review's three examples, walked in one live page: Highlights at 375x452
to 480 from 0.927 to 1, 4 px taller each step, its chips in 3 rows
throughout; the handicap card at 568x276 to 292 from 0.804 to 0.902; the
crew card at 390x452 to 472 from 0.81 to 0.863, every line as it was.
Long names: the 32-character partner at 375x667, 360x640, 320x568 and
568x320, and the 20-letter fan at 320x720, 320x568, 360x740 and 568x320:
no text past the screen's side and no sideways scroll (round 6's build:
2 to 68 px cut). The cue: the last card with Invite friends' "copy it
yourself" box fits with no cue at 568x280 (0.596), 640x300 (0.684),
375x601 (0.84) and 360x512 (0.816); at 568x212 and 568x232 the last card
and the crew card scroll by 41 to 62 px, with the cue in its row under
the box, over nothing, gone at the end. Every card of the nine seasons at
390x844, 414x896, 360x740, 320x720 and 375x701 in both stories (610
shots): 586 the same pixel for pixel as round 6's build; the others are
the last card at 375x701, still drawn at 0.99 but laid out at the box's
width (18), and the busiest variant's crew card at 320x720, 360x740 and
375x701, whose 20-letter name now wraps (6). Against `39d87d8`'s build
554 are the same; the others are the best round's card (32, round 6's
date line) and the same 18 and 6. Looked at: the three examples, the
long names upright and on its side, the cue at 568x212 and 568x232, the
invite box at 568x280, the last card at 375x701 on the three builds and
the busy Highlights at 568x280 on round 6's build and this one. No page
errors. Founder renders stay outside the repo. Reviewed (round 8,
below).

**Fixes from the rule's ninth review (round 8, 2026-12-04).** Also
after the merge, on `claude/sleepy-carson-xx3ek6` for the same follow-up
PR. It checked `bc8b06c` (round 7's fixes). No leak and no broken film;
the best round's card (which only the golfer sees), the field inventory
and wording:
- The best round's card: round 6 joined the place's last word, the dot
  and the day with non-breaking spaces, and round 7 let the card's lines
  wrap anywhere in a long word. When a place word was long enough that
  the run was wider than the card, it was broken anywhere in it, in the
  date too: with a made-up club name of one word of 24 letters or more,
  "... · Apr 1" over "2" (26 letters, 320 wide, every height) or "... ·
  Apr" over "12" (24 letters, 568x360 to 428). The card now draws the
  day in a span that never wraps (`dayLine` in `StoryFallback.js`;
  `placeAndDay` and the card's lines as text are as before), so such a
  line breaks in the word or just before the day. Real course names
  rarely have such a word. A word that fills the card's line can still
  leave the dot at the start of a line, as before: 40 letters at 390
  wide, but from 29 letters on its side at 568 and 32 upright at 320 (corrected
  after round 8: a later sweep of words of 14 to 44 letters at 268 sizes
  found it in 192 views of words up to 40 letters, all as on round 7's
  build; the date never split).
- `docs/share_safe_inventory.md` marked every course row's `course_key`
  and `club_key` SAFE with no condition. `get_year_wrap` lists every
  course, those played only in private rounds too, and for those the keys
  are that private course (a custom course's key is `name:` and its club
  and course names). They are now SAFE only for a course with public
  rounds, like the course row's names and stroke indexes, and the row
  says how the film reads them (the course map's keys, looked up by a
  round's own key and never drawn; the list never leaves the app film).
  No shared output
  showed them or depended on them. Its section F, which says it lists
  every key the two functions return, also had no row for a round's
  `private` flag (now SAFE: the round's own setting) and named a `tees`
  key the function does not return (a public round's `yards`, from its
  tees). The invariance test now also renames the keys of every course
  and club played only in private rounds, in its rounds and rows.
- Wording: the PR description said a 4 px taller window never re-wraps a
  line or shrinks a card, without the docs' condition: at the size
  classes (600 and 700 px tall upright, 360 and 500 on its side) a card is laid
  out again for the new size, as on live, and 352 of the sweep's 2,440
  such steps (3,172 before the count was corrected after round 8) re-wrap a line or a row of chips (244 at 356 to 360 on its
  side, 108 at 600 to 604) and 244 draw it at a smaller scale (the last
  card from 1 to 0.963 at 600 to 604 and to 0.995 at 700 to 704, at every
  upright width, the founder's year too). Round 7's section here and
  `ai_context.md` said its lines never change with the height, also
  without the condition; and the PR's headline said the cards "always
  fit" (the busiest variant scrolls). Round 7's section and the known
  limits gave the crew card's 0.708 at 560x280 as `rich`'s alone, with
  0.796 in round 6: it is the crew card of five of the six test seasons
  and both busier variants (`v1Only`'s is 0.809), and round 6 drew it at
  0.809. The PR said the invariance test changes "the courses' names"
  (only those of a course played only in private rounds). Round 7's
  section cited round 6's first commit by a hash that was never pushed,
  so no reader of the repo can find it (round 6 was rebased onto the
  merge as `454b52a`, which it now names).

**Checks** (round 8 fixes, 2026-12-04): Jest 158 suites, 2,949 tests
passed, 1 todo (two new tap-through card tests: the best round's day in
a span that never wraps, which fails on round 7's and live's
`StoryFallback.js`, and a best round with no place; the invariance
test's 66 pass, its new fuzz renaming 630 keys over its 94 fuzzed
years; with a share film that orders a month's private rounds by their
keys 9 of the 66 fail, 8 without the new fuzz, and one that numbers a
private cell by its course's hole still fails 23); ESLint 0 errors (the
2 known AuthContext warnings); API tests 76 of 76; production build OK
(from a clean copy: main bundle 252.08 kB gzip and CSS 11.58 kB, as in
round 7, the CSS file the same byte for byte; the `/recap` chunk
68.91 kB, 0.15 kB over round 7 and 1.18 kB over live). No shared output
changes: the 725 shared outputs of the 24 test seasons and the founder's
year are byte for byte the same as at `39d87d8`, and so are, from the
production builds, the 36 pictures as the share sheet gets them, with
their text and file names. The sweep (round 7's harness, unchanged,
outside the repo) on this build: the same 129,320 card views, each with
the same scale, room, natural and drawn height, cuts, scroll, cue and
sides as on round 7's build. The only differences are on the best
round's card, where the harness reads the day as a text run of its own
(one more run of one line, 19,080 views) and takes the top of the day's
span for its line's (1,216 of them). Of the 4 px steps in height, the
125,172 within a size class re-wrap nothing, draw no card smaller and
grow none by more than 4.3 px; of the 2,440 across one, 352 re-wrap and
244 draw the card smaller, as in round 7. The date line, with a made-up
club name of "Golfclub" and one word of 14 to 40 letters, and with the
season's own, at 268 sizes (six widths upright from 440 to 940 px tall,
seven on its side from 280 to 430): on round 7's build the date split
in 318 of the 2,680 views (words of 24 letters or more), on this build
in none; words up to 22 letters and the season's own name are laid out
line for line as before, and a 40-letter word leaves the dot at the
start of a line at 390 and 667 wide (34 views), as on round 7's build
(shorter words do too where one fills the card's line: from 29 letters
on its side at 568 and 32 upright at 320; corrected after round 8).
Every card of the nine seasons at 390x844, 414x896, 360x740, 320x720 and
375x701 in both stories (610 shots): 600 the same pixel for pixel as
round 7's build; the founder's best round card (10) differs in the
day's first letter, drawn a fraction of a pixel apart where its span
starts (81 device pixels of one letter). Looked at: the long words at
320x540 and 568x360 on both builds, the 40-letter word at 390x440 and
the founder's best round card. No page errors. Founder renders stay
outside the repo. Not reviewed yet.

**Privacy 3.6: the wording (approved by the founder with "merge it",
applied in `2bebcc4` and live since 2026-12-04).** The policy should name
everything that is shown. Since the rule the text before it also listed
things that are no longer shown (Dogleg Score, badges, weeks in a row,
every course). It went into section 3.6 word for word, in place of its
second and third paragraphs (the first is unchanged). How it was
proposed, review by review: Since the
rule's first review (round 0) the second paragraph lists a private
round's totals in full, names the handicap's "built from N rounds" line
(a first index's, shown in the live film too), and its exception covers
the whole handicap (index, change and that line: each counts private
rounds' differentials); the third paragraph shows the best round, the
birdies and the course count only when the app has the year's rounds.
Since round 1 the second paragraph also names how many of the public
courses are abroad (shown before the rule, and live), and the third says
that a new index is new or how many rounds it is built from, and names
holes in one with the birdies and eagles (a picture with no birdie now
says EAGLE or HOLE IN ONE; with birdies, "+ 1 hole in one" when every
eagle was one, and since round 2 "+ 1 eagle, 1 hole in one" when not).
Since round 2 the second paragraph also names eagles and
holes in one with the birdies (the video says "14 birdies & eagles",
"Hole in one", "Eagle on a par 5", and a private hole of the year
"Eagle" or "Hole in one"; the old second paragraph, and the proposal
until round 2, named only birdies), and its claim that nothing but the
handicap moves with a private round's day or course is true again (a
public round's records flag no longer decides the shared best round).
Everything else in both paragraphs was checked against what the code
shows (rounds 1 and 2). The second paragraph, in full, as live:

> At the end of the film, your phone makes a picture of it and, when it
> can, a video. They stay on your phone: we never receive them. Nothing is
> posted for you. If you tap Share or Save, you choose where they go. The
> video and picture show only your own golf: your @username; your shots,
> rounds and holes, by month; whether this was your first season on
> Dogleg; your best round's score, its score against par, course, date and
> scorecard, and the milestone its score reached (such as "Broke 90");
> your best score on each hole of one course; your birdies, eagles and
> holes in one, with the course, the month, the hole's length and how hard
> the hole is; the pars you made; the courses of your rounds that aren't
> private, how many of those rounds at each, and the length of those
> courses and their holes; the states those courses are in, and how many
> are abroad; a map of them, with the dates of the rounds it replays and
> the distances between your courses; and your handicap index, how it
> changed during the year and, for an index that is new this year, how
> many rounds it is built from. Apart from your handicap, they show
> nothing that would change if a private round had been played on another
> day of the same month, or at another course with the same par and score
> on every hole: so never a Dogleg Score, your badges or how many weeks in
> a row you played. Before you share, you can leave out course names
> (which also takes the names and dates off the map), the map, and your
> handicap. From a private round, they show only its numbers and its
> month: it counts in your totals (of rounds, holes, shots, birdies,
> eagles, holes in one and pars), its birdies, eagles and holes in one
> show by hole number, and its score shows if it was your best; never its
> course, the day you played it, its scorecard or its place on the map.
> They never include other golfers' names, your photos, or your weekdays,
> times of day or tee times; the only days shown are your best round's and
> the dates on the map. They show your personal invite link,
> www.dogleg.io/j/(your username)/r. From December to mid-January, a
> preview of that link reads "@(your username)'s (year) in golf", and the
> page it opens shows your name and photo, as any invite link does, never
> your film. A friend who joins Dogleg from it follows you (see section
> 3.1).

The third paragraph, in full, as live:

> On a phone that can't play the film, or when the film can't be made, you
> get a simpler version of your year instead, in the app, where only you
> see it. Its picture, which also stands in for the film's picture when
> that can't be drawn, shows your @username, your numbers of rounds, holes
> and strokes, your handicap index and how it changed (or, for an index
> that is new this year, that it is new or how many rounds it is built
> from), and how many reactions your rounds got, with the same invite
> link; and, when the app has your year's rounds, how many courses you
> played in rounds that aren't private, your best round's score (and, when
> that round isn't private, sometimes its score against par) and your
> birdies, eagles and holes in one. Apart from your handicap, it shows
> nothing a private round's day or course could change: never a Dogleg
> Score, your badges or how many weeks in a row you played, and it never
> names a course or another golfer. When it stands in for the film's
> picture, it leaves out your handicap if you switched your handicap off.

## Loop 2 and the share picture (2026-12-02, live since 2026-12-03)

Built in the worktree branch `loop2-work` from [growth_plan.md](growth_plan.md)
section 2 (loop 2) and the founder's Dec 2 ask about the share picture.
As built, and where it differs from the plan: growth plan
[6.12](growth_plan.md#612-loop-2-and-the-share-picture-as-built-dec-2-2026).
Merged as PR #25 (`6859af4`) on 2026-12-03 and live; `claim_links.sql`
(again) and `first_round_notes.sql` were applied in production straight
after the deploy ("claims | ok", "first round notes | ok"). The founder
steps below are history, except the `{{ .Token }}` line in Supabase's
"Confirm signup" email, which the founder adds by hand.

**What it does.**
- **Tag your group inside Add Round.** "👥 Who'd you play with?" sits right
  above Save Round (recent partners, search of followers, names of friends
  not on Dogleg). The picks are saved right after the round; the post-round
  screen then shows "✓ Saved." and the claim links for any names at once.
  A name typed in the name box but not added with "Add" goes too when
  Save Round (or, on the post-round screen, Done) is tapped. The name box
  takes names only: an email address or a phone number gets "Just their
  name, please (no email or phone number)." and isn't saved.
- **The share picture up front.** Right after Save Round the round's
  picture is the first thing on the screen (drawn on the phone; about a
  quarter of a second in desktop Chromium), with a big green Share (the phone's share sheet: the picture and
  the round's link, no words), Save image and Copy link (which works while
  the picture is still being drawn). If the picture can't be drawn,
  today's Share button takes its place. When the form had names of
  friends not on Dogleg, a line under those buttons ("Dave isn't on
  Dogleg yet: send their link ↓") jumps down to their claim links, since
  the round's Share link can't be used to claim a score. The line shows
  only once those links are on the screen (not while claims are switched
  off, before `claim_links.sql` is in, or if saving the names failed and
  wasn't tried again).
- **The 6-digit sign-up code.** After an email sign-up, the "check your
  email" screen takes the code from the confirmation email, in the same tab,
  so a claim, a tapped reaction or an invite waiting in this browser goes
  through. The link in the email still works.
- **"Your friend posted their first round."** The golfer who brought
  someone to Dogleg (an invite link, a round they shared, or a claim link)
  gets one note when that golfer
  posts their first round. Once per golfer ever, at most 5 a day, never for
  a private, hidden or backdated round, its own switch in Profile →
  Notifications ("Invited friends' first rounds").

**Founder steps** (in this order: the app must be merged before
`first_round_notes.sql` is pasted, because the merge is what puts the new
Privacy Policy live):
0. **Approve the Privacy Policy wording** below (it is in
   `PrivacyPolicy.js`, dated December 3, 2026). It goes live with the
   merge in step 1, so merging first means it is live before step 4's
   `first_round_notes.sql`, which is what starts the notes.
1. **Merge the app.** The new Privacy Policy, tagging in Add Round, the
   share picture, the code box, the "Invited friends' first rounds" switch
   and the bell's handling of the new note all go live with it. Tagging
   and the picture need no SQL beyond what is already there. (Until step
   4's `claim_links.sql`, the new switch hides itself if flipped; nothing
   else changes.)
2. **Straight after the merge is live, in the same sitting: Supabase →
   Authentication → Emails → "Confirm signup":** under the confirm link
   add `<p>Or type this code: {{ .Token }}</p>` and Save. Not before the
   merge (nobody should get a code before the app has the box), and not
   later: the new Privacy Policy says the email has a link and a code.
3. **Supabase → Authentication → Sign In / Providers → Email:** check
   "Email OTP Length" is 6 (the app says "6-digit code"; it accepts 6-10
   digits). Leave the expiry as it is.
4. **SQL, only after the merge** (Supabase → SQL Editor, each whole file,
   then Run; details in [database/README.md](../database/README.md),
   "First-round notes"):
   - If the "Claim your round" files are not pasted yet: paste
     `social_growth.sql`, `weekly_card.sql`, `growth_tracking.sql`, then
     `claim_links.sql`, as already planned (`claim_links.sql` now includes
     the new kind).
   - If they are already in: paste `claim_links.sql` again (one word added
     to two lists; safe, keeps every switch). Last line `claims | ok`.
   - Then paste `first_round_notes.sql` (new). Last line
     `first round notes | ok`. Never before the merge: until then the live
     Privacy Policy says nothing about the note or its record, Profile has
     no switch for it, and the old app shows the note with the round's
     score.
   - `social_growth.sql` changed only in a list; no need to paste it now.
5. **Test with a second account:** sign up by email from a friend's invite
   link, type the code in the same tab (you land signed in, following the
   friend), post a round dated today; the friend gets "… posted their first
   round at …" once. Then on a phone: post a round, see the picture
   straight away, tap Share and text it to yourself (picture and link, no
   words). Also try Share into Instagram and WhatsApp.

Kill switch for the notes (one line, nothing deleted):
`update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'first_round_notes';`

**Privacy Policy wording** (for the founder to approve; in
`PrivacyPolicy.js`, the first paragraph in 3.1, the emails sentence in 4
and the picture sentence in 3.2):
- Section 3.1, after the invite paragraph: "When you post your first round,
  the friend who brought you to Dogleg (by an invite link, a round they
  shared, or a claim link) gets one notification saying you posted it and
  at which course, so they can welcome you. It isn't sent for a private or
  hidden round, or for a round you add more than a week after playing it,
  and they can turn these notifications off in Profile, Notifications. So
  that this happens at most once, Dogleg keeps a small record the first
  time it checks a round of yours: the first round you post within a
  week of playing it that isn't hidden (if you had already posted a
  round, for example before this started, the next such round): your
  account, your friend's account, that round, when, and whether the
  notification was sent (or why not, for example because it wasn't your
  first round, the round was private, your friend had turned these off,
  or one of the accounts was suspended). It is kept even if you delete
  that round, nobody can see it in the app, and it is deleted when either
  account is deleted."
- Section 4, emails: "The email that confirms your address has a link and a
  code; either one confirms your account."
- Section 3.2, sharing: "The picture of your round that you can share
  from the app is made on your phone or computer; Dogleg doesn't upload or
  keep it."
- Nothing new for tagging inside Add Round (the same names and tags as
  today, entered a step earlier).

**Founder decisions (2026-12-03):** the Invite button (every screen) and
the weekly card reveal's share now send the invite link alone, with no
words written for the golfer (the reveal's button reads "Share my link");
"Copy for group chat" stays as it is; the golfer whose first round is
announced gets no switch of their own. Shipped with the year in review.

**Questions for the founder** (built as described; each is a small change;
the first two were answered on 2026-12-03, above):
- Five places still share pre-written words, all from before the
  link-only rule:
  1. the Share card's "Copy for group chat" ("I shot 88 at …" and the
     squares);
  2. the Invite button's sentence (Profile, the Feed, the Share card, and
     the post-round screen, where it now sits under the picture's
     link-only Share; making it link-only too is one line);
  3. until `claim_links.sql` is pasted, the post-round picker's "Send Jake
     this round" ("I logged our round at … on Dogleg. See the card and log
     your score: …"; the form's names now reach that screen with no extra
     tap, but the new "send their link ↓" line doesn't point at it);
  4. the year in review's Share ("My 2026 on Dogleg: 12 rounds, best round
     84 … Track your golf with me on Dogleg: <link>", with the picture);
     the other team is rebuilding the year in review, so this is theirs to
     change;
  5. the weekly card reveal's Share ("My Dogleg card · … · +3 (…)", the
     squares, "Play along: <link>").
  Keep or change?
- The golfer whose first round is announced can't stop that note; only
  the friend who brought them can switch it off (the round is public
  anyway, and the Privacy Policy wording below tells them about the
  note). Fine, or give the new golfer a switch too?
- Tagging an older round (played more than a week before it's posted):
  growth plan section 2 says "names only, with no notification and no
  link". The build keeps the "Claim your round" rule instead: golfers on
  Dogleg are still tagged and the two rounds linked, silently (nobody is
  notified), and names are kept on the card (with no claim links: those
  are only for rounds posted within a week of playing them). OK, or
  switch to names only?
- The post-round Share uses the Share card's link channel (`ch=share`).
  Give it its own (e.g. `postround`) to count its sign-ups separately?
- With the picture drawn, the post-round screen no longer leads to the
  Share card, so its "Copy for group chat" (the emoji scorecard) can't be
  reached from there any more (it still is from every round card). When
  the picture can't be drawn, the fallback Share button opens the Share
  card, "Copy for group chat" included. Fine, or add it back (it has
  pre-written words, see the first question)?
- Names typed for friends not on Dogleg: the app now refuses an email
  address or a phone number, but the database doesn't (that check would
  go in `set_round_partners`, in `social_growth.sql`, which would mean
  pasting `social_growth.sql`, `weekly_card.sql` and `growth_tracking.sql`
  again). Add it to the next release that pastes those anyway?

**Known limits:**
- No "resend" for the confirmation email when this was built (the app
  never had one; "Wrong email? Start again" sends the form again). The
  sign-up screen fixes of 2026-12-07 add one, "Didn't get it? Send it
  again" (the entry at the top of this document, which also carries their
  status). Reloading the page loses the code box; the link in the email
  still works, and with those fixes, signing in with the same email and
  password before confirming brings the code box back.
- If saving the form's picks fails and the post-round picker then can't
  read the round either, the picks are lost (the round is posted); the
  screen says "We couldn't save who you played with." Each try at saving
  them gives up after 10 seconds (one retry 2 s later), so a stalled
  connection ends in "Try again" within about 22 s (up to 32 s in a round
  logged from a tag whose link answers just under 10 s before the
  connection stalls), once the picker has read the round. A try that gave
  up doesn't write later (unless its write was already on its way). In a
  round logged from a tag or claim, the picks are saved only once the
  link to the friend's round has answered (it tags the friend back, and a
  list read before it lands would take them off again); if it hasn't
  answered within 10 s, nothing is saved from the form, and once the link
  answers the picker shows the picks with "Try again". Until the picker
  has read the round after a failed save (the link hasn't answered, or
  the read is slow), the screen says "Who you played with isn't saved
  yet. Waiting for a connection…". Done or View round tapped then waits
  up to 5 more seconds for that read and saves the picks through the
  picker; if the read still hasn't come, the screen stays once with "Tap
  Done (or View round) again to leave without saving who you played
  with.", and that second tap leaves without them (the round and the
  link are kept). Done tapped while the picks were still saving does the
  same when that save fails (it waits up to 5 s more for the read, then
  stays: with the picks and "Try again" once read, or with that line).
  Closing the screen
  (Escape, a tap outside) at that point closes it at once and loses the
  picks.
  Closing the post-round screen while the picks are still saving waits
  for the save for 5 seconds at most, with "Saving who you played with…"
  under the picture (whose Share, Save image and Copy link still work),
  and Done reads "Saving…": a quick failure keeps the screen with "Try
  again"; after 5 s it closes anyway, as it did before, and a failure
  after that is only counted (`partners_save_failed`). Done and View
  round themselves wait for the save (it always ends, as above); closing
  the screen while they wait cancels them, so the golfer stays on Add
  Round. `partners_save_failed` can also count a save whose write landed
  just after its try gave up.
- A name left in the follower search box (not the name box) is not added
  by Save Round: the search can't tell a half-typed username from a name.
  "Add “Dave” by name" under it adds it with one tap.
- Recent-partner chips still arrive after the rest of "Who'd you play
  with?" on a slow connection, so Save Round can move down by one row of
  chips (40 px; it was 200 px before this fix).
- In a round logged from a tag or claim, "@mike ✓" shows in the form even
  if linking the two rounds then fails (mike is then not on the round).
- If the picture can't be drawn on the first try, it isn't tried again on
  that screen, even after the Share card is closed (the old Share button
  stays, and `post_round_image` counts it once).
- The shared picture is a PNG of about 1 MB (the same as the Share card's).
- On iPhone, some apps take only the picture from the share sheet and drop
  the link. The picture prints the round's address
  (`www.dogleg.io/rounds/<code>`), and Copy link is right under Share.
- While a photo uploads, "Adding your photo…" shows on the picture and on
  the photo tile under it (only one is read out to screen readers).
- The Share card (from round cards, the Feed and round pages) now shows
  its preview once the full-size picture is drawn; before, a smaller
  picture showed a moment sooner. On a slow phone the preview can appear
  a little later than before.
- On iPhone, "Save image" opens the share sheet with just the picture
  (Safari can't download straight to Photos), and it is counted as
  `round_share` `save_image` whatever is picked there, so some of those
  are really shares. Read that number with this in mind.
- At 320x568 (the smallest iPhones) the "send their link" line sits just
  under the fold, below Save image / Copy link.
- First-round notes: a capped note (6th first round in a day for one
  golfer) is never sent later; an invite recorded after the invitee's
  first round never produces a note; a golfer brought in who had already
  posted a fresh round before `first_round_notes.sql` was pasted (or while
  its switch was off) gets no note, and their record (`not_first`) is
  written at the next fresh round they post, with that round's id, so at
  launch most records will be of this kind; a "banned" outcome stays even if the
  account is unbanned later. If the invitee tags the inviter on that round
  (the partner note takes the first-round note back) and then takes them
  off again, the inviter is left with neither note (the same as the claim
  flow's "logged their score" today). Rounds entered after the fact are
  set aside only in the invitee's first 30 days: after that, a golfer
  with any round on their profile isn't announced (`not_first`). Two
  fresh rounds saved in one statement (the app never does this) are both
  `not_first`.
- The "Played a week or more ago" hint in Add Round uses the same
  calendar as the database (the UTC date when the round is saved), so in
  US evenings it can show for a round played exactly 7 local days ago
  (the wording is true either way).
- Inside Instagram, Facebook and other apps' browsers without picture
  sharing, the post-round screen offers Copy link and "Press and hold the
  picture to save it" (a download often does nothing there), as on iPhone.
- "Wrong email? Start again" empties the whole form (the username may be
  held by the first, unconfirmed sign-up, so it isn't kept).
- Not checked here (needs real devices or production): real iOS and
  Android share sheets (whether Instagram or WhatsApp drop the link
  that goes with the picture); "Press and hold the picture to save it" in
  Instagram's and Facebook's in-app browsers on iPhone (the picture is a
  `blob:` address there); the code box with a real phone keyboard;
  Postgres 17 (the harness is 16); a real Supabase "Confirm signup" email
  with `{{ .Token }}` in it.

**Fixes after the final check** (Dec 3): in a round logged from a tag or
claim, the form's picks are no longer saved from a list read before the
link to the friend's round answered (after a stall of more than 10 s
that list lacked the friend, and saving it took them and their "logged
their score" note off the round); a save try that gave up no longer
writes later; Escape after Done or View round no longer moves the golfer
to My Rounds once the save lands; the "send their link" line also shows
after the picks are saved with "Try again"; the founder steps now merge
the app (and with it the Privacy Policy) before `first_round_notes.sql`;
"(at)", "[at]", "(dot)" and a full-width "＠" are read as an address in
the name box; the wrong-code box stays red while it has focus; Done or
View round tapped while the picks are still unread waits for the picker
to read them (or says "Tap Done again to leave without saving who you
played with."); Back (or any other way off Add Round) while Done or View
round waits no longer moves the golfer again once the save lands.

**Checks run** (Dec 3, final tree, before committing):
- Jest, full: 127 suites, 2,030 passed, 1 todo.
- ESLint: 0 errors; only the 2 known AuthContext warnings.
- Production build: compiles; main bundle 252.44 kB gzip (master: 250.15 kB).
- Link-preview API tests: 60 of 60.
- SQL: the full suite in 3 variants (`int[]`/`date`,
  `jsonb`/`timestamptz`, `text[]`/`timestamp`; not CI's three): 79 of 79
  each.
- Chromium (Supabase mocked, scratch folder `loop2/final_fixer_r1/`): a
  15 s stall after Save Round in a tag flow (and a link that takes 12 s or
  25 s on the server) keeps @mike on the round; 12 s after posting the
  screen says "Who you played with isn't saved yet. Waiting for a
  connection…", then the picker shows @mike, @jen_r and Dave with "Try
  again", which (or Done) saves all three; the same 15 s stall on the
  build before this fix lost @mike. Done then Escape stays on Add Round
  (before: moved to My Rounds 1 s after closing); a 25 s stall with Dave
  taken off before Done writes nothing (before: two late saves put Dave
  back).

**Checks run** (Dec 3, after the third review's fixes):
- Jest, full: 127 suites, 2,015 passed, 1 todo.
- ESLint: 0 errors; only the 2 known AuthContext warnings.
- Production build: compiles; main bundle 252.3 kB gzip (master: 250.2 kB).
- Link-preview API tests: 60 of 60.
- SQL: the six `test_loop2_*` files in all 12 column-type variants (32 of
  32 steps each), with new cases for the 30-day rule (an invitee 120 days
  in with only late rounds is `not_first`; one with no rounds, and one 29
  days in after a late round, are told); the full suite on `int[]` scores
  and `date` played_at: 79 of 79.
- Chromium (Supabase mocked, scratch folder `loop2/fixer_r3/`): with
  claims switched off (`reason: 'off'`) the "send their link" line no
  longer shows; with set_round_partners never answering, Escape closes
  the screen after 5 s, with "Saving who you played with…" in view under
  the picture and Share / Save image / Copy link still on (a 12 s save:
  closed at 5.1 s); Done with a stalled save ends in "Try again" with
  every button on again; a wrong code with the keypad up (375x553,
  375x667, 390x844) shows the message between the box and Confirm, in
  view, with a red ring on the box; "dave @ gmail.com" and "dave at gmail
  dot com" are refused as names.

**Checks run** (Dec 3, after the second review's fixes; the Dec 2 runs
are below):
- Jest, full: 127 suites, 1999 passed, 1 todo.
- ESLint: 0 errors; only the 2 known AuthContext warnings.
- Production build: compiles; main bundle 252.2 kB gzip (master: 250.2 kB).
- Link-preview API tests: 60 of 60.
- SQL: the six `test_loop2_*` files in all 12 column-type variants (32 of
  32 steps each), with a new case: pasting `first_round_notes.sql` again
  while an invited golfer's round holds the record table neither waits
  nor stops (it fails, as it should, with the old file); the full suite on
  `int[]` scores and `date` played_at: 79 of 79.
- Chromium (Supabase mocked, scratch folder `loop2/fixer_r2/ux/`): the
  "send their link" line at 320x568, 375x667 and 390x844 (tapping it
  brings "Send to the group chat" to 68-276 px from the top); recent
  partners 3 s late at 375x667 (Save Round moves 40 px, was 200); an
  email in the name box stops Save Round with the message (box is 16 px);
  Escape while the picks are saving and then failing keeps the screen
  with "Try again".

**Checks run** (Dec 2, in the worktree, with all three parts together,
after the first review's fixes):
- Jest, full: 127 suites, 1,980 tests passed (1 todo), no failures.
- ESLint: 0 errors; only the 2 known AuthContext warnings.
- Production build: compiles (same 2 warnings); main bundle 252.3 kB gzip
  (master: 250.2 kB).
- Link-preview API tests: 60 of 60.
- SQL: the six new `test_loop2_*` files in all 12 column-type variants
  (32 of 32 steps each, including every migration applied twice; the
  `dblink` cases ran in all 12), and the full suite on the production-like
  variant (`int[]` scores, `date` played_at): 79 of 79. The new lock-order
  case fails as it should (the file is stopped by a deadlock) when the
  file's early lock on rounds is taken out.
- Chromium against the production build with Supabase mocked (screenshots
  in the scratch folder `loop2/sheets/` and `loop2/fixer_r1/ux/shots/`): a
  plain post with a recent partner and a name at 390x844, 375x667 and
  375x553 (picture on screen 0.24-0.34 s after Save Round in desktop
  Chromium; picture, Share and Save/Copy all above the fold at all three:
  at 375x553 the picture is 181x226 and Save/Copy ends at 515 px, the
  panel at 525); "Dave" typed and not added, then Save Round: saved
  (`partners_saved` names 1) with his claim link on the post-round screen;
  a photo whose download hangs: picture after about 2 s instead of 4 s,
  Copy link usable throughout; a picture that can't be drawn: the Share
  button, "Show your friends the course" on the photo tile, and after
  opening and closing the Share card no second draw and one
  `post_round_image`; no picture sharing on Android Chrome (Save image,
  Copy link) and on iPhone (Copy link, "Press and hold").
- Chromium, before those fixes (the first walk, not repeated after them):
  Share sends exactly the picture file and the link; a private round; a
  backdated round (the hint, picks saved quietly); the claim flow from
  `/c/<link>` (score 91 in the history state, "@mike ✓", mike kept when
  the picks are saved); an email sign-up from a claim link typing the code
  (a wrong code shows the plain copy, the right one signs in, the claim
  goes through in the same tab, `sign_up` and the Ads conversion fire
  once); the bell note opening the round; the Profile switch. Jest covers
  the later changes to these (the check-email panel's wording, the hint's
  calendar).

## Year in review v2: "Your 2026 film" (2026-12-02, live since 2026-12-03)

Merged as PR #26 (`fe3bf07`) on 2026-12-03 and live; `year_wrap.sql` was
applied in production right after (self-test ok on 17 golfer-years, video
switch on, `get_year_wrap` ok). Built on `claude/sleepy-carson-xx3ek6`, with the founder's decisions of
2026-12-02 (everything in one release, the video on for everyone, the map
in the shared film, the handicap shown in every direction, the
`/j/{username}/r` landing as a growth priority). Code map and rules:
[ai_context.md](ai_context.md#year-in-review-the-film).

**What it does.** `/recap` (the Feed banner "Your 2026 film is ready", 1 Dec
to 15 Jan) plays a short silent film of the golfer's year, drawn on the
phone. Live today: dark green and cream with a serif display face. On
`claude/sleepy-carson-xx3ek6` (not live): Dogleg's own look ("Daylight":
white, the app's greens, gray text, one orange flag, big numbers and
titles in Outfit ExtraBold, the dog on the cover, the end card and the
poster), no emoji. As on the branch: up to nine parts, each only when the
golfer's data has something to say: the year ("My first season on Dogleg"
for this year's sign-ups, else "My season in golf"); every shot, the
season as towers of rounds (one column per month, each round a block as
tall as its strokes; 2+ rounds); the best round on a green card, with its
scorecard as a white app-style card (circles for birdies); the best-ball
card (best score on every hole of a course played 2+ times hole by hole,
only when it beats the best round there); birdies landing one by one, or
pars; the courses as a list (each club's name, "N rounds" and a bar that
long; with one club, its holes as bars by length); a map with the season
replayed in date order, the camera zooming in on groups of nearby courses,
a close-up naming its state in a corner (2+ clubs with coordinates in the
lower 48); the handicap index (down, up, first or steady, neutral words, a
chart for down and up); and an end card that is also the poster, with the
golfer's `www.dogleg.io/j/{username}/r`. Films run 7 to 60 s (the longest
possible plan is 59.5 s); a 1-round film is 4 parts (about 17 s) without a
hole-by-hole scorecard or a handicap part, and up to 6 (about 31 s) with a
scorecard that has a birdie and an index from earlier rounds. Pause, hold to pause, tap zones, "Show as text",
captions for screen readers, and reduced motion (one still per part) all
work.

At the end the phone makes a video (MP4, H.264, 1080 x 1920, silent; 720p
on a slow phone) and a picture (PNG 1080 x 1920) of the **share film**: the
same film without private-round names, dates and cards (a private round
is drawn from its total) or private-only clubs (not even their
state: with one, the share film has no states line ("in Arizona",
"Across 3 states"); a map close-up still names the state of the public
courses it shows, never the private-only club's) and with its
handicap chart drawn one point per month (the index after the month's
last rated day), never by day, and
without what the golfer switched off (Course names, Map, Your handicap). "Send to my golf group" (right under the poster, above the
fold even at 375x553) shares the video (or the poster) plus the link and
no text, with "Share the poster" next to it; the switches, "Send my link"
and "Preview what friends see" follow. Closing the preview goes back to
the end screen with the switches as they were. Nothing is posted, stored or uploaded. If the phone can't make
the video (no WebCodecs or H.264, no file sharing, an encoder error, 8 s
without progress) the button shares the poster at once; there is never a
dead button. "Add past rounds" opens `/recent-rounds?from=recap` ("Add
rounds you played in 2026", the rounds already in the film, then "Watch my
2026 film again").

From 1 Dec to 15 Jan, `www.dogleg.io/j/{username}/r` shows signed-out
visitors the film's art (on screens 640 px tall or more), "@{username}'s
2026 in golf", "Make yours: add a few rounds you
remember…" and one button, Make my film (sign-up, then "Add rounds you
played in 2026", then their own film); the header's "Sign up free" goes
the same way there. A brand-new golfer who comes this way sees the 3-step
welcome screen only after their first film, on the next page they open
(never before or over the film); closing it there goes to the Feed when
that page is "Add rounds" (where closing the film leads back to). Inside
Instagram's, Facebook's, TikTok's and WhatsApp's own browsers the sign-up
from the film, like any invite link's, offers email only (Google refuses
to sign in there). Chat apps show the preview
"@{username}'s 2026 in golf" with `og-recap-v2.png` (white, the dog and
the dogleg hole, no names or numbers; the first look's `og-recap.png` stays
for previews made before). Outside those dates,
other codes, `/join/...` and signed-in visitors get exactly today's page.

**Until `year_wrap.sql` is pasted** the new app plays the **lite film**
from `get_year_recap` (fewer parts, no scorecards, map or chart, no video;
the poster and link work). The same happens if `get_year_wrap` ever fails
(reported to Sentry, except a dropped connection, which only logs a
warning). A browser that can't draw the film gets the old
story (StoryFallback) with its share fixes.

**Founder steps to go live**
1. ~~Approve the Privacy Policy 3.6 text~~: approved 2026-12-03, with
   the four film calls (a first index shares "My Dogleg handicap: X"
   without the line; "my Dogleg handicap" wording; no shared "Low"; the
   stand-in's weeks-in-a-row and badge tiles count private rounds).
2. ~~The ads session gets the `/j/{username}/r` heads-up before the
   deploy~~: sent 2026-12-03, plus the in-app-browser Google addendum.
3. ~~Loop 2 (PR #25) goes first~~ (merged and live 2026-12-03, SQL
   applied), with its own founder steps
   ([above](#loop-2-and-the-share-picture-2026-12-02-live-since-2026-12-03): its
   Privacy wording, then the `{{ .Token }}` line in Supabase's "Confirm
   signup" email straight after its merge, then its SQL). This branch
   contains loop 2 (merged in at `0c986d4`), so merging this branch first
   would ship loop 2's app, with the 6-digit code box on the check-email
   screen, without that email step: if it is merged first anyway, do loop
   2's steps 0-4 in the same sitting. Then merge and deploy this branch,
   and paste `database/year_wrap.sql` last (after `claim_links.sql` and
   `first_round_notes.sql`). The report must end with `self-test | ok (N
   golfer-years)`, `video switch | true`, `get_year_wrap | ok`. The app and
   the SQL work in either order; details, checks and rollback in
   [database/README.md](../database/README.md), "Year wrap v2".
4. Two checks before the season's links go out (final pass round 3):
   Supabase → Authentication → URL Configuration → Redirect URLs must
   allow `https://www.dogleg.io/recent-rounds?from=recap` (GoTrue accepts
   any path on the Site URL's own host, so it probably works already, but
   claim links needed an explicit `/c/**` entry: confirm, or the email
   confirmation lands on the home page and the film path is lost); and the
   WhatsApp check from claim links applies to `/j/{username}/r` too: tap a
   shared film link inside WhatsApp on an iPhone and an Android phone and
   check that the landing opens, not the preview page (`vercel.json`'s bot
   rule matches "WhatsApp"). "Send to my golf group" will mostly go to
   WhatsApp.
5. Right after launch, the phone check ("After launch: the founder's phone
   check" in the database README): watch your film to the end in the installed app and
   in Safari, wait for "Send to my golf group" (under about 30 s), share
   the video to Messages, WhatsApp and Instagram (save, then post), check
   the display face (on the live film, the serif; after the Daylight
   release, the heavy, rounded Outfit of the link preview picture, not the
   phone's own bold system font), and lock the phone mid-way (it starts
   again by itself).

**How the founder turns the video off** (one line in the Supabase SQL
editor; no deploy; the film, the poster and the link keep working; admins
keep the video for testing):

```sql
update public.app_settings set value = jsonb_set(value, '{video}', 'false') where key = 'year_wrap';
```

Back on: the same line with `'true'`. Re-pasting `year_wrap.sql` never
changes the switch.

**Checked before merge (integrator, 2026-12-02):**
- Jest 146 suites, 2,269 tests passed (1 todo), ESLint (only the 2 known
  AuthContext warnings), production build, `node --test` api 73/73,
  `run.sh year_wrap` in all 12 column-type variants (28/28 each), the full
  SQL suite (75/75, `integer[]`/`date`, production's types).
- Main bundle +465 B gzipped JS and +516 B gzipped CSS against a build of
  HEAD (all film code is in the lazy `/recap` chunk, about 50 KB gz;
  Mediabunny is its own chunk, 59 KB gz, fetched by the page only when a
  video will be made (the service worker precaches it like every lazy
  chunk); the US map 11 KB gz, only for a map).
- Playwright on the production build: 1-frame-per-second contact sheets
  for 13 personas at 390x844, 390x664, 375x667 and 375x553, plus three
  real `get_year_wrap` answers from the local Postgres; no page errors; no
  film text under 13 CSS px (13.0 at 375x553); posters 1080 x 1920; the
  privacy of "Preview what friends see"; reduced motion.
- The MP4 in headless Chromium for the 40-round persona: H.264 High,
  1080 x 1920, 30 fps, 48.5 s (= the plan then; 49.0 s since the round-3 fixes), moov before mdat, no audio,
  6.9 MB, about 10 s to make; its last frame is the poster. The automatic
  poster fallback with no WebCodecs, an encoder that throws mid-way and
  an encoder that stalls.
- `/j/alex_fairway/r` in and out of season, Make my film to sign-up, and
  the link preview through `vercel.json`'s bot rule and `api/og/invite.js`.

**Re-checked after the review fixes (2026-12-03):** a private round's
card no longer reaches the share film (its bars could be measured back
into hole scores) and a private-only club's state is gone from it; the v1
picture used as the poster follows "Your handicap"; B6's labels are never
crossed by the line; count-ups never run into their unit; closing the
preview goes back to the end screen; the share buttons are above the fold
at 375x553 and the bottom bar is opaque there; the film waits for a
profile that loads late (so the @username and link are in it); Privacy
3.6 says the film is on the profile all year. Jest 146 suites, 2,317
tests (1 todo), ESLint (the 2 known AuthContext warnings), the build,
`node --test` api 73/73, `run.sh year_wrap` in all 12 variants (28/28
each) and the full SQL suite (75/75); Playwright contact sheets for the
touched personas, the fold check at 375x553 to 390x844 and the controls.

**Re-checked after the round-2 fixes (2026-12-03):** the shared film's
handicap chart no longer places its dots by date (they gave back the
day, and so the weekday, of every rated round, private ones included): the
share film keeps each point's month only and the season low has no date;
on the end card and poster every stat label sits under its own number
(rows 314/366/418, the header 14 u higher, one stat drawn large); the
best round without a card, 7 to 20 birdies, the pars, a one-course film
without a skyline and the map borders were re-laid; the MP4 carries no
creation time; a phone that can share pictures but not videos gets the
poster at once; a dropped connection no longer reports to Sentry; the
landing shows the film art (on screens 640 px tall or more, so Make my
film stays above the fold at 375x553); Privacy 3.6 lists everything the
film can draw. Jest 146 suites, 2,339 tests (1 todo), ESLint (the 2 known
AuthContext warnings), the build, `node --test` api 73/73, `run.sh
year_wrap` in all 12 variants (28/28 each) and the full SQL suite
(75/75); Playwright contact sheets and posters for all 22 personas and
the three real SQL answers at 390x844, 375x667 and 375x553 (69 runs, no
page errors, no film text under 13 CSS px), the MP4 smoke (no creation
time in the file) and the landing at 375x553 to 390x844.

**Re-checked after the round-3 fixes (2026-12-03):** the map's state
borders and replay arcs no longer run outside the map (one crossed the
title, a caption and, in the shared video, the `@username` watermark): they
are clipped to the map box, and a long end line wraps onto two lines; the
shared map's line is now the two named courses farthest apart ("Farthest
apart: Papago and Starr Pass, 101 miles"), and the shared film names no
state when a private-only club is in another one; the end card's
under-par label says what the year had (`EAGLES`, `HOLES IN ONE`,
`BIRDIES & EAGLES`), not always `BIRDIES`; the birdie grid is 6.5 s, so
its last line is readable for at least 1.7 s (was about 0.35 s); count-ups
start at 10; the 2-column course tiles, the handicap card without a chart
and the birdie flag were re-laid; the player's chip says "Different in
your video" for the map; shares carry no title (the file and the link
only); the landing judges the season on New York's calendar like the
preview, and the preview is cached for a day except near the season's
ends; the sign-up form after Make my film says what happens next; the v1
picture used as the poster leaves out a private best round's to-par;
a course's card in `year_wrap.sql` never comes from a nine read as a
nine-hole course when a full card exists. Jest 146 suites, 2,364 tests (1
todo), also with the clock moved to 10 Feb and 4 Jul 2027; ESLint (the 2
known AuthContext warnings); the build; `node --test` api 74/74; `run.sh
year_wrap` in all 12 variants (28/28 each) and the full SQL suite
(75/75). Main bundle against a build of `master`: +2.2 KB gzipped JS and
+0.6 KB gzipped CSS; the `/recap` chunk 54 KB gz. The service worker's
precache: 36 files, about 2.25 MB (680 KB to download), against 32 files
and 1.8 MB before. Playwright contact sheets for every persona at 390x844,
the touched ones at 375x667 and 375x553 and the three real SQL answers
(41 runs, no page errors, no film text under 13 CSS px);
the exported MP4s: `rich` 49.0 s and the mixed-states map 35.7 s, with no
stroke outside the map box in any map frame.

**Founder tweaks (2026-12-03, after round 3):** a new golfer from the
landing now sees their first film before the welcome screen
(`ProtectedRoute.js`: the wait covers `/recent-rounds?from=recap` and the
`/recap` visit opened from there, then ends for good on the next page, so
a golfer who never opens the film gets it on the first other page); the
header's "Sign up free" on the landing goes the way of Make my film
(`PublicShell.js`, same `recap_landing_start`, same invite channel, gclid
untouched), and everywhere else is unchanged. Jest 147 suites, 2,379
tests (1 todo), also with the clock moved to 10 Feb and 4 Jul 2027; ESLint
(the 2 known AuthContext warnings); the build (main bundle +0.4 KB gzipped
JS against the round-3 build); `node --test` api 74/74. Playwright on the
production build: the header's "Sign up free" on `/j/alex_fairway/r` (also
with `?gclid=`) in season opens sign-up with the film line and then
`/recent-rounds?from=recap`, sends `recap_landing_start { year }`, keeps the
invite's `recap` channel and the first-visit record's `ad_click`; out of
season, on `/join/...` and on `/j/.../c` it is the plain invite sign-up.

**Re-checked after the final-pass fixes (2026-12-03):** the shared film
no longer reads where a club played only in private rounds is (comparing
its state with the public clubs' told viewers whether the private rounds
were played elsewhere): with such a club its states line names no state
(`shareStates`; a map close-up, added later, names only its public pins'
state); whether the shared map replays is judged from public
rounds only; the map part is 8.0 s, so its end line ("Farthest apart:
…") reads for 1.65 s (was 0.65 s; films now run up to 50.0 s, `rich`
50.0 s) and the handicap chart's line for 1.75 s (was 1.35 s); after the
first film, the welcome screen's "Take me to my feed" opens the Feed, not
an empty "Add rounds" form (`ProtectedRoute`); inside Instagram's and the
other in-app browsers the film's sign-up (and any invite link's) hides
"Continue with Google", which Google refuses there; the sign-up success
line on the film path says where the email link leads; "Add rounds you
played in 2026" says the film's year in its text, keeps its date box to
that year and links to the film before any round is saved; the v1
picture standing in for the poster leaves out the to-par when v1's best
round is private (a year of 150+ rounds), and the v1 story's picture
after an engine failure on the end screen keeps the golfer's switches.
Jest 147 suites, 2,404 tests (1 todo), also with the clock moved to 10
Feb and 4 Jul 2027; ESLint (the 2 known AuthContext warnings); the build;
`node --test` api 74/74; the full SQL suite (75/75; `year_wrap.sql`
unchanged). The reviewers' privacy probes (the differential one over 146
cases and 137,730 frames now finds 0 differences) and, on the production
build in Chromium, the funnel at 390x844 and 375x667 ("Take me to my
feed" ends on the Feed; one `sign_up`), the Instagram sign-up (no Google
button), the fillText timeline (the map's end line fully in for 1.6-1.7
s, the chart line 1.7-1.8 s) and the `rich` MP4 (50.0 s).

**Re-checked after the final-pass round 2 fixes (2026-12-03):** nothing in
the shared film depends any more on where or when a private round was
played. Before, `get_year_wrap` ranks clubs and courses and picks a
course's hole lengths from every round, private ones included, and the
share film used that: the course tiles' and map pins' order changed with
the club of a private round, a club's skyline could be the course or tees
of private rounds (one club: "18 holes, 7,712 yards" from a private round
off the back tees, while the public rounds were from the 6,902-yard
tees), and the rounds' date order put a private round between the public
rounds whose dates the map prints ("Papago / ROUND 2 / Grayhawk", "Dec 3",
"Dec 10"). Now the share film orders its rounds month by month, public
ones by date and then private ones; its tiles, pins and skylines come
from public rounds only; its hole of the year never wins on a private
hole's stroke index; its best-ball card is judged against public rounds;
a private best round's tag is only what the score says ("Broke 80", never
"First time under 80"); and "hole by hole" on the cover counts private
rounds as totals. `year_wrap.sql`: a course typed in by hand takes its
state and name from its public rounds when it has any. Also: the
add-rounds form links to the film only when the golfer already has a
round of that year on Dogleg (a brand-new golfer from the landing opened
"No rounds in 2026 yet" from it, and closing that put the welcome screen
over the form and lost the film path); the empty film offers "Add rounds
you played in 2026"; the welcome screen over the film's own "Add past
rounds" closes onto that page; inside Instagram and the other in-app
browsers the sign-up form says "Want to use Google? Go back to the link
and open it in Safari or Chrome (…)" (sign-in keeps "Signed up with
Google? …"). Privacy 3.6 is unchanged (the code now matches "only its
numbers and its month" more closely). Jest 148 suites, 2,422 tests (1
todo), also with the clock moved to 10 Feb 2027; ESLint (the 2 known
AuthContext warnings); the build (main bundle +40 B gzipped against the
round-1 fixes; the `/recap` chunk 55.0 KB gz); `node --test` api 74/74;
`run.sh year_wrap` in all 12 variants (28/28 each) and the full SQL suite
(75/75, `integer[]`/`date`). The reviewers' probes again (the
differential one over 146 cases and 137,730 frames, the sweep over 944
switch sets and 132,698 frames: 0 differences) and their real
`get_year_wrap` answers replayed through the client; on the production
build in Chromium, the share MP4 of the two-course case (the shared tile
draws its public course's own hole lengths), the funnel (no film link on
a new golfer's form, then 3 rounds, the film, the welcome, the Feed; one
`sign_up`), "Add past rounds" after the first film and the empty film at
390x844 and 375x553.

**Re-checked after the final-pass round 3 fixes (2026-12-03, on the tree
merged with loop 2; not committed):** three more ways a private round's
day showed in the shared film are closed. (1) The handicap chart had a
point per day with a rated round, private ones included, so how many
dots a month had, which one dropped and whether a "Low" showed told
where a private round's day fell among the public rounds' days (two July
rounds, one July dot and the map's "Jul 12 · Papago": the private round
was on Jul 12). The shared chart now has one point per month, the index
after the month's last rated day (the 1 January index first); the low and
the chart are worked out from those points; and without a 1 January index
the start and the "Down 3.1 since April" line come from the first month's
point (the first index counted only the rounds before it).
`get_year_wrap` keeps each month's last rated day when it samples more
than 60 rated days. (2) A public best round's milestone ("First time under
80", which needs 5 rounds before it) counted a private round earlier in
its month; it now counts in the shared film's order, and a badge that a
private round's day or course could have given or taken (a private 78
earlier in the month took "First time under 80" from a 76; a private
round at the same course made the 84 a "Course best") is left out: the
tag then says only what the score says ("Broke 80"). When a private
round ties the best score with a public one, the shared best round is now
the latest public one, so it no longer tells which came first. (3) With
more than 20 birdies and eagles the grid draws the first 18 and the hole
of the year (a late hole in one had gone into "+11 more" while "Hole in
one" stayed under the grid). Also: a private hole of the year says
"Birdie", "Eagle" or "Hole in one" in the shared film, never "on a par 4"
(Privacy 3.6: its birdies show by hole number); shared pars rows are all
"ROUND n" when one of them is a private round; the Feed's "Your 2026 film
is ready" banner asks again after a new golfer's first rounds (a "no
rounds yet" answer was kept until the app reloaded); a course row's typed
names come from its public rounds (the film never drew them); the perf
test's payload cap is 150,000 characters (was 120,000; 101,000-115,000
measured). Privacy 3.6 is unchanged (the shared film now shows less). Jest
153 suites, 2,630 tests (1 todo), also with the clock moved to 10 Feb
2027; ESLint (the 2 known AuthContext warnings); the build (main bundle
+7 B gzipped against a build of the merged tree, the `/recap` chunk +0.7
KB gz); `node --test` api 74/74; `run.sh year_wrap` in all 12 variants
(30/30 each) and the full SQL suite in 3 variants (`integer[]`/`date`,
`jsonb`/`timestamptz`, `text[]`/`timestamp`; 83/83 each).
Each new test fails on the old code. The reviewers' probes again (the
day-shift one over 6 scenarios, the sweep over 944 switch sets, the
adversarial one over 67,042 frames: 0 differences) and their real
`get_year_wrap` answers (three years differing only in a private July
round's day) replayed through the client: the same shared film; in
Chromium on the production build, the late hole in one is drawn as the
19th cell with its ring.

**Re-checked after the final-pass round 4 fixes (2026-12-03, on the tree
merged with loop 2; not committed):** two more ways a private round's day
showed in the shared film are closed, and the shared handicap no longer
contradicts the golfer's own film. (1) A beginner whose earlier rounds
were all nines: the engine gives "Personal best" only over an earlier 18,
so a public 101 with a private 106 the week before was a "Personal best"
and the same 101 with the 106 the week after was not, which told that the
undated June round came before June 14. A public best round's shared tag
now leaves out "Personal best" whenever a private 18 was played in its
month (and still "First time under N" when that 18 scored under N, and
"Course best" with any private 18 up to its month). (2) Without a 1
January index (fewer than 3 rated rounds before the year), a point that
`get_year_wrap` dated 1 January, the index after a private round played
that day, was taken for the year's start: the shared film said "from 9.0
in January" with the private round on 1 January and "from 11.0" with it
on 3 January. The 1 January start is now marked when the film is built
from v1's index, never told by its date. (3) Without a 1 January index,
the shared handicap started from the first month's end while the
golfer's own film starts from the first rated day: "Down 7.0 since April"
in the app, "Down 3.0 since April" in the video and the poster, sometimes
the other direction. The shared beat is now the golfer's first Dogleg
handicap (the year's index, "Built from k rounds" when every round
behind it is this year's; no chart, start or change), and the app film
marks its handicap beat "Different in your video" whenever the shared
one's kind, line or chart labels differ. The app film is unchanged. The
poster's stand-in HANDICAP tile now follows the shared film too. Also: in
a nines-only year, a private best nine tied by a public nine on score
against par (a 40 on a par 35 and a 41 on a par 36) gives way to the
public one, as an exact tie already did; a lone private birdie in the
shared film reads "1 birdie" without a second "Birdie" under it. Privacy
3.6 is unchanged (the shared film now shows less). Jest 153 suites, 2,643
tests (1 todo), also with the clock moved to 10 Feb 2027; ESLint (the 2
known AuthContext warnings); the build (main bundle unchanged at 253.84
KB gz, the `/recap` chunk 55.79 KB gz); `node --test` api 74/74; `run.sh
year_wrap` in all 12 variants (30/30 each) and the full SQL suite in 3
variants (`integer[]`/`date`, `jsonb`/`timestamptz`, `text[]`/`timestamp`;
83/83 each; the SQL reviewer then ran CI's own three, `integer[]`/
`timestamptz`, `jsonb`/`date` and `json`/`timestamp`: 83/83 each). Each new
test fails on the old code. The
reviewers' probes again (the random search over 1,500 general and 1,500
beginner years: 0 shared films depend on a private round's day; their
real `get_year_wrap` answers for the beginner's "Personal best" and the
1 January round replayed through the client: the same shared film in
all 8 switch sets) and, in Chromium on the production build, the new
golfer's film: "Down 7.0 since April" with "Different in your video" in
the app, "my first Dogleg handicap, Built from 8 rounds" in the preview
and "19.0 FIRST HANDICAP" on the poster.

**Re-checked after the final-pass round 5 fixes (2026-12-03, on the tree
merged with loop 2; not committed):** the reviewers' should-fixes. (1)
The stand-in picture's BEST ROUND tile showed the to-par only when a
tying private round came before the public best round (v1 gives a tie to
the later one); it now leaves the to-par out whenever a private round
ties the best round, so both orders print the score only. (2) The shared
best-ball card took its pars from `get_year_wrap`'s course row, the
newest full card at the course, private or not, so a private round from
tees with a par-5 first hole printed "par 5" there; it now takes the
latest public round's pars. The shared skyline no longer falls back to
the course row's pars either (a club whose public rounds have no card got
a skyline only when a private card was played there). (3) A private
birdie as the shared hole of the year in a year of birdies only no longer
reads "2 birdies ... Birdie" ("2 birdies." read out); "Eagle",
"Albatross" and "Hole in one" stay. (4) The shared film has no "Low": its
lowest month end isn't the season low, so a friend read a false one. The
app film keeps its own Low, and "Different in your video" no longer
counts it (what the shared chart simply leaves out is no chip, as with
its in-between points); it still shows when the shared beat states
another kind, number, line, start, end or month. (5) The chart's
vertical scale spans at least 2.0 strokes, centred on the season, in both
films, so a 0.1 or 0.5 change is a small move, not a full-height cliff.
(6) The app film's end card also says "Different in your video" when its
cells differ from the shared one ("HANDICAP 14.0 ↓2.1" in the app,
"HANDICAP 14.0" shared, or no HANDICAP cell with "Your handicap" off).
(7) A first handicap reads "my Dogleg handicap" ("My Dogleg handicap:
19.0."; "HANDICAP" on the end card and the poster; the stand-in tile's
"first one" is gone), since "my first Dogleg handicap: 19.0" read as the
first index being 19.0 when it started at 26.0; the same words in the
app and lite films (so the lite film, which can't tell a first index from
an older one when v1's January value is empty, now says something true
either way). Also: loop 2's retried-save test waits 3 s for its
line; `test_growth_82`'s timing notice names the real number of rounds.
Privacy 3.6 is unchanged (the shared film shows less). Jest 153 suites,
2,657 tests (1 todo), also with the clock moved to 10 Feb 2027; ESLint
(the 2 known AuthContext warnings); the build (main bundle unchanged at
253.84 KB gz, the `/recap` chunk 55.92 KB gz); `node --test` api 74/74;
`test_growth_82` in all 12 variants and the full SQL suite in CI's three
variants (`integer[]`/`timestamptz`, `jsonb`/`date`, `json`/`timestamp`;
83/83 each). Each new test fails on the old code. The reviewers' probes
again: the shared best-ball card's hole 1 is "par 4" whichever course the
private round was at (0 of 8 switch sets differ); the differential's
"COURSE: encanto" rows lost every `courses` difference where Encanto has
public rounds (left: the stand-in BADGES tile, carried for the 3.6
sign-off, and "4 courses" against "3 courses in Arizona" where the
private round's other club has no public rounds); the previous round's
30 privacy probe suites give the same results; the handicap sweep over
62 golfers draws 0 crossed labels in the 31 shared charts and the same 4
(two synthetic zig-zag seasons) in the 58 app ones, with no "Low" shared.
In Chromium on the production build at 375x667 and 390x844, "my Dogleg
handicap" fits next to its number and "HANDICAP" on the end card and the
1080x1920 poster, and the new golfer's app film marks both the handicap
part and the end card "Different in your video".

**Feedback round 1 and the "Daylight" look (built 2026-12-03, live since 2026-12-04 as PR #27):**
what changed, the fixes from its review, the founder steps and the final
checks are in
[their own section](#year-film-founder-feedback-round-1-and-the-daylight-look-built-2026-12-03-live-since-2026-12-04).
The known limits below cover both.

**Known limits**
- The share-safe rule (2026-12-04,
  [above](#the-share-safe-rule-founder-decision-2026-12-04)) holds a
  private round's own card fixed: its score, par, holes and hole scores.
  The stats engine fills a round's hole pars and par from its course when
  it is saved, so a private round entered at a course with other pars has
  another card, and its own numbers in the shared film (its birdies and
  pars, so the year's birdie count) are that card's. A private round's day
  within its month, or another course with the same par on every hole
  (an 18-hole course or a nine-hole course played twice, whatever its
  rating, slope, stroke indexes or hole lengths), changes nothing shared
  but the handicap (below).
- A year of more than 150 rounds shares the lite film made from its v1
  numbers, and the lite film's share (also what a golfer gets when
  `get_year_wrap` fails) has no best round, birdies or pars part or cell,
  no courses part, map or best-ball card: only the rounds by month, the
  totals and the handicap. v1's best round (the lowest counting 18) and
  hole counts (cards of 18 pars only) each move with a private round's
  course. A year whose clubs (or courses) with public rounds plus private
  rounds are more than 40 shares no course tiles, map or states line (or
  no hole of the year's stroke index), though the end card still counts
  the clubs: `get_year_wrap` picks those lists counting private rounds.
  That is not only a year of many courses: 3 courses and 38 private
  rounds are 41. The golfer's own film is as before. (A `get_year_recap`
  that read a nine-hole course's card twice, as `get_year_wrap` does,
  would let the lite film count birdies again; an SQL change the founder
  would paste, not made.)
- The handicap index counts the last 20 rated rounds, so when 20 or more
  rated rounds follow a private one before a later month ends, that
  month's shared point (and, with more than 20 in one month, the year's
  end index) can depend on the private round's exact day. Values only (no
  dot count, order or date), and the index on the golfer's profile
  behaves the same way; the handicap is the share-safe rule's one
  exception (the founder, 2026-12-04).
- The same class for beginners: while a golfer has fewer than 3 rated
  18s, `dogleg_index_as_of` pairs nines in date order, so a beginner's
  index (shared as "My Dogleg handicap: X") can depend on a private
  nine's day (five public nines in February and a private 40 on Feb 5
  give 10.3; the same 40 on Feb 23 gives 12.1). A value only, which a
  viewer could work out only from every nine's differential; it mostly
  touches the nine-hole beginners the landing brings in. The handicap is
  the share-safe rule's exception.
- The pictures (the stand-in used when the film's poster can't be drawn
  and as the v1 story's picture whenever the film fails, and the simpler
  version's own picture on a phone that can't play the film) follow the
  share-safe rule since 2026-12-04: no WEEK STREAK, BADGES or BEST DOGLEG
  SCORE tile, and a course count, the best round (its to-par only when
  it isn't private) and the birdies only from the year's rounds, so a
  picture made without them (before the film's data is built, the lite
  film, a year of more than 150 rounds) shows rounds, holes, strokes, the
  handicap and reactions only. Since `2bebcc4` (live 2026-12-04, approved
  by the founder), Privacy 3.6 names all of these (a new index's "built
  from N rounds", how many public courses are abroad, eagles and holes in
  one, the simpler version after the film fails, a hole in one named as
  one) and no longer lists a Dogleg Score, badges, weeks in a row or every
  course; see the share-safe rule's section.
- The shared best round can be another round than the golfer's own
  film's. The shared film reads no round's records flag (a private
  round's moves with its course; a public hole-by-hole round's with the
  index on its day, which counts private rounds: round 2 of the rule's
  review). It reads only each 18's own score and par (`mayCount`: 45 to
  160 strokes, no more than 10 under its par). So an 18 that doesn't
  count at its course (10 or more under a rating well below its par, or
  a differential over 150, which needs a course of slope about 79 or
  less, or, with hole scores, no index yet on its day) can still be the
  shared best round (a private one with its score only, a public one with
  its course, date and card), and an 18 more
  than 10 under its par that did count (at a course rated well under
  par) is never the shared best round while another 18 stands. In a
  year where no 18 stands, the shared film shows the lowest of all the
  18s, so a nine typed in as an 18 (a 40) can then be the shared best
  round. Whenever the two differ, the app film marks its best round part
  "Different in your video". The handicap's "built from N rounds"
  (a first index's) counts the year's rated rounds, which a private
  round's course decides: it is part of the handicap, the rule's
  exception.
- The Feed banner ("Your 2026 film is ready") asks again only when it
  mounts: after a new golfer's first saved rounds it shows on the next
  reload, or when the Feed switches from its empty view to its list, not
  on in-app navigation alone. Golfers with no rounds in the year ask
  `get_year_recap` again on every mount (cheap).
- The shared handicap chart is coarser than the golfer's own (one point a
  month against one per rated day), so a dip and recovery inside one
  month doesn't show in the video, and it has no "Low" (the lowest
  month's end isn't the season low); the golfer's own film keeps its Low,
  and its chip says "Different in your video" only when the shared beat
  states something else (kind, number, line, start or end, months). A
  golfer with no index on 1 January (new this year) shares "My Dogleg
  handicap: X", without the chart their own film shows.
- A phone turned on its side in a browser (the installed app asks for
  portrait in `manifest.json`): the film keeps 9:16 and is scaled to the
  height between its bars, a 234 x 416 px box in the middle of the screen
  at 844x390, so its smallest text is about 8.4 px there (8.0 px at
  667x375, 6.5 px at 568x320). Upright it is 13 px or more on a screen
  at least 360 px wide and 553 px tall (about 11.6 px at 320 wide, from
  502 px tall); the film's stage is the whole tab, so a shorter browser
  tab scales it to its height: about 11.9 px at 360x512, 11.0 at 360x480
  and 10.4 at 320x460 (corrected in round 7: the docs said 13 px or more
  upright from 360 px wide, whatever the height).
  Nothing is cut off or under the bars. The tap-through cards, their last
  card and the film's end screen use the width (two columns).
- A tap-through card taller than its box (short screens and browser tabs)
  is drawn smaller to fit (rounds 6 and 7), laid out as always, so a
  scaled card is narrower than the box. In the sweep the test seasons and
  the founder's year go down to 0.77 of their size upright (320x440) and
  0.80 on its side (568x280; the test seasons' crew card, the same in
  five of the six, 0.71 at 560x280), their
  smallest words about 8.5 to 9 px; a busier Highlights card (an eagle,
  four birdies in a round, 120 pars, three badges) to 0.72 upright and
  0.62 on its side (560 to 640x280; about 7.4 px); and the harness's
  busiest variant to 0.69 upright, while on its side its Highlights card
  scrolls at 560 and 568 wide from 280 to about 300 px tall. Below 0.6, less
  4 px of the card's height, a card scrolls, with a "Scroll for more"
  sign in a row of its own under the box; the test seasons and the
  founder's year meet it only below the swept sizes (568x212 and
  568x232, about an iPhone SE of the first generation on its side in
  Safari).
- **No iPhone yet.** Encode speed on a phone, the share sheet with an MP4,
  press-and-hold save and the installed app are only tested in Chromium.
  That is the founder's post-launch check; the kill switch is the answer
  if the video misbehaves.
- The welcome screen's wait through the first film lives in memory: if
  the film page itself is reloaded, the welcome screen shows first (as
  for `/recap` opened any other way).
- A Google sign-up from the landing comes back to the home address and
  the app then opens the saved page, "Add rounds you played in 2026" (the
  username comes first there). In a real browser the profile is usually
  still loading at that moment, so there is no welcome screen first;
  only if the profile has already loaded can the welcome screen show
  before the page (the trip then continues after it). A rare timing case;
  email sign-ups go straight to the page.
- The preview and the landing both judge the season on New York's
  calendar (the landing falls back to the phone's date only when the
  browser has no time-zone data). Our edge keeps a `/j/.../r` preview page
  for a day, or for an hour when the season starts or ends within the next
  24 hours (`s-maxage`), so the edge's copy never outlives the season by
  more than an hour. Chat apps keep their own copies as long as they like
  (a message already sent keeps the preview it was sent with), so an old
  preview can show there for longer; nothing we serve can change that.
- `tenure.joined_on` is the UTC sign-up date, so "My first season" can be
  off by a day around New Year.
- A club's name is left out of a view where its only room is over a line
  to or from its own pin (so that line reaches the pin), beside another
  club's pin, or on another club's row (the map's five name rules, fifth
  review; since the seventh, a pin whose centre is off the name's rows and
  whose dot only reaches into them is "on its row" only within 16 u
  across). That can be a club the end line names, or both: in the
  40-round test season the app's end line reads "Farthest from (home):
  (club), 1,835 miles" and that club's pin, at the end of two lines, has
  no name (a named pin sits 12 u from it), and the shared film's reads
  "Farthest apart: (club) and (club), 2,207 miles" with neither named on
  the map (before the fourth review both sat on tags over their lines'
  ends). Under the end line no other club's name sits on such a pin's
  spot or over or under it (seventh review): in that season's app film
  with private rounds, the neighbour's name under it gives way as the end
  line comes in; in the others it now sits left of its own pin, on its
  own row. The shared film's "Farthest apart" counts the clubs on the most
  played club's spot of the whole map as that club, so it can be a few
  miles short of the farthest pair of clubs (on the founder's film 5
  miles: another club in their home area lies a little farther out). The
  most played club is named on the whole map except where no place next to
  its pin exists, and while a stop's ring is on a club on its spot (that
  spot then wears the stop's club's name, or none: in the test season its
  name gives way for about 0.65 s at one stop, and comes back as the ring
  goes; the name going is out before the one coming fades in). While a
  ring has no name, another club's name over or under it gives way too
  (sixth review; on the founder's film at one stop: the close-up's second
  stop, when two of its three clubs then have no name for 0.85 s; the
  last stop's club has a name of its own since the seventh review),
  except the most played club's on the whole map (in 2 of 727 maps drawn,
  one synthetic season, its name stays 24 u under a bare ring). In a
  close-up, too, a club can go unnamed (on the founder's film, one club
  of three in one close-up). The caption names a club while its stop is
  on, and the last stop's caption stays up to the end of the map; its
  ring fades as the replay ends, and on the whole map the names it hid
  come back then (a close-up the camera leaves keeps them hidden).
- A regional map shows at least 0.25° around the courses (the spec said
  0.6°), so a one-metro year fills the frame; the camera's close-ups of a
  group of nearby courses go in to 0.1° either way (about 7 miles;
  `mapTour.js` `ZOOM_MIN_HALF_SPAN`).
- The service worker precaches about 180 kB gzip more than loop 2 alone
  (the Mediabunny encoder chunk, about 59 kB, the `/recap` chunk, about 66
  kB, a shim, the Outfit font (14 kB) and the dog (25 kB); 37 entries,
  about 717 kB in all with default gzip, measured on the Daylight build
  of the seventh review's fixes; the live build: 36 entries, 687 kB). Left
  as is: leaving the encoder out of the precache would save most of it,
  and the export already falls back to the poster.
- Inside Instagram's and Facebook's in-app browsers, "Continue with
  Google" is hidden on every invite link (`/join/u`, `/j/u/c`, `/j/u/x`,
  `/j/u/r`), not only on the film's landing, because Google refuses
  sign-in in those browsers; those visitors sign up with email. Worth a
  line in the ads heads-up. (The sign-up screen fixes of 2026-12-07 go
  further: on the sign-up / sign-in screen it is hidden in those browsers
  whichever page the golfer came from, not only from invite links, claim
  links and year films. See the entry at the top of this document, which
  also carries their status.)

## Claim your round v1 (2026-12-02, merged as PRs #23 and #24, live)

Built from [growth_plan.md](growth_plan.md) section 6 (section 6.11 lists
where the build differs from the spec). Merged (PR #23, then #24 "Played
with: adding someone saves at once") and live. This section was written
while it was being built: its "not merged" founder steps are history.

**What it does.** Mike types "Jake" and "Dave" in "Who'd you play with?"
and sends one link to his group chat (or each friend their own link),
shared as the link alone. Jake opens `www.dogleg.io/c/<link>`, taps his
name, types his score and taps "Claim my round"; signs up or in if he
needs to; then Add Round opens filled in with Mike's course, tees, date
and Jake's score. Nothing posts until Jake taps Save Round. Mike hears
once, through the existing "jake logged their score from your round: 91".
A claim itself notifies nobody. Dave can tap "Remove my name" without an
account. Mike sees each name's state (Not opened, Opened, Claimed by
@jake, taken off) and whether the group link was opened. Also built:
- "👥 Tag your group" in your own round card's menu, to tag (and get
  links for) a round you posted earlier;
- **Profile → Notifications:** switches for Reactions, Comments, Replies
  and mentions, New followers, Playing partners, Friends' rounds and Mute
  all, enforced by the database for every kind of notification;
- the link preview in chat apps ("mike logged your round at Rancho Park"),
  never with a score;
- partner notifications ("played with you", "logged their score") now go
  out only for a round played in the last 7 days and posted within 7 days
  of playing it;
- the counts-only weekly scoreboard, `database/scoreboard/claims.sql`
  (growth plan section 4).

**Until the SQL is pasted the app behaves exactly as today** (the picker
still shows "Send Jake this round"; no Tag your group, no Notifications
section; a sign-up sends the same details as today). The only difference
is invisible: a few "Failed to load resource" 404s in the browser console
while the app checks whether the claim functions exist. Also waiting for
the SQL: a reaction or comment tapped on a shared round before an email
sign-up will survive confirming the email in another browser (kept in the
sign-up details; the app always asks before sending it). The app adds it
to the sign-up details only once `claim_links.sql` is in, so it goes live
with the claim links and the privacy wording.

**Founder steps to go live** (details, checks and rollback:
[database/README.md](../database/README.md), "Claim your round"):
1. Done: the founder approved this Privacy Policy wording on Dec 2, 2026
   (`PrivacyPolicy.js` now says so where it used to say FOUNDER APPROVAL
   NEEDED): the "Names your playing partners type." paragraph
   (growth plan 6.7, plus "and the usernames of golfers who already
   claimed theirs", since the group page shows them, and two sentences on
   what is kept after "Remove my name" and on the poster seeing whether
   each link was opened, plus what happens when a claimer is taken off),
   the claim sentence under "Invites" in section 1, the Notifications
   sentence in section 4 and the browser storage and sign-up details
   sentences in section 6 (live since the merge, ahead of the SQL; paste
   the SQL soon, step 4).
2. Supabase → Authentication → URL Configuration → Redirect URLs: allow
   `https://www.dogleg.io/c/**`.
3. Merge the app.
4. Paste, in this order, each whole file: `social_growth.sql`,
   `weekly_card.sql`, `growth_tracking.sql` (all three changed), then
   `claim_links.sql` (new). The last report line must be `claims | ok`.
5. A test claim with a second account, then the checks by hand on an
   iPhone and an Android phone (iMessage and WhatsApp previews, email
   confirmation in the Gmail app, sign-up inside Instagram's browser).
   **Go-live blocker:** a claim link tapped inside WhatsApp must open the
   app, not the preview page. If it opens the preview page, switch claims
   off with the kill switch below until `vercel.json` is fixed.

**The three founder choices** (built with the recommended defaults; each
is one line in the SQL editor, no re-paste, no app change):
- Mutual follow when a friend claims: **yes**. To turn it off:
  `update public.app_settings set value = jsonb_set(value, '{mutual_follow}', 'false') where key = 'claims';`
  Worth knowing when deciding: anyone holding the group link can claim a
  typed name, and with mutual follow on the poster then follows them
  (which also lets them tag the poster). The poster sees "Claimed by
  @username" and can take them off (and type the name again in the same
  save). They then can't claim on that round again, and the follow their
  claim made for the poster is taken back (unless they are still on
  another of his rounds), so they can't tag him any more either.
- Claims count on Weekly Card hole 6 (Bring a Friend): **no**. To count
  them: `update public.app_settings set value = jsonb_set(value, '{count_on_weekly_card}', 'true') where key = 'claims';`
- Previews and the claim page show the poster's **username**. For first
  names: `update public.app_settings set value = jsonb_set(value, '{poster_name}', '"first_name"') where key = 'claims';`
- Kill switch (every link "unavailable", nothing deleted):
  `update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'claims';`

**Known limits** (say so to the founder):
- The 7-day rule also covers a claim: a friend who claims and posts more
  than 7 days after the round (links work for 30 days) links quietly, and
  the poster isn't told.
- Google Analytics sees `/c/<link>` page addresses (the Google tag setup
  was left alone because of the ads rules). Vercel Analytics and the
  first-visit record keep only `/c`. The claimer's score is in no
  address (it travels in the page's history state).
- Anyone holding a group link can claim any typed name, or take every
  typed name off, without limit beyond 5 claims a day per golfer (a
  claim taken off again still counts for 24 hours after it was taken
  off). If the poster takes a wrong claimer off, the follow back the claim
  made for him goes too, unless they are still on another of his rounds. The
  scoreboard's guardrail rows are the check. The poster's chip says
  "Dave's name was removed from this round" (not that the friend did it),
  and a taken-off name can't be typed on that round again. The group link
  can't be changed for a new one, and the poster can't put a removed name
  back.
- In WhatsApp's own browser, a claim link may open the preview page
  instead of the app if WhatsApp says "WhatsApp" in its browser's name
  (the preview rule in `vercel.json` matches it). `/rounds/` and
  `/join/` links already work that way. Check on real phones.
- `claim_signup_claim` removes the claim from the sign-up details itself
  if Supabase lets the database do that; if not, it carries on (the app
  removes it too). Only production can tell.
- An "already on Dogleg" golfer with an old username that doesn't follow
  today's username rules (3-20 letters, digits or _) can't be shown on a
  claim page; the app's username screen has always enforced the rule.

**Checks run on the branch:** the full SQL suite in all 12 column-type
variants (71 of 71 files in each, including seven new claim test files and
the new scoreboard test); a real end-to-end of the claim flow in the
local test database, with the app's own code reading those exact replies;
Jest (122 suites, 1,840 tests), ESLint (no errors), the production build,
and the link-preview tests (60). After the review fixes the README's
rollback block was run again on a scratch copy (the columns go, partner
saves still work, `claim_links.sql` pastes again cleanly). After the
second review: taking a wrong claimer off now sticks (new
`test_claim_70_taken_off.sql`), the sign-up details never carry a claim
older than a day, Profile → Notifications no longer flashes before the
SQL is in, and the first download is about 5 kB smaller again ("Tag your
group" and Notifications load only when shown). After the third review
(all three reviewers: ship): taking a claimer off (or the claimer taking
themselves off) also takes back the follow the claim made for the poster,
a claim taken off still counts toward 5 a day, the claimer's score moved
out of the Add Round address into the page's history state, a new
claimer's "Add your recent rounds" no longer opens the welcome screens,
opening your own link signed out no longer shows "expired", and two sign-in
screen lines were fixed.

## Baseline (2026-11-30, from `database/scoreboard/baseline.sql`)

Google Ads started about 2026-11-22. Compare later runs with this one.

- **Accounts:** 99 in total.
  - 87 have confirmed their email; 12 haven't.
  - 91 have a username; 8 don't.
  - 16 have ever posted a round, with 130 rounds posted in all.
- **Sign-ups:** none from 2026-09-01 through the week of 2026-11-16.
  - Week of 2026-11-23 (the first week of ads): 13 sign-ups. 5 of them
    (38%) posted a round within 7 days, and that count is still rising.
  - Week of 2026-11-30, so far: 1.
- **Active golfers** (posted, reacted or commented):
  - 0-1 a week through mid-November.
  - Week of 2026-11-23: 6 (5 posted a round, 1 reacted, 1 commented).
- **Where golfers played (last 60 days):** FL 8 rounds, AZ 8, TX 7, NV 3,
  CA 2, AL 1. These match the ad states.
- **Invites and sign-up sources:** none recorded yet. Recording started on
  2026-11-30, when `growth_tracking.sql` went in.
- **Weekly Card:** 4 cards stored for 1 golfer; 2 golfers have opened it.

## Social growth release (2026-11-29, on a branch)

Built on `claude/sleepy-carson-xx3ek6`, not yet on `master`. To go live:
merge the app first, then paste `database/feed_algorithm.sql`,
`database/social_growth.sql` and, last, `database/weekly_card.sql` (order,
checks and rollback: [database/README.md](../database/README.md), "The
social growth release" and "The Weekly Card"). The new app hides every new
section until its SQL exists, so a skipped file shows no error: that
feature just never appears.

- **Newsletter opt-in:** the unticked box at email sign-up and now at Google
  sign-up (username screen), a switch on Profile, the choice stored privately
  in `email_preferences` with consent time and source, and Admin → Growth →
  Download CSV for an email tool, plus a Download opt-outs CSV to upload
  there as unsubscribes before each send (a fresh import never removes
  anyone who switched it off in the app).
- **Welcome screen for new accounts:** follow suggestions (the inviter's
  circle, the admin's "Dogleg picks", golfers near me, popular and active
  golfers; the best 8 ticked), search for friends, Invite, then "Post my
  first round". Feeds of golfers following fewer than 5 people are
  backfilled with recent community rounds; the empty feed shows golfers to
  follow.
- **Invites:** joining from a link follows the inviter, the inviter
  gets "joined from your invite", profiles show how many golfers someone
  brought in.
- **Notifications:** milestones to followers, rounds to mutual follows,
  @mentions, "also commented", partner tags, "joined from your invite"; the
  bell renders every type and offers "return the favor" reactions.
- **Posting and photos:** add a photo or caption after posting (card menu,
  photo tile, post-round screen), bigger photo button in score entry.
- **Comments:** Reply, @mention links, "Be the first to tell @mike...".
  The one-tap comment chips were removed (November 2026): comments are
  always typed by the golfer.
- **"Who'd you play with?"** partner tags, with a prefilled "Log your
  score" for the partner and linked rounds (or "Link my 88" when they
  already posted that game).
- **The Dogleg Cup** (weekly friends board by Dogleg Score), a **Getting
  started** checklist, **shared-round intents** (react or comment signed
  out, sent after sign-up; any sign-in that didn't start from that round is
  asked first), **Copy for group chat**, and **Your 2026 on Dogleg** at
  `/recap`.
- **The Weekly Card** (`weekly_card.sql`, design in
  [weekly_card.md](weekly_card.md)): a six-hole social scorecard every
  Monday (post a round, cheer friends, get answered, welcome a new golfer,
  play with a Dogleg friend, bring a friend in), scored like golf with no
  bogeys. A ⛳ chip in the top bar that opens a "This week" sheet (the card
  and the Dogleg Cup), a "This week" card after the 4th round on the Feed,
  a red or gold avatar ring after a
  week 4 or 6 under, the Card Book on profiles, and the Monday reveal with a
  share card. Kill switch, tuning and rollback:
  [database/README.md](../database/README.md), "The Weekly Card".
- **Privacy Policy** updated (newsletter switch and email service, invites,
  location for nearby golfers).
- **Where golfers come from** (2026-11-30, `database/growth_tracking.sql`,
  paste it after `social_growth.sql`): every invite link says where it was
  shared from (`?ch=`, or the short `www.dogleg.io/j/<username>/r` printed
  on the year-in-review image), round share links name the sharer
  (`?via=`) so a sign-up from a shared round follows and credits them,
  invites survive confirming the email in another browser, and each new
  golfer's first visit (campaign tags, ad click yes/no, referring site,
  landing page, friend tags; friend tags only in the EEA/UK/CH or with
  analytics off) is stored once in the private `signup_attribution` table.
  Invite buttons on the share and post-round screens, links on
  `www.dogleg.io`, and a first-round Google Ads conversion waiting for its
  label. The Privacy Policy covers it; the founder approves that wording
  before it goes live. Details: [ai_context.md](ai_context.md), "Where
  golfers come from".
- **Handicap calculator and "Add your recent rounds"** (2026-11-30, built,
  ships after the founder approves the Privacy Policy wording; growth plan):
  - `www.dogleg.io/handicap`, signed out (the Google Ads landing page for
    "handicap calculator" searches): pick course and tees, type 3-5 recent
    rounds (up to 20), and get "Your handicap estimate: 14.2", labelled
    "WHS-style estimate, not an official Handicap Index", with each round's
    differential. `database/handicap_page.sql` (new) works it out with the
    stats engine's own functions and saves nothing; the SQL tests prove it
    equals the index the app shows after saving the same rounds. "Save these
    and keep it automatic" carries the rounds through sign-up (browser and
    sign-up details; each round leaves both once saved or handed to Add
    Round, and the sign-up details' copy goes after 30 days).
  - "Add your recent rounds" (`/recent-rounds`): rounds from the last 12
    months played 9 or more days ago, saved as total-only rounds when the
    golfer taps Save; shows the new handicap index. A calculator round from
    the last 8 days is listed apart with "Post with Add Round" (Add Round
    opens with it filled in and it posts like any new round); one already
    in the account is left out. Offered on the welcome screen from December
    to February (always, and first, with calculator rounds) and on the
    Stats tab while there is no handicap. (The part about the last 8 days
    is changed by "One Save after sign-up": see the top of this page.)
  - Weekly Card fix: rounds entered after the fact (played more than 7 days
    before posting, the notifications' rule) never take a new golfer's
    Welcome Committee places; the first real round still does, and (in the
    golfer's first 30 days) still gets the "posted their first round" note
    to followers (`social_growth.sql` and `weekly_card.sql`, December
    versions).
  - `handicap_page.sql` also adds an index on `tees.course_id` (none
    existed), so the public functions read only the tees they need.
  - To go live: paste `social_growth.sql`, `weekly_card.sql`,
    `growth_tracking.sql`, then `handicap_page.sql`
    ([database/README.md](../database/README.md), "The handicap
    calculator"). Until `handicap_page.sql` is in, /handicap says "coming
    soon" and "Add your recent rounds" stays hidden. Tell the ads session
    about /handicap before it ships. The founder confirmed a live estimate
    on 2026-11-30; the homepage footer then got a "Handicap calculator" link.

The ranked list of what to build next is in
[feature_ideas.md](feature_ideas.md).

## Shipped

This list was checked against the code on 2026-11-20. How it works is in
[ai_context.md](ai_context.md).

### Accounts
- Email/password and Google sign-in (Supabase Auth), and password reset. An
  expired or used reset link now offers a new one.
- New Google users pick a username before using the app.
- After signing in you go back to the page you started from, including
  shared round links and Google sign-in.
- Switching tabs on a phone doesn't log you out. The session is refreshed
  only when it's about to expire.

### Posting rounds
- Course search across 22,000+ US courses by name, by location
  (city/state/zip) or nearby (within 15 miles).
- Score entry:
  - Quick Score with an 18/9-holes switch and front/back nine, or hole by
    hole with optional putts.
  - The tee you used last at that course is picked for you.
  - Photo and caption.
- Score limits are checked in the browser and again in the database.
  Saving is retry-safe, so a lost reply never posts a round twice.
- Photos are re-encoded to JPEG before upload, which removes GPS and other
  EXIF data. If an upload fails, you can try again or post without the photo.
- After posting, a summary shows the Dogleg Score, strokes vs your usual,
  badges, handicap progress, and Share / View round buttons.
- My Rounds. You can delete your own round, and that also removes its photo.

### Stats (shipped July 5–6, 2026)
- Automatic WHS-style handicap index: best 8 of the last 20 differentials.
  Nine-hole rounds count through the WHS 2024 expected-score method, and
  pairs of nines can bootstrap a first index.
- Dogleg Score (0.0–10.0) and achievement badges on every round card.
- A Stats tab (the fourth tab) with trends, splits, putting and most-played
  courses.
- Course pages with a leaderboard at `/courses/:courseId`.
- The brand flipped to "The Strava for golf" on the landing page, title,
  meta tags and manifest. Background:
  [stats_pivot_plan.md](stats_pivot_plan.md).

### Social
- The feed is chronological. An admin sets one mode for everyone
  (following, mixed or discover), and discovery rounds show why they appear.
- Follow and unfollow, follower/following lists, user search.
- Emoji reactions (8 types) and comments (up to 280 characters; you can
  delete your own).
- In-app notifications for comments, reactions and follows:
  - a bell with a red dot, the last 30 days, and follow-back buttons;
  - the app checks every 30 seconds;
  - database triggers create them, with duplicates removed since July 2026.
- Profiles: edit your own (avatar, bio, manual handicap), and view other
  golfers' profiles.
- Round pages with short links (`/rounds/ABC123`) and a share sheet with a
  share-card image. Since November 2026, shared links open for signed-out
  visitors and give a proper link preview.

### Admin (for accounts with `profiles.is_admin`)
- `/admin`: overview.
- `/admin/analytics`: growth, activity, engagement, top rounds and emoji
  breakdown. Its RPCs live only in production.
- `/admin/stats-engine`: engine health, a per-user "why no handicap?"
  diagnostic, retention cohorts.
- `/admin/feed-algorithm`: feed mode and page size, saved in `app_settings`.
- `/admin/moderation`: users, rounds and comments. You can hide a round or
  comment, remove all of a user's content, and ban or unban a user.

### Infrastructure
- Analytics: Google Analytics with Consent Mode v2 and an on/off switch on
  the Privacy page, plus Vercel Web Analytics.
- Errors: an error boundary with Reload / Go home, and optional Sentry (when
  `REACT_APP_SENTRY_DSN` is set).
- Unit tests, link-preview function tests, a local Postgres harness for the
  SQL, and GitHub Actions CI on every push.

## November 2026 hardening pass (2026-11-20)

These come from the branch's commit messages (`git log 76adfc1..`):

- **Test harness:** a local Postgres harness for `database/*.sql`, with
  Supabase's roles, `auth.uid()` and default grants. It applies every file
  twice.
- **App shell:**
  - One shell for every signed-in page, with the tabs in the URL, so Back,
    refresh and links behave.
  - Safer auth flows: you return to the page you started from, password
    reset checks for real errors, and the username gate covers every page.
  - Code splitting cut the main bundle from 321 kB to 155 kB (gzipped).
  - An error boundary, plus optional Sentry.
  - `isAdmin(profile)` reads `profiles.is_admin`, the hard-coded admin
    email is gone, and Ban/Unban works again in moderation.
- **Public round page and link previews:**
  - Shared links work signed out, read-only, through `get_public_round`.
  - The share text is honest: "I shot" only for your own round.
    (Replaced Dec 2026: Share Image now sends the picture and the link
    only, no words.)
  - A Vercel function serves Open Graph tags to preview bots.
- **Lists:** the Feed, My Rounds and profiles no longer fetch a page twice
  or skip one. A failed load shows Retry. Other people's private rounds
  are hidden on profiles.
- **Stats engine:**
  - Stats can't be forged: the insert trigger ignores client-sent stats and
    reads ratings and pars from the database.
  - `holes_declared` (9/18), and score limits (SQLSTATE `23514`).
  - Posting an older round, deleting, hiding or editing one re-scores the
    golfer's later rounds.
  - Faster: a normal post went from 479 ms to about 40 ms for a 300-round
    golfer on the harness.
  - `stats_layer.sql` is now safe to re-run and never rewrites history. The
    full recompute moved to `stats_backfill.sql`, and
    `repair_nine_hole_totals.sql` fixes nine-hole rounds that were scored as
    18 holes.
- **Score entry:** the 9/18 switch, the limits, retry-safe saves, photo
  re-encoding that strips EXIF/GPS, "Try again / Post without photo", and
  the post-round summary instead of an alert.
- **Images:** icons and logos at their real sizes. Before, a first-time
  visitor downloaded about 7 MB of 2048 px originals. Added a maskable
  icon, an Apple touch icon and a link-preview image.
- **Privacy:** Google Analytics Consent Mode v2 with the Privacy-page
  switch. The Privacy Policy and Terms were rewritten to describe only what
  exists.
- **Security SQL** (`security_hardening.sql`):
  - Closes the hole that let any user make themselves an admin, lift a ban
    or set their own handicap index.
  - Computed round columns are server-only.
  - Policies for own rows only, no posting while banned, and hiding private
    or banned users' rounds.
  - `get_public_round`.
  - Keeps the production stopgap trigger as a second lock.
- **Tests and CI:** real unit tests for the helpers that PRs #3–#6 kept
  fixing, and `.github/workflows/ci.yml`.
- **Clean-up:** removed `analyticsService.js` (never imported),
  `store.js`, `reportWebVitals.js` and template files, and uninstalled
  zustand, web-vitals, react-icons and html2canvas.

## Corrections to earlier versions of these docs

- **"Soft delete pattern with is_deleted flags (never hard delete)":**
  wrong. A user's own rounds and comments are hard-deleted
  (`roundsService.deleteRound` and `deleteComment`). Only moderators hide
  content with `is_deleted`.
- **"Session tracking and page view analytics" (admin analytics):** never
  shipped. `analyticsService.js` was never imported and is now deleted.
  Analytics is Google Analytics (Consent Mode v2) plus Vercel Web Analytics.
- **"Moderation actions logged for audit trail":** unverified. Nothing in git
  writes `moderation_log`, and the moderation RPCs live only in production.
- **"Smart blended feed, 70% following / 30% discovery, 0.6·recency + ...":**
  out of date. The live feed is chronological
  (`get_feed_chronological_mixed`), and the scored blend is legacy and
  unused. The admin discovery-ratio slider has no effect.
- **Feed settings "stored in localStorage":** they're global, in
  `app_settings`. localStorage is only a fallback copy.
- **Admin "restricted by email":** admin is `profiles.is_admin`, and the
  hard-coded email was removed.
- **"Auth not yet implemented", "works offline", "offline-first":** auth is
  live. The app is not offline-first: only the installed iPhone app has a
  service worker (since December 2026), and it only keeps a copy of the
  app's own code so the app can open with a slow or missing connection.
  Data still needs the network.
- **"Rounds can be public or private", "users control who can follow
  them":** the database hides private rounds, but the app has no control to
  make a round private. There are no follow approvals.
- **"De-emphasize the Strava angle":** superseded in July 2026. Dogleg is
  stats-first.
- **Older tech claims:**
  - Vite, Zustand: wrong. The app uses Create React App and has no state
    library. Workbox is used only for the installed iPhone app's small
    service worker (December 2026), through Create React App's build.
  - "3-tab navigation": there are 4 tabs.
  - The reactions column is called `reaction_type`, not `emoji`.
  - Photos are re-encoded to at most 1 MB, not "target 4.9 MB".
  - `database/schema.sql`, `schema-social.sql`, `admin/index.html` and
    `npm run import` don't exist.

## Known gaps

- **The production base schema is not in git:** the tables, most policies
  and about 19 RPCs. How to pull it is in
  [database/README.md](../database/README.md) ("Put the real production
  schema in git").
- **Production-only checks still to do by hand** (database/README.md, "Still
  to check by hand in production"):
  - whether `get_my_rounds_with_everything` is `SECURITY DEFINER`;
  - that each admin analytics RPC checks `is_admin()`;
  - the storage bucket policies (SECURITY-9): fixed by
    `database/storage_policies.sql`, applied on 2026-12-04 (self-test 22
    checks ok, check file PASS, upload limits 5 MB / 1 MB set). Still to
    do: the app check with the file counts, deleting the 28 unused files,
    and checking anonymous sign-ins and S3 keys. Hiding a round in the
    admin tools doesn't remove its
    photo (database/README.md, "Taking down a reported photo").
- **Moderation:** whether there's an audit trail is unknown (see above).
  Banned users' comments still show inside the signed-in app; "Delete All
  Content" removes them.
- **No in-app control** to make a round private.
- **Feed:** the discovery-ratio slider does nothing, and the popular
  threshold isn't saved (see the header of `database/feed_algorithm.sql`).
- **Notifications** are in-app only (no push, no email), and nothing works
  offline. Push is the top "needs keys" item in feature_ideas.md.
- **Partner tags by name** (friends not on Dogleg) stay names after the
  friend joins; claim links are on the roadmap.
- **Production-only checks for the social release:** the "update own rounds"
  policy (adding a photo or caption after posting) (database/README.md,
  "Things only production can answer"). The round-photos storage rule allows
  any name in the golfer's own folder (read on 2026-12-04, and kept by
  `storage_policies.sql`).
- **No in-app account deletion.** The Privacy Policy describes the manual
  request.
- **Google Ads:** the Search account still needs its stats-first restructure
  (the checklist at the top of [google_ads.md](google_ads.md)).

## Next steps

0. Ship the social growth release: merge the app, then paste
   `feed_algorithm.sql`, `social_growth.sql` and `weekly_card.sql` (in that
   order), then pick 5-10 "Dogleg picks" in Admin → Growth.
   0a. The handicap calculator: approve its Privacy Policy wording, tell the
   ads session, then paste the four files in the order database/README.md
   gives ("The handicap calculator") and do its checks.
   0b. Claim your round v1 is merged and live ([Claim your round
   v1](#claim-your-round-v1-2026-12-02-merged-as-prs-23-and-24-live));
   run `database/scoreboard/claims.sql` weekly.
   0c. Loop 2 and the share picture (PR #25): merged and live, SQL
   applied 2026-12-03; left for the founder: the `{{ .Token }}` line in the
   Confirm signup email and a second-account test. History: [Loop
   2 and the share picture](#loop-2-and-the-share-picture-2026-12-02-live-since-2026-12-03) (privacy
   wording, merge, the `{{ .Token }}` line in the Confirm signup email
   straight after, then `claim_links.sql` again and `first_round_notes.sql`
   (never before the merge), a second-account test).

1. Run the November SQL in production and do its checks
   ([database/README.md](../database/README.md)), then merge this branch to
   `master`.
2. Put the production schema in git, then do the production-only checks
   above.
3. Restructure the Google Ads Search account
   ([google_ads.md](google_ads.md)).
4. Feed upgrades that `database/feed_algorithm.sql` lists as approved but not
   built: adaptive per-user discovery backfill, and stat-aware discovery
   ranking.
