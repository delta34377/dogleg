# The Weekly Card: design spec
Written 2026-11-29 from a design panel: four competing designs (a golf-style weekly card, clubhouse member status, crew goals, weekly quests with pins), scored by three judges (growth, trust and safety, engineering), then merged. This is the spec the build follows.

## What it is

Every Monday each golfer gets a blank six-hole social scorecard. The holes are: post a round, cheer friends' rounds, get answered, welcome a new golfer, play with a Dogleg friend, and bring a friend in. It's scored like golf with no bogeys, so a hole you skip just stays blank. Eagles are only on the three holes you play with someone else, so the best cards always need real friends. Finish 4 under par and your avatar wears a thin red ring on every round card all next week; 6 under is "Lights out" and the ring turns gold. Every signed card also fills a Card Book on your profile, with a monthly bag tag, a card PR and a season title (Regular, Club Captain, Clubhouse Legend). Your golf score never counts, so a 25-handicap earns exactly what a scratch golfer earns. The card lives in a small "⛳ −2" chip in the top bar on every page, which opens a "This week" sheet with the whole card and the Dogleg Cup, plus one compact "This week" card inside the Feed after the 4th round. The Feed itself starts with rounds. Monday is results day for both the card and the Cup.

## Rules

THE WEEK
- A week runs from Monday 00:00 to the next Monday 00:00 in the golfer's own time zone.
  - The browser sends its zone (browserTimeZone() from leaderboardService). It is checked against pg_timezone_names the same way get_weekly_cup checks it. If it's missing or not a real zone, America/New_York is used.
  - The zone is locked for the week (weekly_card_state.tz and tz_week). A different zone from the browser is only adopted once a new week has started in the stored zone, and never back into a week that is already settled. Moving west, that means the first read after Monday 00:00 in the new zone: a read on Sunday evening there (already Monday in the old zone) keeps the old zone for now but doesn't lock it, so the next read adopts the new one. So flying or switching zones only moves the end of the one week it happens in, by the time difference, and nothing counts in two weeks or in none.
  - Weeks are computed with AT TIME ZONE, so daylight-saving changes are handled.
- Each action counts in the week its own timestamp falls in:
  - a round: its created_at, meaning when it was posted, not when it was played. A Sunday round posted Monday counts on next week's card.
  - a comment: its created_at.
  - an answer: the answer's created_at.
  - a referral: referrals.created_at.
  - a partner link: the later of the two rounds' created_at, or the moment the rounds were linked (round_partners.linked_at, the server's time) if that is later and no more than 8 days (link_days) after both were posted. Links made before linked_at existed have no time and count at the later round.
  - a hole-in-one: the created_at of the invitee's first counting round.
- Everyone gets a blank card every Monday. Nothing carries over and there are no streaks.

DEFINITIONS (one SQL helper each; every hole uses them)
- COUNTING ROUND (helper: dogleg_card_counted). All of these must be true:
  - not private and not hidden (is_private and is_deleted are false or null);
  - the author isn't banned;
  - holes_played is 9 or 18;
  - played_at is set, and played_at::date is between (created_at AT TIME ZONE 'UTC')::date - 8 (posted_within_days) and that date + 1. In words: posted no more than about a week after it was played, with one spare day so no time zone loses out.
  - it is NOT an 18-hole round the stats engine threw out as a typo. That case is: holes_played = 18, total_score between 45 and 160, and differential IS NULL. The engine only nulls a differential like that when it is below -10.
  - Custom courses count. Nine-hole rounds waiting to be paired count. A 165 counts.
  - Private rounds never count, including your own, so a card can never reveal one.
- SCORING COMMENT (helpers: dogleg_card_letters and dogleg_card_mentions):
  - the comment isn't hidden;
  - it has at least 6 letters ([[:alpha:]]) once @mentions are removed. Emoji, digits and punctuation are not letters. @mentions are matched with the same pattern as dogleg_comment_social and commentStarters.js.
  - "Nice shot" and "Heater 🔥" score. "gg", "Wow" and "🔥🔥🔥" don't. A comment that doesn't score still posts and notifies exactly as today.
  - Only a comment's first 300 characters are read, for the letters and for an @mention. The app keeps comments to 280, so no comment it posts changes; the database has no limit, and without this a few megabyte comments sent straight to the API would make every card that reads them too slow to load.
- ESTABLISHED GOLFER (helper: dogleg_card_established(golfer, viewer, at)). This is the other person on Back and Forth and Playing Partners. They must:
  - not be banned, and have a username;
  - have an account at least 7 days old at the time of the event. Account age is coalesce(auth.users.created_at, profiles.created_at).
  - have at least one counting round posted before the event;
  - be followed by at least one golfer who isn't banned and isn't the viewer or themselves.
- FRIEND (Gallery only): a golfer you follow right now (follows.follower_id = you).
- NEW GOLFER'S ROUND (Welcome Committee). It must be:
  - one of a golfer's first 3 rounds that aren't hidden and weren't entered after the fact, ordered by (created_at, id);
  - not entered after the fact itself. ENTERED AFTER THE FACT ("backdated") means played more than 7 days before it was posted: played_at::date < (created_at AT TIME ZONE 'UTC')::date - 7. It is the same rule the round notifications use (dogleg_round_backdated in social_growth.sql; the card calls it through dogleg_card_backdated): such a round notified nobody, and feeds sort by date played, so it sits weeks down everyone's feed. A golfer who first types in 5 old rounds ("Add your recent rounds") therefore still has all 3 places for the rounds they go on to play and post, and their first real round is a new golfer's round (and, within their first 30 days, gets the first-round welcome note to followers). Played exactly 7 days before posting is not backdated. "Add your recent rounds" can also save the rounds a golfer brings from the handicap calculator, whatever their dates, rounds from the last 8 days included (the one-Save change: built on the working branch on 2026-12-06, not live yet). Those played in the last 7 days are not entered after the fact: they take Welcome Committee places like any round, and one of them can be the golfer's first round for the first-round welcome. (Added December 2026; weekly_card.sql now needs social_growth.sql's December version and stops, changing nothing, without it.)
  - posted no more than 30 days after their account was created;
  - public and not hidden, by an owner who isn't banned and has a username;
  - not yours.

SCORING
- Each hole is one of: blank, par (E), birdie (-1) or eagle (-2). On hole 6 the eagle is called a hole-in-one (also -2).
- The card's score is the sum of the holes, shown like a tour leaderboard: "-3 thru 4", "E thru 2". The minus sign is U+2212.
- The SOLO holes (1 Tee It Up, 2 Gallery, 4 Welcome Committee) top out at birdie. The TOGETHER holes (3 Back and Forth, 5 Playing Partners, 6 Bring a Friend) go up to eagle. The copy calls this "Eagles need company."
- The best possible card is -9. There are no bogeys, and a blank hole costs nothing.

HOLE 1 · TEE IT UP (solo)
- Par: one counting round posted this week.
- Birdie: either counting rounds on 2 different played_at dates this week, or any counting round this week that has a photo (photo_url not blank). A photo added later in the week counts, because the live card is recomputed on every read.
- A 118 scores exactly the same as a 72.

HOLE 2 · GALLERY (solo)
- Counts the different friends whose round got a scoring comment from you this week.
- The round must:
  - not be yours;
  - be public and not hidden, with an owner who isn't banned;
  - have been played no more than 10 days before your comment, by the comment's local date (30 days under winter rules).
- Par: 1 friend. Birdie: 3 friends.
- Ten comments on the same friend's rounds still count as 1.

HOLE 3 · BACK AND FORTH (together)
- Counts the different established golfers who answered you this week.
- An answer is a scoring comment by someone else, on a public, visible round whose owner isn't banned, where:
  - the answer was posted this week;
  - it came after one of your scoring comments on the same round, and no more than 72 hours after it. Your comment may be from last week.
  - AND either (a) the person answering owns the round, or (b) their comment @mentions you (the existing Reply button adds the @mention).
- On your own round, a later comment counts only if it @mentions you. That closes the trick of commenting first on your own round to collect every later commenter.
- Par: 1 golfer. Birdie: 2. Eagle: 3.
- You can't score this hole alone. Answering someone scores on THEIR card, not yours.

HOLE 4 · WELCOME COMMITTEE (solo)
- Counts the different new golfers you welcomed this week.
- A welcome is a scoring comment from you on a new golfer's round, where:
  - the round was posted no more than 7 days before your comment (30 days under winter rules);
  - fewer than 5 other golfers had commented on that round before your first comment there. "Other" means anyone except the owner and you, counting distinct golfers and ignoring hidden comments.
- A new golfer counts only if you had never left a scoring comment on any of their rounds before this week, so each new golfer counts for you once, ever.
- Reactions never count.
- Par: 1 new golfer. Birdie: 2.

HOLE 5 · PLAYING PARTNERS (together)
- Counts the different established Dogleg golfers whose round is linked to one of yours. Linked means you both logged your own round of the same game. In data, a round_partners row with partner_round_id set, in either direction:
  - a row on your round with partner_id = P and partner_round_id = P's round; or
  - a row on P's round with partner_id = you and partner_round_id = your round.
- Both rounds must be counting rounds.
- Both golfers are credited, in the same week, once: the week the later of the two rounds was posted, or the week they were linked if that was later (within 8 days, link_days). So a partner who links on Monday, after your finished week was already stored, still gives you both the stroke, on this week's card. Each side's partner must be established from that side's point of view.
- Name-only tags, and golfers who never log their own score, don't count.
- Par: 1 partner. Birdie: 2. Eagle: 3 ("Full foursome").

HOLE 6 · BRING A FRIEND (together)
- Par: a golfer joined from your invite this week. That is a referrals row with inviter_id = you, created this week, for an invitee who isn't banned.
- Hole-in-one (-2): a golfer you invited posted their first counting round this week, no more than 30 days after their referrals.created_at. Each invitee counts once, ever: an invitee already in the ace_ids of any other stored card of yours (earlier or later, struck included) never counts again.
- A friend who joins one week and posts the next gives you par, then an ace.
- Sharing your link scores nothing.

SIGNING AND TIERS
- A card is signed when thru (the number of non-blank holes) is at least 3. Under winter rules it's 2.
- Tiers of a signed card:
  - "Card signed": E to -3.
  - "In the red": -4 or -5.
  - "Lights out": -6 or better.
- The solo holes add up to at most -3. So In the red always needs at least one stroke from a together hole (2 golfers answering you, 2 linked partners, or an ace), and Lights out needs at least three.
- Unsigned weeks are stored internally, which keeps settling idempotent and cheap. They are never shown to anyone, including you, and no message ever mentions a missed week.

WINTER RULES (any week whose Thursday falls in December, January or February)
- 2 holes sign the card.
- Gallery and Welcome Committee look back 30 days.
- A month's bag tag needs only 1 signed card.
- The strip shows "❄️ Winter rules".
- The tier bars stay the same, because the card doesn't need golf.
- The launch week, Nov 30 – Dec 6 2026 (Thursday Dec 3), is under winter rules from day one.

SEASON
- A season is the calendar year of each week's Thursday, the same year rule /recap uses. The week of Dec 28 2026 – Jan 3 2027 belongs to 2026.
- Titles count a season's cards In the red (Lights out included):
  - Regular at 3
  - Club Captain at 10
  - Clubhouse Legend at 20
  - Titles reset each season. Each past season keeps its title forever: when the year turns, the first read on or after 1 January (in the reader's stored zone) stores the numbers the old season was graded with (titles, tag_cards, tag_cards_winter, in weekly_card_seasons), so a later tune of those bars never re-grades it. A season's last week can run to Jan 3 (the week of Dec 28 2026 is 2026's); it is graded with those stored numbers too, so a tune from New Year's Day on only affects the new season. A tune during a season re-grades that season, since titles and tags are counted from the stored cards. A struck card still drops out of its season's counts.
- Bag tags: one per month (the month of the week's Thursday).
  - Earned with 2 signed cards in that month (1 in December, January and February).
  - The tag takes the colour of the month's best tier.
  - 12 tags in one season makes a "Full Bag".
- Card PR: your lowest signed card ever. Ties go to the earliest.
- Lifetime collectibles (they only ever grow):
  - hole-in-ones (counting invitees)
  - welcomes
  - full foursomes
  - Lights out cards
- Voided cards are left out of everything.

NO STREAKS, NO CARD LEADERBOARD
- Missing a week costs nothing.
- Cards are only measured against par. The Dogleg Cup stays the only ranking in the app.

ALL TUNING NUMBERS IN ONE PLACE
- dogleg_card_rules() returns every threshold above. The founder can edit one function and every card recomputes lazily. Finished weeks keep their scores, and ended seasons their titles and bag tags.
- posted_within_days (how many days after a game its round may be posted) and link_days (how long after both rounds a partner link still counts in its own week) are separate numbers, 8 each. Playing Partners works out how far back to read a golfer's rounds from both, so no tune credits only one golfer of a pair. get_weekly_card sends posted_within_days, for the post-round screen.
- The app writes no threshold into its copy: the strip, the rows and the How-it-works sheet take every number from get_weekly_card (rules, and each hole's n and next.need). get_weekly_card's rules carry sign_needed, red_at, lights_out_at and every hole's bars (gallery_birdie, answers_birdie, answers_eagle, welcome_birdie, partners_birdie, partners_eagle), so a tune shows up in the app's text too. The defaults above only fill gaps for an older weekly_card.sql.
- "Full foursome" means partners_eagle partners (you and 3 friends at the default). It is the Playing Partners eagle and the Card Book's "Full foursome ×N". With partners_eagle tuned away from 3 the rows say "1 more for an eagle" and "Eagle: played with ..." instead, but the Card Book still calls the collectible a foursome, so leave partners_eagle at 3 unless that is what you want.

LAUNCH
- The first run writes app_settings key 'weekly_card' = {"enabled": true, "launch_week": <Monday of the run week, New York>, "backfill_from": launch_week - 28 days}.
  - It uses INSERT ... ON CONFLICT DO NOTHING, so re-running the file never moves the dates.
- The 4 weeks before launch are scored from existing data on each golfer's first read, with no notifications. Long-time golfers open Dogleg to a real Card Book (for example a November bag tag) instead of an empty one.
- Weeks before a golfer's account was created are never scored.
- KILL SWITCH: set value.enabled to false. Every RPC then answers {"enabled": false} (flair answers {}), and every surface hides. No data is deleted.

EDGE CASES
- Banned golfers have no card, ring or book. Their comments, rounds, links and referrals never score for anyone.
- Hidden, deleted or private content drops out of the live (current) card on the next read.
- A finished week is settled into weekly_cards and is final. Admins can strike one with void_weekly_card_admin. Voided cards are excluded from every read, including rings and books.
- Account deletion cascades.
- A golfer who comes back after a long gap gets up to 26 ended weeks scored on their first read.
- Settling a finished week always uses the zone that was stored at the time. The new zone is adopted only after that.
- Two simultaneous reads can't double-settle a week: there's an advisory lock plus ON CONFLICT DO NOTHING.

## Rewards and the profile

(Every reward is about what you do socially, never about score. A 25-handicap and a scratch golfer earn every item on identical terms.)

1. AVATAR RING (the weekly flair everyone sees)
- In the red last week: a thin red ring (Tailwind ring-2 ring-red-600 ring-offset-2) for the whole following week, Monday 00:00 to Sunday 23:59 in the golfer's zone.
- Lights out: a gold ring (ring-2 ring-amber-400 ring-offset-2).
- Where it shows:
  - the round-card author avatar in the Feed;
  - the UserProfile header avatar;
  - the Profile header avatar (around AvatarUpload).
- Where it does NOT show: comment avatars, the Cup rows, follower lists or search. Threads stay clean and status doesn't follow people everywhere.
- Title and screen-reader text:
  - "Under par on last week's Dogleg card (−4)"
  - "Lights out on last week's Dogleg card (−7)"
  - The phrase "under par" teaches non-golfers that red is good.
- No ring at all when the flair call fails, is missing, or the card is voided.

2. LAST-WEEK CHIP (profiles only, under the name on the same row as the season title pill; only after a red or gold week. Beside the name it squeezed a phone's username to a few letters.)
- "−4 last week": red-50 background, red-700 text, text-xs, rounded-full.
- "★ −7 last week": amber-50 background, amber-800 text.

3. SEASON TITLE (pill under the name on both profiles, only when earned this season)
- "Regular · 2026", "Club Captain · 2026" or "Clubhouse Legend · 2026".
- Styling: text-xs, bg-green-50, text-green-800, border border-green-100.

4. CARD BOOK (a compact section, about 120px, id="card-book")
- Placement:
  - UserProfile.js: between the profile header card and ProfileStatsCard.
  - Profile.js: inside the header block, directly after the "🎉 Your 2026 on Dogleg" link.
- Header: "⛳ Card Book · 2026". On your own book the header also has, on the right, "This week: −2 thru 3 ›" (a link to "/").
- Season line, hidden when that season has 0 signed cards: "9 cards signed · 5 in the red · best −7 (Dec 7–13)".
- Your own book only: "Club Captain at 10 in the red: 5 to go" (taken from next_title).
- Bag tags:
  - A row of small luggage-tag chips, in month order, showing only the months earned. A missing month leaves no empty slot.
  - Each chip shows the month ("Nov", "Dec ❄️" for Dec, Jan and Feb). Colour by best tier:
    - Card signed: white, border-gray-300, text-gray-700.
    - In the red: bg-red-50, border-red-300, text-red-700.
    - Lights out: bg-amber-50, border-amber-300, text-amber-800.
  - 12 tags adds a "Full Bag 2026" chip.
- Collectibles line, lifetime, showing non-zero items only: "⛳ Hole-in-one ×2 · 👋 31 welcomes · 🤝 Full foursome ×1 · ★ Lights out ×3".
- "Card PR: −9 (Aug 10–16)".
- Past seasons: "2026: Regular" (newest first).
- Your own book only: "Hole-in-ones: @jake, @sam" (invitee usernames). Other people see only the count.
- Other people's books only ever show positive totals.
- The section is not drawn at all when the season has 0 signed cards AND there are no past titles AND no card PR. It never says "0 cards".

5. RAISES OF THE BAR (folded into the Monday reveal's second line; never separate notifications)
- "New card PR"
- "New bag tag: December ❄️"
- "You're a Regular for 2026"

6. THE SHARE CARD (Wordle-style text, from the Monday reveal; it always ends with the golfer's invite link). See weekly_moment.

## Where it shows, and the copy

(Emoji shown are the app's usual emoji. Every surface renders nothing while the RPCs are missing (PGRST202/42883), when the feature is disabled, or when the first read fails.)

(Placement changed after launch: the strip and the Cup used to sit above the first round, which pushed the first round almost off a phone's first screen. The Feed now starts with rounds. The card and the Cup live in the three places below, which always show the same card: one shared copy, services/weeklyStore.js.)

1) TOP-BAR CHIP: WeeklyCardChip
PLACEMENT AND STYLE
- In AppShell's header, right side, before the search icon, on every page, for signed-in golfers.
- "⛳" and this week's score: "⛳ −2", "⛳ E" (formatToPar(card.to_par)). A rounded-full chip, text-sm font-semibold, at least 32px tall.
- Colours match the avatar rings:
  - plain (unsigned, or signed but not in the red): white, border-gray-200, text-gray-800;
  - in the red (tier red): bg-red-50, border-red-600, text-red-700;
  - Lights out: bg-amber-50, border-amber-400, text-amber-800.
- A small red dot (top right) when there's something new:
  - last week's result is waiting: the Monday reveal is showing (shouldShowReveal with readRevealSeen) and the sheet hasn't shown it yet this week; or
  - the card got better since the sheet last showed it this week: a better mark on any hole, the card signed, or a higher tier. Nothing seen yet this week counts as a blank card, so any mark is news and a blank new card isn't.
  - Opening the sheet clears it (and so does any change to the card while the sheet is open). What the sheet last showed is remembered per golfer and per week in dogleg_weekly_card_seen:<userId>, and in memory too, so the dot still clears when storage is blocked.
- Accessible name: the score in words, the tier, and "new" while the dot shows: "Your weekly card: 4 under par thru 5 holes, in the red, new"; "Your weekly card: new this week, no holes yet".
- Renders nothing when signed out, while the database doesn't have get_weekly_card, while the card is switched off, or if the read fails. It is NOT hidden by the Getting started checklist: it takes no room on the Feed.
- Fitting a phone with the admin gear and a detail page's back arrow: below the sm breakpoint the "Dogleg.io" wordmark is hidden (the logo stays, at 40px; 32px beside a detail page's back arrow), the right-side gaps are 4px, and search, the bell and the admin gear have 6px padding (32px targets). Sign-out is a 32px target too; its padding spills into the page's side margin (-mr-1.5), so it sits further from the avatar without taking more room. Under 350px wide, on a detail page, the back arrow stands in for the logo (the Feed tab is at the bottom), so nothing overlaps even at 320px. The username next to the avatar shows from md, cut short (max 8rem) if long.
- Tapping it opens the sheet (card_sheet_open {from: 'chip', news}).

2) THE "THIS WEEK" SHEET: WeeklySheet (WeeklySheetProvider in AppShell)
- Title "This week" and a × (aria-label "Close"). role="dialog", aria-modal, labelled by its title.
- Phones: a bottom sheet, rounded top, at most 85vh, scrolling inside, over the tab bar. md and up: a centred pop-up, max-w-lg.
- Escape, a tap on the backdrop and the × close it, and focus goes back to what opened it (the chip, or the Feed's "This week" card). Focus moves into it when it opens and Tab stays inside it. The page behind it doesn't scroll. It closes when the page changes (a button inside it, a tab, the Back button) and when another golfer signs in.
- "How the card works" opens on top of it: a dialog named by its title ("How your weekly card works"). Focus moves into it, Tab stays inside it, and closing it puts focus back on "How the card works". Escape closes only that. It's marked as the sheet's own (data-weekly-sheet), so leaving the Feed doesn't mistake it for a round card's pop-up (which would rebuild every round card).
- Scrolling: the sheet and every pop-up share one counted lock (utils/scrollLock.js). The page scrolls again once the last one closes, whatever order they close in, so a page change with "How the card works" open on top of the sheet never leaves the app stuck.
- Dismissing last week's result inside it moves focus to "Your weekly card", so it never drops out of the sheet.
- Content: the whole weekly card (WeeklyCardStrip mode="sheet", below), then the whole Dogleg Cup (WeeklyCupCard mode="sheet": always open, no collapse button, its board read again each time the sheet opens). The Getting started checklist never hides anything in here. With neither the card nor the Cup to show: "Nothing to show this week yet."

3) THE FEED'S "THIS WEEK" CARD: ThisWeekCard
- One compact card inside the Feed list, after the 4th round (after the last round when there are fewer), only in the non-empty Feed. Shown once, however many pages load; it moves down to the 4th round as the first pages arrive, without being rebuilt.
- Same style as the round cards: bg-white rounded-xl shadow-sm border border-gray-100.
- About two lines on a phone, each one line (truncated as a last resort; every line of copy below fits 320px):
  - Line 1, text-sm: "⛳ Your card: −1 thru 2 · 1 more signs it" (thisWeekCardLine). The step is the shortest one: "N holes sign it" (a new card, head "Your card: new"; "❄️ 2 holes sign it" in winter), "1 more signs it" / "2 more sign it", "2 more for red", "2 to Lights out", "Lights out ★". Narrower than 360px, "Your card:" moves off screen (sr-only: screen readers still hear it), so "⛳ −2 thru 3 · 2 more for red" fits a 320px phone.
  - Line 1 for a golfer who has never opened the card (the sheet's one-time intro hasn't shown): "⛳ New: a weekly card · how it works" (THIS_WEEK_INTRO). The first tap opens the sheet with its intro line; after that it's the card's line.
  - Line 1 on Monday to Wednesday after a signed week (the reveal not dismissed): last week's result instead (revealFeedLine): "🔴 Last week: −4 thru 5, in the red", "★ Last week: Lights out, −7", "✍️ Last week: −1 thru 3, card signed".
  - Line 2, text-xs: "🏆 Dogleg Cup: you're 3rd · @mike leads" (cupFeedParts / cupFeedLine in WeeklyCupCard.js): "you're leading · 6 playing", "you're the only one on the board", "@sam leads with 8.4/10", "no rounds yet this week", "follow a few golfers to play". The leader's name is its own part and is the one cut short (a username can be 20 letters), so "leads" always shows.
- Either line is left out when its half isn't available; with neither, no card.
- Tapping it opens the same sheet (card_sheet_open {from: 'feed'}). A small × (aria-label "Hide this week's card until next week", 36px wide) hides it until the card week ends (dogleg_this_week_hidden:<userId> = that time in ms; card_this_week_hide). Focus then stays where the card was: a screen-reader-only "Hidden until next week" (role=status) takes its place and focus, so the next Tab goes on down the Feed. A small › at the end of the last line says it opens (360px wide and up; under that the words need the room), and a bigger chevron beside both lines from sm up.
- Hidden while the Getting started checklist is showing (isNewAccount(user) && !readGettingStartedState(user.id)), and shown straight away when the checklist is hidden or finished ('dogleg:getting-started').

WHEN THE CARD AND THE CUP ARE READ (services/weeklyStore.js)
- The card (get_weekly_card, with remember: true for the progress toast): once when the top bar first shows (the chip), and again on every Feed refresh (a re-tap of the Feed tab, coming back to the Feed, a follow, a comment), as the old Feed strip did, while the Feed's list is on screen (not the empty Feed: its own refreshes, e.g. sharing the invite, read nothing). Never twice for one refresh. When the first read failed (on another page, say), the Feed's list showing asks once more for that refresh number, as the old strip did when it first appeared. A comment's checkProgress, and the post-round screen's one-off read, hand the app the newer card ('dogleg:card-updated'). The sheet never reads the card itself.
- The Cup (get_weekly_cup): when the Feed's "This week" card first shows and on every Feed refresh (not while that card is hidden or waiting behind the checklist), and when the sheet opens.
- Each copy belongs to one golfer: another golfer asking starts from nothing, and cardService forgets the last golfer's card before the new golfer's first read starts (cardService.forgetCard bumps its generation, and only a read asked in the current generation is ever kept). So a read of the last golfer's that lands late is dropped: it is never shown, and never becomes the "before" card the new golfer's progress toast compares with. AppShell forgets both copies, and cardService's card, when it closes (a sign-out), so the next sign-in reads afresh, even as the same golfer.

4) THE CARD ITSELF: WeeklyCardStrip
- mode="sheet" (in the sheet): always open, with no chevron and nothing remembered about open or closed; the Monday reveal sits above this week's card rather than in its place; never gated by Getting started. Headings are h3 under the sheet's h2.
- mode="feed" (the default): the slim strip that used to sit at the top of the Feed. Nothing draws it there now, but it still works as described below (collapsed by default, its open/closed state remembered, the reveal in its place, hidden while Getting started is showing). Same card style as the round cards: mb-2 bg-white rounded-xl shadow-sm border border-gray-100 p-3.

COLLAPSED (feed mode's default; about 70–85px: one or two summary lines. In the sheet these two lines head the open card.)
- Line 1, text-sm font-semibold: "⛳ Your weekly card", then in gray " · ends Sunday". The ending text comes from cupEndsLabel(card.ends_at), imported from WeeklyCupCard.js: "ends Sunday", "ends tomorrow" or "ends tonight".
- Line 2, text-xs text-gray-500, wrapping to at most two lines (line-clamp-2). It is never cut off on one line: its end is the nudge ("2 more under for a red ring"), and a 375px phone has only about 200px beside the marks. Use the first case that matches:
  - winter and thru 0: "❄️ Winter rules · 2 holes sign your card"
  - thru 0: "New card · 6 holes, no bogeys"
  - not signed: "−1 thru 2 · 1 more hole signs it" (or "2 more holes sign it")
  - tier signed: "Signed · −2 thru 4 · 2 more under for a red ring" (the number is to_par − red_at)
  - tier red: "In the red · −4 thru 5 · 2 more for Lights out" (the number is to_par − lights_out_at)
  - tier lights_out: "Lights out ★ · −7 thru 6"
- Layout: the top row is the title, with the chevron button on the right. Its aria-label is "Show your weekly card" or "Hide your weekly card". The second row is the summary, with the six HoleMarks at 18px on its right. (Marks beside both lines left a 375px phone about 150px per line.)
- HoleMark shows the hole number (1–6):
  - blank: text-gray-300
  - par: text-gray-800 font-semibold
  - birdie: text-red-600 inside a 1px red-500 circle
  - eagle: text-red-600 in a double circle (border plus ring-1 ring-offset-1)
  - ace: the same double circle in amber-600
  - aria-label, e.g. "Hole 2, Gallery: birdie"

EXPANDED (about 330px; always, in the sheet)
- Six rows of about 44px each. A row has:
  - a 24px HoleMark;
  - "1 · Tee It Up" (text-sm font-medium) with the mark label in gray ("Par", "Birdie", "Eagle", "Hole-in-one" or "—");
  - one line of step text (text-xs text-gray-600);
  - at most one CTA, a small text-xs green-50 pill.
- Exact step copy. {n}, {need} and @names come from the RPC (holes[].n, next.need, who). Every count is the database's own, never a fixed bar, so a tuned rule shows as it is (a birdie at 2 friends says "2 friends"). The rule's number from rules (or the default) fills in only when a count is missing.

TEE
- none: "Post a round you played this week." [Add Round → /add]
- par: "Posted. A photo, or a round on another day, makes it a birdie." [Add Round]
- birdie: "Birdie: 1 round with a photo." / "Birdie: 2 rounds this week."

GALLERY
- following nobody: "Follow a few golfers to play this hole." [Find golfers → /search-users]
- none: "Comment a few words on a round by a golfer you follow." [Comment → /rounds/<hints.friend_round.short_code or round_id>] (no button when there is no hint). "A few words" because a comment needs 6 letters to score, and "Nice!" alone doesn't.
- par: "1 friend cheered. 2 more for a birdie." [Comment]
- birdie: "Birdie: {n} friends cheered." (3 with the default rules)

BACK AND FORTH
- none: "Scores when someone answers your comment: the round's golfer, or anyone who @mentions you."
- par: "@mike answered you. 1 more golfer for a birdie."
- birdie: "@mike and @sara answered. 1 more for an eagle."
- eagle: "Eagle: @mike, @sara and @jen answered you."
- Always, as a second line (text-[11px] text-gray-400): "Your answers score on their card."

WELCOME
- none, with a hint: "@sam is new to Dogleg. Nobody's said hi yet." When the round has 1–2 commenters: "1 golfer said hi." or "2 golfers said hi." [Say hi → that round]
- none, no hint: "Say hi on a new golfer's first rounds."
- par: "You welcomed 1 new golfer. 1 more for a birdie." [Say hi], only when there is a hint
- birdie: "Birdie: you welcomed 2 new golfers."

PARTNERS
- none: "Tag who you played with when you post a round. It can score once a Dogleg friend logs their own score of that game." [Add Round → /add]
  - Tagging only happens on the post-round screen (PartnerPicker), so the button goes to Add Round; My Rounds has no way to tag anyone.
  - "Can": the link scores only when both rounds count and the friend is an established golfer.
- par: "Played with @mike. 1 more Dogleg partner for a birdie."
- birdie: "Played with @mike and @sara. 1 more for a full foursome."
- eagle: "Eagle: a full foursome on Dogleg."
- "Full foursome" only while partners_eagle is 3 (you and 3 friends). Tuned to anything else: birdie "Played with @mike. 1 more for an eagle.", eagle "Eagle: played with @mike and @sara."

FRIEND
- none: "A friend joins from your invite: par. Their first round: hole-in-one." [the existing InviteButton, variant="secondary", small]
- par: "1 friend joined from your invite. Their first round is a hole-in-one." [Invite]
- ace: "Hole-in-one! @jake posted their first round."

FOOTER
- "How the card works" (opens the sheet) · "Your Card Book →" (Link to /profile#card-book).
- The Card Book link shows only once the golfer has a signed card (season.signed > 0, or a signed last_week). Before that the profile draws no Card Book, so the link would land on nothing.

OPEN OR CLOSED IS REMEMBERED (feed mode only)
- Per user in localStorage: dogleg_weekly_card_open:<userId> = '1' while expanded.

INTRO (once ever per user and browser; key dogleg_weekly_card_intro:<userId>)
- The first time the card ever shows (in the sheet, or the feed strip), it opens expanded with a green-700 text-xs line above the rows: "New: a weekly card for the social side of golf. Six holes, no bogeys."
- When season.signed > 0 it adds: " We scored your last few weeks: 2 cards signed."

5) "HOW THE CARD WORKS" SHEET (ModalShell, max-w-sm; opens on top of the "This week" sheet)
Title: "How your weekly card works"
Every number comes from this week's card (rules), so the sheet agrees with the strip after a tune. Shown here with the default rules.
Body:
"Six holes, scored like golf. Do it once for par. Go further for a birdie (−1) or an eagle (−2). No bogeys: a hole you skip just stays blank.
Eagles need company: only the three holes you play with someone else have them.
Play 3 holes to sign this week's card (fewer under winter rules, Dec–Feb).
Finish −4 or better and you're in the red: a red ring on your avatar all next week. −6 or better is Lights out, a gold ring.
Comments need a few words to count: "Nice shot" counts, "Nice!" on its own doesn't.
Your golf score never touches your card: a 112 counts as much as a 72.
New card every Monday. Missing a week costs nothing."
- In a winter week the third line is "Play 2 holes to sign this week's card (winter rules, Dec–Feb)."
- Outside winter, "fewer under winter rules" is a promise, so it shows only when get_weekly_card's rules say winter needs fewer holes (rules.sign_needed_winter below sign_needed). When the founder has set the winter number to the same, the line is just "Play 3 holes to sign this week's card." When the database doesn't send the winter number (an older weekly_card.sql), it says "(winter rules, Dec–Feb, may differ)". The sheet never states the other season's number.
- The comments line is there because the 6-letter rule is otherwise invisible: "Great!" posts fine and scores nothing.
Then six one-line rules. The counts are rules.gallery_birdie and so on, and each line is built from them so a tune still reads as English. A mark the tune makes impossible is left out: a birdie bar of 1 means no par ("comment on 1 friend's round (birdie)."), and an eagle bar no higher than the birdie bar means no birdie. With the default rules:
- "1 Tee It Up: post a round (par); a photo or a second day (birdie)."
- "2 Gallery: comment on 1 friend's round (par), 3 friends (birdie)."
- "3 Back and Forth: 1, 2 or 3 golfers answer your comments (par, birdie, eagle)."
- "4 Welcome Committee: say hi on 1 or 2 new golfers' first rounds (par, birdie)."
- "5 Playing Partners: 1, 2 or 3 Dogleg friends log the same game (par, birdie, eagle)."
- "6 Bring a Friend: a friend joins from your invite (par); their first round (hole-in-one)."

6) PROGRESS TOAST (AppShell's existing ShellToast; lowest priority, only when no other toast or question is showing)
- Fires only after your own comment (Feed or SingleRound), when a hole's mark actually improved and the card has already been read this session (the top-bar chip reads it when the app opens). The chip shows the new score, with its dot, either way.
- Copy:
  - "⛳ Birdie on Gallery · Your card: −2 thru 3"
  - "⛳ Par on Welcome Committee · Your card: E thru 2"
- A tier change replaces the text:
  - "✍️ Card signed · −2 thru 3"
  - "🔴 You're in the red: −4 thru 5"
  - "★ Lights out: −6 thru 6"

7) POST-ROUND SCREEN (PostRoundModal success state)
- One line under AchievementBadges, from the card's tee hole:
  - "⛳ Tee It Up: par on your weekly card. Add a photo for a birdie."
  - "⛳ Tee It Up: birdie on your weekly card."
  - Nothing if the round didn't count (private, backdated, partial).
- Under the "Who'd you play with?" heading, in text-xs gray: "When a Dogleg friend logs their own score of this game, it can score on both your weekly cards." Only when this round can count (the same check as the Tee line): a link needs both rounds to count, so a private, backdated or partial round gets no promise. "Can", because the friend must also be an established golfer.

8) ROUND CARD (Feed)
- Only the ring around the 36px author avatar (round.card_flair).
- Nothing on the comment itself or on comment authors.

9) PROFILES (Profile.js and UserProfile.js)
- The ring, the last-week chip, the season title pill and the Card Book, as described in rewards_and_profile.

10) MONDAY REVEAL and SHARE TEXT
- See weekly_moment.

11) COMMENT STARTERS (removed)
- Launched with one-tap comment chips under friends' rounds, always including a question ("What was the highlight?"), because an answer is what scores Back and Forth.
- Removed after launch at the founder's request (November 2026): every comment is now typed by the golfer. Nothing in the card's scoring depended on the chips. The "Be the first to tell @mike how that 84 went" placeholder and Reply stay.

12) ANALYTICS (trackEvent; no personal data)
- card_sheet_open {from: 'chip' | 'feed', news (chip only: whether its dot was showing)}
- card_this_week_hide (the Feed's "This week" card hidden for the week)
- card_strip_toggle {open} (feed mode only, which nothing draws now: it can't fire)
- card_hole_cta {hole}
- card_howto_open
- card_reveal_shown {tier}: once per golfer and week on each page load (firstRevealShow in utils/weeklyCard.js), whichever shows last week's result first: the Feed's "This week" card ("🔴 Last week: …") or the sheet's reveal. (The old Feed strip fired it once per page load too; the sheet is drawn afresh each time it opens, so without this it would count sheet openings.)
- card_reveal_share {tier}
- card_reveal_dismiss
- card_progress_toast {hole, mark}

## The weekly moment

HOW THE WEEK ENDS WITHOUT A SCHEDULED JOB
- The current week's card is computed live on every read.
- At Monday 00:00 in the golfer's locked zone, the next read sees a new week. It settles every ended, unsettled week for that golfer into weekly_cards and freezes it.
- Which reads settle what:
  - The golfer's own get_weekly_card (when the app opens, and on Feed refreshes) and own get_card_book settle all their ended weeks, up to 26.
  - Other people's reads settle only that golfer's LAST week, and only write the frozen row. They never write notifications or touch weekly_card_state:
    - get_card_flair (the Feed's batch ring call) does this for at most 10 golfers per call, and starts no new one once 1 second has gone (flair_settle_ms), so one slow golfer can't hold up the Feed.
    - get_card_book for someone else's profile does it for that one golfer.
- So a friend's ring shows as soon as anyone's Feed shows one of their rounds. At worst it shows late, never wrong.
- There is no bell notification: with no push it would only appear while the golfer is already looking at the reveal.

THE MONDAY REVEAL (Monday to Wednesday, when last week's card is signed)
- Where: the top-bar chip gets its dot, the Feed's "This week" card says "🔴 Last week: −4 thru 5, in the red", and the sheet shows the result card above this week's card. (In the feed-mode strip it replaces the strip's collapsed body.)
- The result card is about 110px, with a green-50 background and border-green-100.
- Line 1:
  - Lights out: "★ Lights out last week: −7. Gold ring all week."
  - In the red: "🔴 Last week: −4 thru 5, in the red. Your red ring is on all week."
  - Signed: "✍️ Last week's card is signed: −2 thru 4."
- Line 2 (text-xs; only the items that apply, joined with " · "):
  - "New card PR"
  - "New bag tag: December ❄️"
  - "You're a Regular for 2026"
  - When none of those apply and season.red > 0: "3 in the red this season".
- Line 3 (only when friends_in_red_count > 0; positive only, never who missed out): "Also in the red: @mike −6 ★, @jen −4, @sam −4 +2 more". Each @name links to /profile/<username>.
- Buttons:
  - [Share my link] (text-xs pill; was "Share card" until Dec 2026):
    - Sends the golfer's invite link alone (buildInviteUrl(username, 'card'), www.dogleg.io/join/<u>?ch=card), with no words written for the golfer (the founder's link-only rule, Dec 3 2026).
    - Uses navigator.share({ url }) when available. An AbortError is ignored silently.
    - Otherwise navigator.clipboard.writeText(url), and the label shows "Link copied" for 2 seconds.
    - The button is hidden when neither is available, or when the golfer has no username yet.
    - Sharing does not dismiss the reveal.
  - [×], aria-label "Dismiss last week's card": stores dogleg_weekly_card_reveal:<userId> = last_week.week_start.
- The reveal shows until it's dismissed or until Wednesday 23:59 local time (before Thursday 00:00 of the current card week). Then only this week's card shows, and the "This week" card's first line goes back to it.
- An unsigned or empty week gets no reveal and no message. The card just shows the new-card line: "New card · 6 holes, no bogeys", or the winter line in Dec–Feb ("❄️ Winter rules · 2 holes sign your card").

THE SHARE CARD (removed Dec 3 2026)
- The Wordle-style share text ("My Dogleg card · Nov 30–Dec 6 · −4 (In the red)", the squares, the hole names and "Play along: <link>") and utils/weeklyCard.js shareText are gone: the founder's link-only rule says shares send the link (plus a picture or film file) and never pre-written words. The reveal's button now shares the invite link alone (see above).

DURING THE WEEK
- The progress toast confirms a hole improved right after your own comment.
- The PostRoundModal line confirms Tee It Up right after you post.
- On Sunday the card's title reads "ends tonight". The summary line already says what's left, e.g. "1 more hole signs it" or "2 more under for a red ring". It never says "you'll lose".

ALIGNED WITH THE CUP
- The Dogleg Cup resets at the same Monday moment and keeps its "Last week: @sam won with 8.4 🏆" line.
- So Monday is results day for both: the golf result (the Cup) and the social result (the card), side by side in the "This week" sheet and on the Feed's "This week" card.

## Why it can't be farmed

PRINCIPLE: the cheapest path to the reward is real engagement, for three reasons.
- Every way to score needs either real golf posted, or a DIFFERENT real person who took their own action.
- The solo holes cap at birdie and add up to at most −3. In the red (−4) and Lights out (−6) always need strokes from a together hole: other established golfers answering you or linking rounds, or an invitee's first round (the ace, which a brand-new account can give; see 3 for what that costs).
- Every hole is capped and counts distinct people, so volume earns nothing.

1. Short comments on 10 rounds (written when one-tap comment chips existed; they have since been removed, and the limits below still hold for typed comments)
- Gallery counts distinct friends, not comments or rounds, and tops out at birdie with 3 friends (−1).
- Ten comments on one friend count as 1.
- Comments alone can therefore never make a red card. The solo maximum is −3: a round with a photo, 3 friends cheered, 2 new golfers welcomed.
- Back and Forth only scores when an established golfer chooses to answer. Unanswered comments score 0 there.
- "gg", "Wow" and emoji-only comments never score (the 6-letter rule).
- The brief explicitly allows counting distinct friends' rounds. The genuinely cheap part (one-way kudos) is worth at most one stroke.

2. Commenting to yourself, or the owner commenting first on their own round
- An answer must come from someone else and must be either from the round's owner or @mention you.
- On your own round, later comments count only if they @mention you. So you can't harvest every later commenter.
- Answering someone credits them, never you.

3. Sock puppets
- Every counterparty on a together hole must be an ESTABLISHED golfer:
  - account at least 7 days old at the time of the event;
  - at least one counting round posted before it;
  - followed by a non-banned golfer other than you and themselves;
  - not banned.
- Each puppet counts once per hole per week (distinct people).
- What farming really costs (checked in the test harness):
  - In the red is reachable with fresh accounts alone: a round with a photo (Tee birdie), and comments on three fresh followed accounts' first rounds (Gallery and Welcome birdies), one of them your own new invitee (the ace). That's −5.
  - A gold ring (−6) every week takes about 2 aged accounts that reply to you (each needs only one counting round, ever, and they can follow each other) for a Back and Forth birdie, plus 2–3 fresh accounts every week, one of them a new invitee posting a first round for the ace.
  - The levers, if that turns out to be too cheap: ace_days in dogleg_card_rules(), or requiring the invitee's first round to come from an established account.
- Puppets show up publicly: their names on comments, on "Played with" lines, and in your own hole-in-one list.
- The payoff is cosmetic: no ranking, nothing to trade, and no card details shown publicly.
- Admins can strike a card with void_weekly_card_admin. A ban removes the golfer's own ring and stops their actions scoring for anyone from then on.

4. Fake or backdated rounds (Tee It Up)
- Only counting rounds count:
  - public;
  - holes_played of 9 or 18;
  - posted within 8 days of the play date;
  - not a typo the stats engine rejected (an 18 with a total of 45–160 and a null differential).
- At most a birdie per week. Typing in last summer's rounds earns nothing.
- Fake scores corrupt your own handicap index and Dogleg Score, and your friends see them.
- The photo bonus rewards the content we want anyway.

5. False partner tags
- Only linked rounds count: the tagged golfer logged their own counting round of the game, and they're established.
- Name-only tags and ignored tags score nothing.
- A link counts in the week it was made only within 8 days of both rounds being posted, so a game long past can't be linked into a new week. Taking each other off the round and tagging each other again within those 8 days could count one game in the next week too; posting another round together is easier, and needs the same established partner.

6. Welcome pile-ons, and farming new accounts
- Only a new golfer's first 3 rounds count, within 30 days of joining. Rounds entered after the fact (played more than 7 days before they were posted) never count and never take one of the 3 places.
- Only the first 5 commenters score.
- Each new golfer counts for you once, ever: any earlier scoring comment of yours on their rounds disqualifies them.
- Reactions never count.
- The hint list only shows rounds with fewer than 3 commenters (fewer than first_commenters, if that is tuned below 3) that you haven't commented on, by new golfers who would still count for you, one round each.
- Welcome Committee tops out at birdie, which would take 2 fresh puppet accounts with rounds every week for a single stroke.

7. Invite spam
- Sharing the link scores nothing. A join scores par, which is 0 strokes.
- The hole-in-one needs the invitee's first COUNTING round within 30 days. Each invitee counts once ever (guarded with ace_ids on every other stored card).
- accept_invite already records referrals only for accounts under 30 days old.

8. Reply pacts ("thanks!" between buddies)
- Two friends answering each other score par each; three score a birdie each. An eagle takes four people who all answer each other.
- So a birdie takes three people actually talking every week, and an eagle four, which is the behaviour the founder wants.
- Both comments must still have 6 or more letters.

9. Delete after credit
- The live card is recomputed on every read, so a deleted or hidden comment, or a round made private, drops out straight away.
- Finished weeks are frozen. Only an admin void reaches back.

10. Time-zone hopping
- The zone is locked per week, and a settled week uses the stored zone.

11. Follow tricks
- Following someone only opens Gallery, which is capped at 3 friends and one stroke.
- Follower counts never score.
- The "followed by someone else" gate means puppets need an outside follower.

12. No arms race
- There is no card leaderboard and no comparison with others. It's your card against par.
- The reveal's friends line is positive only.

13. Monitoring
- database/README.md gets a read-only tuning query: the weekly tier mix, and the share of stored cards reaching each hole's bars over the last 8 weeks.
- Thresholds live in dogleg_card_rules(), so the founder can tighten a bar in one place. Cards recompute lazily, with no migration.

## Database plan

FILE AND RUN ORDER
- New file: /home/user/dogleg/database/weekly_card.sql.
- One BEGIN/COMMIT, safe to paste twice.
- It ends with a report, like social_growth.sql: a temp table pg_temp.dogleg_card_report, then SELECT item, result.
- Add it to /home/user/dogleg/database/tests/apply_order.txt after database/social_growth.sql, with a comment.
- It adds no columns to profiles, rounds or comments, so security_hardening.sql doesn't need a re-run. It adds two server-clock triggers (PART 8, added after review): trg_dogleg_comment_clock (comments inserted from the app get now(); app edits can't move created_at or round_id) and trg_dogleg_round_keep_created (app edits can't move rounds.created_at). The card scores by time, so client-set times would let anyone fake an answer or fill in a backfilled week.
- It adds one column to round_partners, linked_at (when the row linked its round to the partner's), and a third trigger, trg_dogleg_partner_linked_at (BEFORE INSERT OR UPDATE OF partner_round_id, for every writer: now() when a row starts pointing at a round, kept when it is saved pointing at the same round, NULL when unlinked). If round_partners is busy for 3 seconds the whole file stops, changing nothing, because the card reads that column.
- Only the card reads linked_at. Signed-in golfers can read round_partners where they can see the round (social_growth.sql), and a link time could date a partner's round that is private or hidden by now, so the file narrows their read right to the columns the table had before: REVOKE SELECT ON round_partners, then GRANT SELECT (id, round_id, tagger_id, partner_id, partner_name, partner_round_id, created_at) TO authenticated. social_growth.sql grants the same list, so re-running it doesn't give the column back.
- It writes NO notifications, so social_growth.sql and its known_types list are NOT changed.
- Header comment: what it adds, how to run it, the kill switch, and where the tuning numbers live.
- Prerequisite DO block: RAISE 'weekly_card.sql: nothing was changed. Run social_growth.sql first' unless all of these exist:
  - to_regprocedure('public.is_admin()')
  - to_regprocedure('public.dogleg_is_banned(uuid)')
  - to_regclass('public.referrals')
  - to_regclass('public.round_partners')

PART 1 — SETTINGS AND RULES
- INSERT INTO public.app_settings (key, value) VALUES ('weekly_card', jsonb_build_object('enabled', true, 'launch_week', m, 'backfill_from', m - 28)) ON CONFLICT (key) DO NOTHING.
  - m = date_trunc('week', now() AT TIME ZONE 'America/New_York')::date.
  - Only the key and value columns are written.
- dogleg_card_rules() RETURNS jsonb LANGUAGE sql IMMUTABLE, returning:
  {"sign_holes":3,"sign_holes_winter":2,"red_at":-4,"lights_out_at":-6,
   "titles":{"regular":3,"club_captain":10,"clubhouse_legend":20},
   "tag_cards":2,"tag_cards_winter":1,"min_letters":6,
   "gallery_birdie":3,"gallery_days":10,"winter_days":30,
   "answers_birdie":2,"answers_eagle":3,"answer_hours":72,
   "welcome_birdie":2,"welcome_days":7,"new_golfer_days":30,"new_golfer_rounds":3,"first_commenters":5,
   "partners_birdie":2,"partners_eagle":3,"ace_days":30,"established_days":7,
   "posted_within_days":8,"link_days":8,"max_settle_weeks":26,"flair_settle_per_call":10,"flair_settle_ms":1000}
  - link_days was split from posted_within_days, which used to be the link window too; a saved copy of the statement without it gets 8.
- dogleg_card_enabled() RETURNS boolean STABLE: coalesce((SELECT (value->>'enabled')::boolean FROM app_settings WHERE key = 'weekly_card'), true).

PART 2 — TABLES (RLS on; REVOKE ALL FROM PUBLIC, anon, authenticated; NO policies and NO grants, so every read goes through the RPCs)
1. public.weekly_cards: one frozen row per golfer per finished week, empty weeks included (never shown).
   - user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE
   - week_start date NOT NULL (a Monday)
   - tz text NOT NULL
   - season smallint NOT NULL (year of week_start + 3)
   - month smallint NOT NULL CHECK (month BETWEEN 1 AND 12) (month of week_start + 3)
   - winter boolean NOT NULL
   - holes jsonb NOT NULL: [{key, mark, n}] × 6, counts only, no ids
   - thru smallint NOT NULL
   - to_par smallint NOT NULL
   - signed boolean NOT NULL
   - tier text CHECK (tier IN ('signed','red','lights_out')), NULL when unsigned
   - welcomes smallint NOT NULL DEFAULT 0
   - ace_ids uuid[] NOT NULL DEFAULT '{}' (invitees; names shown to the owner only)
   - welcome_ids uuid[] NOT NULL DEFAULT '{}' (welcomed new golfers; never returned; keeps "once ever" true after a comment or round is deleted)
   - foursome boolean NOT NULL DEFAULT false
   - voided boolean NOT NULL DEFAULT false
   - settled_at timestamptz NOT NULL DEFAULT now()
   - PRIMARY KEY (user_id, week_start)
   - CONSTRAINT weekly_cards_monday CHECK (extract(isodow FROM week_start) = 1)
2. public.weekly_card_state:
   - user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE
   - tz text NOT NULL DEFAULT 'America/New_York'
   - tz_week date (the week the zone is locked for)
   - settled_through date (the newest week_start whose card is settled)
   - updated_at timestamptz NOT NULL DEFAULT now()
3. public.weekly_card_seasons: the numbers each ended season is graded with, so a later tune never re-grades it.
   - season smallint PRIMARY KEY
   - rules jsonb NOT NULL: {titles, tag_cards, tag_cards_winter} from dogleg_card_rules() when the season was stored
   - frozen_at timestamptz NOT NULL DEFAULT now()
4. Indexes (IF NOT EXISTS):
   - comments_user_created_idx ON comments (user_id, created_at DESC)
   - comments_round_created_idx ON comments (round_id, created_at)
   - rounds_user_created_idx ON rounds (user_id, created_at DESC)
   - rounds_created_idx ON rounds (created_at DESC)
   - follows_following_follower_idx ON follows (following_id, follower_id)
   - referrals_inviter_idx and the round_partners indexes already exist.

PART 3 — INTERNAL HELPERS
All have a pinned search_path (SET search_path = public), none is SECURITY DEFINER, and EXECUTE is revoked from PUBLIC, anon and authenticated. They only run inside the SECURITY DEFINER RPCs below, as the owner, so RLS doesn't apply and each one filters privacy itself.
- dogleg_card_zone(p_tz text) RETURNS text STABLE: the same zone check as get_weekly_cup. Defaults to 'America/New_York'.
- dogleg_card_week_of(p_at timestamptz, p_tz text) RETURNS date STABLE: date_trunc('week', p_at AT TIME ZONE p_tz)::date.
- dogleg_card_winter(p_week date) RETURNS boolean IMMUTABLE: extract(month FROM p_week + 3) IN (12,1,2).
- dogleg_card_letters(p_text text) RETURNS integer IMMUTABLE:
  length(regexp_replace(regexp_replace(left(coalesce(p_text,''), 300), '(^|[^A-Za-z0-9_])@[A-Za-z0-9_]{3,20}(?![A-Za-z0-9_])', '\1', 'g'), '[^[:alpha:]]', '', 'g')).
- dogleg_card_mentions(p_text text, p_username text) RETURNS boolean IMMUTABLE:
  - false unless p_username ~ '^[A-Za-z0-9_]{3,20}$';
  - otherwise left(coalesce(p_text,''), 300) ~* ('(^|[^A-Za-z0-9_])@' || p_username || '(?![A-Za-z0-9_])').
  - Both read only the first 300 characters, so a comment costs the same to check whatever its size (Back and Forth reads other golfers' comments, and the database doesn't limit their length; the app keeps them to 280).
- dogleg_card_counted(r public.rounds) RETURNS boolean STABLE: the counting-round rule from the rules section, including NOT dogleg_is_banned(r.user_id).
- dogleg_card_joined_at(p_user uuid) RETURNS timestamptz STABLE: coalesce(auth.users.created_at, profiles.created_at).
- dogleg_card_established(p_golfer uuid, p_viewer uuid, p_at timestamptz) RETURNS boolean STABLE: the established-golfer rule.
- dogleg_card_strokes(p_mark text) RETURNS int IMMUTABLE: par 0, birdie -1, eagle -2, ace -2, NULL 0.
- dogleg_card_tier(p_to_par int, p_signed boolean) RETURNS text IMMUTABLE: NULL if unsigned, otherwise 'lights_out' at -6 or better, 'red' at -4 or better, else 'signed'.
- dogleg_card_season_rules(p_season int) RETURNS jsonb STABLE: dogleg_card_rules() || the season's weekly_card_seasons.rules when it has a row (an ended season), else today's rules. NULL: today's.
- dogleg_card_title(p_red int, p_season int DEFAULT NULL) RETURNS text STABLE, by dogleg_card_season_rules(p_season): 'clubhouse_legend' at 20 or more, 'club_captain' at 10 or more, 'regular' at 3 or more, else NULL. (It replaces dogleg_card_title(int), which the file drops.)

PART 4 — dogleg_card_compute(p_user uuid, p_week date, p_tz text) RETURNS jsonb STABLE
BOUNDS AND EARLY EXITS
- v_from = dogleg_card_week_start(p_user, p_week, tz): p_week::timestamp AT TIME ZONE tz, or, when the week before is stored in another zone, where that week ended. v_to = (p_week + 7)::timestamp AT TIME ZONE tz (or where the week after starts, when that one is stored in another zone). winter = dogleg_card_winter(p_week).
- A banned golfer gets an all-blank card.
SIX INDEXED QUERIES, one per hole, exactly as in the rules
- TEE: from rounds r WHERE r.user_id = p_user, created_at in [v_from, v_to) AND dogleg_card_counted(r). Collect count(*), count(DISTINCT played_at::date), and bool_or(photo_url not blank).
- GALLERY:
  - Start from the caller's own comments in the week (comments_user_created_idx), joined to the round and its owner.
  - Owner ≠ p_user; the round is public and visible; the owner isn't banned.
  - EXISTS a follows row with follower_id = p_user and following_id = the owner.
  - r.played_at::date >= (c.created_at AT TIME ZONE tz)::date - (10, or 30 under winter rules).
  - The comment is not hidden and has 6 or more letters.
  - Collect array_agg(DISTINCT owner) (the hint skips friends already counted).
- ANSWERS:
  - My scoring comments m from v_from - 72h up to v_to, joined on the same round_id to comments a.
  - a.user_id ≠ me; a is a scoring comment; m.created_at < a.created_at <= m.created_at + 72h; a.created_at in [v_from, v_to).
  - The round is public and visible; its owner isn't banned.
  - (a.user_id = r.user_id OR dogleg_card_mentions(a.content, my username)).
  - dogleg_card_established(a.user_id, me, a.created_at).
  - Collect array_agg(DISTINCT a.user_id).
  - Done in one pass, not pair by pair: my scoring comments (letters checked once each) and their candidate answers on those rounds (letters and mention checked once each) go into one list in time order per round, and each answer is kept when my latest comment before it is no more than 72 hours older. Matching every pair cost (my comments) × (theirs): seconds on a 2,000-comment thread or a round spammed with 10,000 comments.
- WELCOME:
  - My scoring comments c in the week, on a round nr that is one of its owner N's first 3 rounds that aren't hidden or entered after the fact, by (created_at, id), and nr itself not entered after the fact (dogleg_card_backdated).
  - nr.created_at <= dogleg_card_joined_at(N) + 30 days; nr.created_at >= c.created_at - (7, or 30 under winter rules).
  - nr is public and visible; N ≠ me; N isn't banned.
  - Fewer than 5 distinct commenters (not N, not me, not hidden) before my first comment on nr.
  - NOT EXISTS a scoring comment of mine on any of N's rounds with created_at < v_from.
  - Collect array_agg(DISTINCT N).
- PARTNERS:
  - My counting rounds created in [v_from - (posted_within_days + link_days + 4) days, v_to): 20 days with the defaults. Two counting rounds of the same game are posted less than posted_within_days + 3 days apart, and a link counts up to link_days after the later one, so with any tune both golfers' rounds are read; one day spare.
  - UNION of the two link directions through round_partners:
    - rp.round_id = mine AND rp.partner_id = t.user_id AND rp.partner_round_id = t.id;
    - rp.round_id = t.id AND rp.partner_id = me AND rp.partner_round_id = mine.
  - t is counted; t.user_id ≠ me; played within a day of mine.
  - Each pair of rounds counts at greatest(mine.created_at, t.created_at, rp.linked_at when it is no more than link_days (8) after both), the earliest of its rows; that time must be in [v_from, v_to).
  - dogleg_card_established(t.user_id, me, that time).
  - Collect array_agg(DISTINCT t.user_id).
- FRIEND:
  - joined = count of referrals with inviter_id = me, created_at in the week, and the invitee not banned.
  - aces = invitee ids whose first counting round (LATERAL ... ORDER BY created_at, id LIMIT 1) falls in the week and was posted no later than referrals.created_at + 30 days.
  - Exclude any invitee in the ace_ids of one of my other weekly_cards rows (week_start <> p_week, so a later week stored first also counts).
MARKS AND TOTALS (thresholds from dogleg_card_rules())
- tee: birdie if days >= 2 or photo; else par if there is at least 1 round.
- gallery: birdie at 3; par at 1.
- answers: eagle at 3; birdie at 2; par at 1.
- welcome: birdie at 2; par at 1.
- partners: eagle at 3; birdie at 2; par at 1.
- friend: ace if any aces; else par if joined >= 1.
- thru = number of marks set; to_par = sum of strokes; signed = thru >= (2 under winter rules, else 3); tier = dogleg_card_tier.
RETURNS
{"week_start","winter","thru","to_par","signed","tier",
 "holes":[{"key":"tee","mark":..,"n":rounds,"days":d,"photo":bool},
          {"key":"gallery","mark":..,"n":k,"ids":[..]},
          {"key":"answers","mark":..,"n":k,"ids":[..]},
          {"key":"welcome","mark":..,"n":k,"ids":[..]},
          {"key":"partners","mark":..,"n":k,"ids":[..]},
          {"key":"friend","mark":..,"n":joined,"ids":[ace invitee ids]}]}

PART 5 — SETTLING AND SEASONS
- dogleg_card_settle(p_user uuid, p_now timestamptz DEFAULT now(), p_last_only boolean DEFAULT false) RETURNS integer VOLATILE (number of rows written):
  1. Return 0 for NULL, banned, or a disabled feature.
  2. PERFORM pg_advisory_xact_lock(hashtext('dogleg_card:' || p_user)).
  3. tz = stored tz or 'America/New_York'. cur = week_of(p_now, tz). last = cur - 7.
     - The season before has ended: ended = greatest(year of cur's Thursday, year of now in the stored zone) - 1, so from 1 January on (not only from the new season's first Monday). If weekly_card_seasons has no row for it, store {titles, tag_cards, tag_cards_winter} from dogleg_card_rules() for it (ON CONFLICT DO NOTHING), under pg_try_advisory_xact_lock(hashtext('dogleg_card_seasons')), so a read never waits for another one doing it. Every read does this; the first one on or after 1 January stores it.
  4. floor = greatest(backfill_from, week_of(dogleg_card_joined_at(p_user), tz), cur - 7*26, settled_through + 7). In p_last_only mode floor = greatest(last, backfill_from, account week).
  5. For each week w from floor to last, stepping 7 days, with no existing row: INSERT the compute result, with ids stripped from holes, welcomes = welcome n, ace_ids = friend ids, foursome = partners n >= partners_eagle (3), plus season, month and winter from w + 3. ON CONFLICT DO NOTHING.
  6. Unless p_last_only: upsert weekly_card_state.settled_through = greatest(existing, last).
  7. p_now exists so the tests can time-travel.
- dogleg_card_season(p_user uuid, p_season int) RETURNS jsonb STABLE. Built from weekly_cards with that season and NOT voided, graded with dogleg_card_season_rules(p_season) (today's numbers while the season is under way, the stored ones once it has ended):
  {"year","signed","red" (tier red or lights_out),"lights_out","best":{"to_par","week_start"}|null,"title","next_title":{"key","at","to_go"}|null,
   "tags":[{"month","tier" (best tier that month),"winter"}]}
  A tag is earned when the month's signed count >= 2 (1 for months 12, 1 and 2), tag_cards and tag_cards_winter.

PART 6 — APP RPCs (all SECURITY DEFINER, SET search_path = public)
1. get_weekly_card(p_tz text DEFAULT 'America/New_York') RETURNS jsonb VOLATILE
   - auth.uid() NULL → RAISE 'Sign in first' (42501). Disabled or banned → {"enabled": false}.
   - Steps:
     1. Lock the caller's state row FOR UPDATE. With no row: insert (uid, zone(p_tz), week_of(now(), zone)).
     2. Settle with the stored zone.
     3. The zone lock. If zone(p_tz) differs from the stored zone, a new week has started in the stored zone (tz_week is NULL or week_of(now(), stored zone) > tz_week), and week_of(now(), new zone) > settled_through (never back into a week that is already settled), adopt the new zone with tz_week = week_of(now(), new zone) and settle again. Otherwise advance tz_week only when the browser's zone is the stored zone and a new week has started. A different zone held back (west of here on Sunday evening, when its own week hasn't ended yet) leaves the lock alone, so the first read after its own Monday adopts it. (Locking the old zone at that Sunday-evening read would keep it all week, and again every week the golfer first opens the app on a Sunday evening.)
     4. Compute this week live.
   - Returns:
     {"enabled":true,"week_start":"2026-11-30","ends_at":"<next Monday 00:00 in tz, timestamptz>","tz":"America/Chicago","winter":true,
      "rules":{"sign_needed":2,"sign_needed_winter":2,"red_at":-4,"lights_out_at":-6,
               "gallery_birdie":3,"answers_birdie":2,"answers_eagle":3,"welcome_birdie":2,"partners_birdie":2,"partners_eagle":3,
               "posted_within_days":8}
              (sign_needed is this week's: the winter number in a winter week; sign_needed_winter is always the winter number (sign_holes_winter), so the How-it-works sheet can say winter needs fewer holes only when it does; every other number is dogleg_card_rules()'s, so the app's copy follows a tune; posted_within_days is for the post-round screen's "can this round count?"),
      "holes":[{"key","mark","n","days"?,"photo"?,"who":[≤3 usernames for answers/partners/friend, else []],
                "next":{"mark","need"}|null}] × 6 in order tee, gallery, answers, welcome, partners, friend,
      "thru","to_par","signed","tier",
      "last_week":{"week_start","thru","to_par","tier","holes":[{"key","mark"}],
                   "news":{"card_pr":bool,"new_tag":month|null,"new_title":key|null}} | null,
      "friends_in_red":[{"user_id","username","avatar_url","to_par","tier"}] (≤5, best first),"friends_in_red_count":n,
      "season":<dogleg_card_season for the current week's season>,
      "hints":{"follows":n,
               "friend_round":{"round_id","short_code","username"}|null,
               "new_golfer_rounds":[{"round_id","short_code","user_id","username","avatar_url","commenters"}] (≤3)}}
   - The next ladder for each hole:
     - tee: none→{par,1}, par→{birdie,1}
     - gallery: none→{par,1}, par→{birdie,3-n}
     - answers and partners: none→{par,1}, par→{birdie,2-n}, birdie→{eagle,3-n}
     - welcome: none→{par,1}, par→{birdie,2-n}
     - friend: none→{par,1}, par→{ace,1}
     - the top mark → null
   - last_week is null when last week is unsigned or voided. Its news:
     - new_title: the title counting red cards through last week differs from the title before it;
     - new_tag: last week's month reached its tag threshold exactly with that card;
     - both by the numbers of last week's season (dogleg_card_season_rules), since a season's last week is revealed in the next season;
     - card_pr: to_par is below every earlier signed card's, and at least one earlier signed card exists.
   - friends_in_red reads stored rows only, for golfers the caller follows, not banned, with week_start = cur - 7, tier red or lights_out, and NOT voided. It doesn't settle anyone.
   - Hints, public non-hidden rounds of non-banned golfers only:
     - Only rounds where a comment from the caller would still raise the hole, so a button never leads to a comment that can't score.
     - friend_round: the newest round by someone the caller follows, played within 10 days (30 under winter rules), not commented on by the caller, by a friend not already counted on this week's Gallery; null when every such friend already counts;
     - new_golfer_rounds: new golfers' rounds created within 7 days (30 under winter rules) that have fewer than 3 commenters (fewer than first_commenters, if that is tuned below 3) and that the caller hasn't commented on, by new golfers who would still count for the caller (not welcomed this week, not in any stored card's welcome_ids, no scoring comment from the caller on their rounds before this week), one round per new golfer (fewest commenters, then newest), ordered by commenters ascending, then created_at descending. The round can be any of the golfer's first 3 rounds that aren't hidden or entered after the fact (and isn't entered after the fact itself), up to 30 days old under winter rules.
2. get_card_book(p_user_id uuid DEFAULT NULL) RETURNS jsonb VOLATILE
   - target = coalesce(p_user_id, uid). Signed out → 42501. Disabled → {"enabled": false}.
   - Settling: a full settle when target = uid; otherwise the target's last week only.
   - past_titles: each earlier season's title by that season's numbers (dogleg_card_title(red, season)), so a tune never takes one away.
   - Returns:
     {"enabled":true,"is_me":bool,"season":2026,"signed","red","lights_out","best","title",
      "past_titles":[{"season","title"}] (newest first, only non-null),"tags":[..],"full_bag":bool,
      "card_pr":{"to_par","week_start"}|null (lifetime),"aces" (sum of cardinality(ace_ids)),"welcomes","foursomes","lights_out_total",
      "last_week":{"to_par","tier"}|null (only red or lights_out, not voided; drives the ring and chip),
      own only: "ace_names":[usernames],"next_title":{..}|null,"this_week":{"thru","to_par","tier"}}
   - A banned target gives all zeros, empty arrays and nulls. The response never contains weekly hole details or round or comment ids.
3. get_card_flair(p_user_ids uuid[]) RETURNS jsonb VOLATILE
   - Uses the first 100 distinct non-null ids and skips banned golfers.
   - For ids with no stored row for their last week (in their stored zone, else New York), settles that week only, for at most 10 per call, in the order given, and starts no new one after flair_settle_ms (1 second). The rest show on a later read.
   - Returns {"<uuid>":{"tier":"red"|"lights_out","to_par":-4}}. Disabled → {}.
4. void_weekly_card_admin(p_user_id uuid, p_week_start date) RETURNS jsonb
   - IF NOT is_admin() THEN RAISE 'Admins only' (42501).
   - UPDATE weekly_cards SET voided = true. Returns {"voided": n}.

PART 7 — GRANTS
- REVOKE EXECUTE on every dogleg_card_* function FROM PUBLIC, anon, authenticated.
- For the 4 RPCs: REVOKE FROM PUBLIC, anon, then GRANT EXECUTE TO authenticated.
- Report rows: tables (weekly_cards, weekly_card_state, weekly_card_seasons), launch_week and backfill_from, enabled, done.

DOCS
- /home/user/dogleg/database/README.md gets a weekly_card.sql section:
  - run after social_growth.sql;
  - checks: SELECT value FROM app_settings WHERE key = 'weekly_card'; SELECT count(*) FROM weekly_cards;
  - the kill switch: UPDATE app_settings SET value = jsonb_set(value,'{enabled}','false') WHERE key = 'weekly_card';
  - rollback: drop the 4 RPCs and the dogleg_card_* helpers, drop the three tables, delete the app_settings key;
  - the read-only tuning query.

TESTS (/home/user/dogleg/database/tests)
- Test data:
  - Rounds are inserted with session_replication_role = replica, setting holes_played, differential and created_at directly, like test_growth_70.
  - Users are backdated by updating profiles.created_at and auth.users.created_at.
  - Holes are checked by calling dogleg_card_compute(user, week, tz) as the owner, and settling by calling dogleg_card_settle(user, p_now) with fixed weeks.
- test_card_10_solo.sql:
  - Tee: private, hidden, backdated by 9 days, a 12-hole partial, a rejected 18 (total 72 with a null differential) → blank; a pending nine and a 165 count; a photo gives birdie; two days give birdie; the same day twice is par; created_at outside the week doesn't count.
  - Gallery: an unfollowed owner, your own round, "gg" or emoji-only, a hidden comment, a private round or banned owner, and an 11-day-old round in season all give 0, while a 25-day-old round counts under winter rules; 10 comments on one friend = 1; 3 friends = birdie; no eagle. The hint skips a friend already cheered this week (and is null when every friend with a recent round counts).
- test_card_20_answers.sql:
  - Count: an owner reply; an @mention reply on your own round.
  - Give 0: a later comment with no mention on your own round; an answer after 72 hours; an answer before your comment; an answerer whose account is 3 days old, who has no counting round, who is followed only by you, or who is banned; a private round.
  - 3 golfers = eagle; an answer that lands the next Monday counts in the next week.
- test_card_30_welcome.sql: a 4th round = 0; an account 31 days old at the time of the round = 0; the 6th commenter = 0; a golfer you already commented on last week = 0; reactions = 0; winter look-back; 2 = birdie. The "Say hi" hint never offers a new golfer you said hi to before this week, welcomed this week, or welcomed on a stored card; one round per new golfer; a comment this week that didn't count doesn't rule a golfer out; following the hint scores; with first_commenters tuned to 2, a round with 2 commenters isn't offered.
- test_card_40_partners_friend.sql:
  - Partners: links in both directions count once; a name-only tag = 0; an unlinked golfer = 0; a non-established partner = 0; credit goes to the later round's week; a link made later counts in its own week for both golfers, once (within 8 days of both rounds; later than that, the rounds' week); the link time is the server's, set and cleared by trg_dogleg_partner_linked_at; a partner who links after your week was stored (set_round_partners, then link_partner_round) still scores for both, this week; a private partner round = 0; 3 = eagle and foursome; with posted_within_days and link_days both tuned to 10, a pair posted 10 days apart and linked 10 days later credits both golfers; posted_within_days tuned to 3 leaves the link window at 8; a rules statement without link_days gets 8.
  - Friend: a join = par; a first counting round within 30 days = ace; 31 days = 0; a private first round then a public one = ace on the public one; an invitee whose ace was already counted never aces again; a banned invitee = 0.
- test_card_50_settle.sql:
  - Tier boundaries: -3 is signed, -4 red, -6 Lights out. Signing at 3 in season and 2 in winter.
  - Winter and season decided by the Thursday: the week of Dec 28 2026 is season 2026, month 12.
  - Idempotent: settling twice gives the same rows; empty weeks are stored.
  - Floors: backfill_from, account creation, the 26-week cap.
  - p_last_only leaves weekly_card_state untouched; voided rows are excluded.
  - The zone lock: a new zone mid-week is ignored and adopted the next week; moving west, a first read on Sunday evening in the new zone doesn't lock the old one, and the new zone is adopted at the first read after its own Monday.
  - News: title, tag and PR.
  - Seasons: a tune re-grades the season under way; the first read on or after 1 January stores the ended season's numbers (a read on New Year's Day, while the week of Dec 28 2026 is still 2026's, stores 2026; a tune on Jan 2 doesn't take 2026's title away), so raising the title and tag bars later keeps its title, tags and last reveal as they were; struck cards still drop out.
  - Applying the file twice keeps the launch settings; the kill switch works.
- test_card_60_privacy.sql:
  - authenticated and anon can't SELECT, INSERT, UPDATE or DELETE the three tables (0 rows or 42501).
  - Signed-in golfers can't read round_partners.linked_at (also after social_growth.sql runs again), only the other columns.
  - Internal functions give 42501 for authenticated; anon can't call the RPCs.
  - Someone else's book has no ace_names, next_title or this_week; a banned target gives zeros.
  - Private rounds never score, the owner's own included; hints never include private, hidden or banned rounds.
  - void requires an admin.
- test_card_90_perf.sql (same timing pattern as test_stats_90_perf.sql):
  - Seed 300 golfers, 3,000 rounds and 10,000 comments over 8 weeks.
  - Limits: first get_weekly_card with 5 weeks to settle under 400 ms, then under 100 ms; get_card_flair with 100 ids (10 settles) under 500 ms, then under 60 ms.
- test_card_92_busy_threads.sql: Back and Forth on a 5 × 400-comment thread, on a round spammed with 10,000 comments, and on one with 20 comments of a megabyte each @mentioning the golfer: a week under 300 ms, the ring calls that settle them under a second, the same answers as the pair-by-pair rule on a mixed thread, and the ring call's time budget.
- Run the column-type variants from the tests README.

## App plan

(All paths are under /home/user/dogleg/frontend/src. Follow the existing patterns: services never throw, localStorage is always inside try/catch, comments are plain English.)

NEW: services/cardService.js
- Imports supabase, isMissingFunction (growthService) and browserTimeZone (leaderboardService).
- Module state: featureMissing (like partnersService), lastCard, lastCheckAt.
- (After launch) a kept one-off read (the post-round screen's) also announces 'dogleg:card-updated', so the top-bar chip and its sheet show the round just posted.
- Exports resetCardService() for the tests.
- getWeeklyCard({ timeZone = browserTimeZone(), remember = false })
  - Returns { data: normalizedCard | null, error }.
  - error.missing sets featureMissing, and from then on it returns { data: null, error: { missing: true } } without calling.
  - An answer with enabled: false gives data null.
  - remember stores lastCard. Once there is a lastCard, every later successful read replaces it, the post-round screen's one-off read included. Otherwise a comment after posting a round would be measured against the card from before the round, and its toast would repeat the round's Tee It Up mark. A slower, older read never replaces a newer card, and a one-off read that was on its way when the golfer signed out is never stored. (The shared read, services/weeklyStore.js, is kept even across forgetCard: AppShell calls it just after the new golfer's top-bar chip has started its first read. It was the Feed strip's read at launch.)
  - lastCard is cleared by forgetCard(), which AppShell calls whenever the signed-in user changes, including when the shell first shows after a sign-in (signing out and in by email doesn't reload the page), so a new golfer's comments are never measured against the last golfer's card.
- getCardBook(userId = null)
  - Calls get_card_book with { p_user_id } only when userId is given.
  - Returns { data: normalizedBook | null, error }.
- getCardFlair(userIds)
  - Dedupes and keeps uuids only, in chunks of 100 with Promise.all.
  - Returns { data: { [userId]: { tier, to_par } }, error }. data is {} on any error or when missing.
- checkProgress()
  - Returns without doing anything if featureMissing, if there is no lastCard, or within 3 seconds of the previous check.
  - Otherwise it re-reads the card, sets lastCard (unless a newer read already did), and dispatches window CustomEvent 'dogleg:card-updated' (detail: the newest card read so far, never an older one).
  - If progressDelta(prev, next) is set, it also dispatches 'dogleg:card-progress' (detail: delta). prev is the card from before the comment, so the toast still shows when the Feed's own re-read came back first.
  - Checks can overlap (a slow reply, then a comment 3 seconds later). A check that comes back after a newer check says nothing at all: the newer one has already redrawn the chip and shown any toast, and the older card would put a hole just earned back to blank.
- Normalizers (exported): normalizeWeeklyCard, normalizeCardBook, normalizeFlair.
  - Six holes always, in HOLES order. Marks only par, birdie, eagle, ace or null. n is an int of 0 or more. who is an array of strings. next is {mark, need} or null.
  - rules defaults to {sign_needed: winter ? 2 : 3, red_at: -4, lights_out_at: -6, gallery_birdie: 3, answers_birdie: 2, answers_eagle: 3, welcome_birdie: 2, partners_birdie: 2, partners_eagle: 3, posted_within_days: 8}; each one the answer sends replaces its default. The post-round screen's "can this round count?" (roundMayCount, for the Tee It Up line and the Playing Partners line) uses the card's posted_within_days, so a tuned window shows up there too. sign_needed_winter is kept only when the answer sends it (no default), so the How-it-works sheet promises fewer holes in winter only when the database says so.
  - last_week, friends_in_red, season and hints are checked field by field.
- Test: services/cardService.test.js. Covers normalization, missing → hidden and remembered, disabled → null, flair chunking and {} on error, and checkProgress dispatching only on improvement and only with a remembered card, and an older check that lands after a newer one saying nothing.

NEW: utils/weeklyCard.js (pure functions)
- HOLES: [{key:'tee',number:1,name:'Tee It Up',together:false},{key:'gallery',2,'Gallery',false},{key:'answers',3,'Back and Forth',true},{key:'welcome',4,'Welcome Committee',false},{key:'partners',5,'Playing Partners',true},{key:'friend',6,'Bring a Friend',true}]
- Label and value maps:
  - MARK_STROKES {par:0, birdie:-1, eagle:-2, ace:-2}
  - MARK_LABELS {par:'Par', birdie:'Birdie', eagle:'Eagle', ace:'Hole-in-one'}
  - TIER_LABELS {signed:'Card signed', red:'In the red', lights_out:'Lights out'}
  - TITLE_LABELS {regular:'Regular', club_captain:'Club Captain', clubhouse_legend:'Clubhouse Legend'}
- Formatting:
  - formatToPar(n): 'E', '−3' (U+2212) or '+1'.
  - thruText(card): '−2 thru 3'.
  - weekRange('2026-11-30') → 'Nov 30–Dec 6', 'Dec 7–13', 'Dec 28–Jan 3'. It parses the y-m-d parts by hand and never uses new Date('yyyy-mm-dd').
- Copy builders: collapsedSummary(card); holeStepText(hole, card) → { text, sub, cta: { kind: 'add_round'|'find_golfers'|'round'|'invite', to } | null } (exact copy in surfaces_and_copy); revealLines(card) → { headline, news, friends }. (shareText was removed on Dec 3 2026: the reveal shares the invite link alone.)
- shouldShowReveal(card, seenWeekStart, now): true when last_week.tier is set, seenWeekStart !== last_week.week_start, and now is before local midnight on the Thursday of card.week_start.
- progressDelta(prev, next): the first hole in HOLES order whose mark improved (null < par < birdie < eagle/ace), plus tierChange. Returns null when nothing improved. progressToastText(delta) builds the toast copy.
- Rings: ringClass(tier) → 'ring-2 ring-offset-2 ring-red-600' | 'ring-2 ring-offset-2 ring-amber-400' | ''; ringLabel(flair).
- Storage keys and helpers in try/catch:
  - cardOpenKey(id) = 'dogleg_weekly_card_open:<id>'
  - cardRevealKey(id) = 'dogleg_weekly_card_reveal:<id>'
  - cardIntroKey(id) = 'dogleg_weekly_card_intro:<id>'
  - (Later) cardSeenKey(id) = 'dogleg_weekly_card_seen:<id>' (what the chip's sheet last showed this week, JSON: { week, marks, signed, tier, reveal }) and thisWeekHiddenKey(id) = 'dogleg_this_week_hidden:<id>' (the time, in ms, a hidden "This week" card shows again).
  - (Later) when storage is blocked (private browsing, or full), each of these is kept in memory for the page load instead, so a ×, a dismissed reveal or the intro still lasts until a reload (the "This week" card and the sheet's strip are drawn afresh often). forgetCardMemory() clears it for the tests (resetWeeklyStores calls it). firstRevealShow(userId, week) is true once per golfer and week per page load: card_reveal_shown uses it.
- (Later) the chip and the Feed's "This week" card: scoreInWords, chipLabel, cardSeenFrom, cardImprovedSince, chipHasNews, thisWeekCardLine (CARD_LINE_LABEL), THIS_WEEK_INTRO, revealFeedLine, thisWeekHiddenUntil.
- (Later) utils/scrollLock.js: lockBodyScroll() returns an unlock function; the page scrolls again only when every lock is released. ModalShell, WeeklySheet and YearRecap use it. Test: utils/scrollLock.test.js.
- Test: utils/weeklyCard.test.js. Covers every copy branch, weekRange across months and years, the reveal on Mon/Wed/Thu boundaries, progressDelta, and ring classes.

NEW: services/weeklyStore.js (added when the card moved out of the top of the Feed)
- One shared copy of this week's card and one of the Cup, per golfer, so the chip, the sheet and the Feed's "This week" card always show the same thing. loadWeeklyCard / loadWeeklyCup(userId, { key, force }): with neither, read only if nothing was asked yet; key (the Feed's refresh number) reads again only when it's higher than the last; force (the sheet opening, for the Cup) always reads. useWeeklyCard / useWeeklyCup(userId) give { status, card | cup } (status idle, loading, ready, failed or missing). A failed refresh keeps the copy; a failed first read is tried once more for a refresh number (the next ask with a key); missing stops asking until a reload; another golfer starts from nothing (cardService.forgetCard, called before their first read starts); 'dogleg:card-updated' replaces the card. forgetWeeklyStores() when the shell closes (it calls cardService.forgetCard too); resetWeeklyStores() for the tests. Test: services/weeklyStore.test.js.

NEW COMPONENTS
- components/WeeklyCardChip.js, components/WeeklySheet.js (WeeklySheetProvider, useWeeklySheet) and components/ThisWeekCard.js: see "Where it shows", 1) to 3). Tests: WeeklyCardChip.test.js, WeeklySheet.test.js, Feed.thisWeek.test.js, AppShell.weeklyChip.test.js.
- components/CardRing.js: ({ flair, children, className = '' })
  - Without a red or lights_out tier it returns children untouched, with no wrapper.
  - Otherwise: <span className="inline-flex rounded-full {ringClass}" title={ringLabel}>{children}<span className="sr-only">{ringLabel}</span></span>.
- components/HoleMark.js: ({ number, mark, size = 'sm' | 'md', name }), drawn as described in surfaces_and_copy, with an aria-label.
- components/CardHowItWorks.js: ({ card, onClose, inSheet }), a ModalShell with the exact copy, its numbers from card.rules (howtoParagraphs(card), howtoRules(card)). The strip passes its card, and inSheet in the sheet mode (the panel gets data-weekly-sheet). A dialog labelled by its title (ModalShell labelledBy), with focus moved in on open and back on close (ModalShell focusOnOpen). Test: components/CardHowItWorks.test.js (the default copy, tuned bars, the winter line, its name and focus).
- components/WeeklyCardStrip.js: ({ mode = 'feed' | 'sheet', refreshKey = 0, active = true }) (mode added later; see "Where it shows", 4))
  - active is the Feed's: false while the app shell keeps the Feed mounted but hidden. It closes the How-it-works sheet (a portal into <body>), so leaving the Feed never leaves it over the next page.
  - The card comes from useWeeklyCard(userId) (services/weeklyStore.js), not its own state. Its own state: open (from cardOpenKey; default collapsed; feed mode only), howto, revealSeen (from cardRevealKey), copied, and the intro's state.
  - Loading: the shared copy (services/weeklyStore.js). Feed mode asks for a read on userId and refreshKey; the sheet only shows the copy the top bar read. A failed refresh keeps the last good card.
  - Renders null when: there's no data, the feature is missing or disabled, or (feed mode only; never in the sheet) GettingStarted is active (isNewAccount(user) && !readGettingStartedState(user.id)). It listens for 'dogleg:getting-started', so hiding or finishing the checklist shows it at once.
  - Display states:
    - Reveal: when shouldShowReveal holds.
    - Intro: when cardIntroKey isn't set; set it on first render, and render expanded that once.
    - Otherwise collapsed or expanded, plus the How-it-works sheet.
  - CTAs use react-router Link. The invite CTA is the existing InviteButton, with onShared calling markInviteShared.
  - trackEvent for all the analytics events.
  - Test: components/WeeklyCardStrip.test.js. Covers: nothing rendered when missing, disabled, failed or GettingStarted active; each collapsed summary; toggle remembered; intro shown once; reveal shown once per week and dismissal stored; hidden after Wednesday; share falls back to the clipboard; the winter line; the follows = 0 Find golfers CTA; 'dogleg:card-updated' updates the strip. The sheet mode is covered in WeeklySheet.test.js (always open, the reveal above the card, the intro, every row and button, How the card works, the Card Book, no Getting started gate).
- components/CardBook.js
  - Default export CardBook({ book, own = false }), plus exported CardTitle({ book }) (the season pill) and LastWeekChip({ book }).
  - Purely presentational; root id="card-book".
  - When own and window.location.hash === '#card-book', it calls scrollIntoView on mount.
  - Renders null when there's no book, or signed = 0 with no past_titles and no card_pr.
  - Test: components/CardBook.test.js. Covers own vs someone else's (ace names and progress only on your own), nothing drawn for empty, tag colours and the ❄️ months, Full Bag, never "0 cards".

EDITS
- components/Feed.js:
  - (Now) the Feed starts with rounds: no strip and no Cup above them. <ThisWeekCard refreshKey={checklistKey} /> goes once after the 4th round (THIS_WEEK_AFTER) in the non-empty branch, and the Feed reads the card again (loadWeeklyCard with its refresh number) on every refresh while its list is on screen. (At launch it rendered <WeeklyCardStrip> directly above <WeeklyCupCard> here.)
  - In formatFeedPage, add cardService.getCardFlair(uniqueAuthorIds) to the Promise.all with partners. The ids are every round.user_id on the page, your own included. Set card_flair: flair[round.user_id] || null on each round.
  - In addComment, after a successful save: cardService.checkProgress() (fire and forget).
  - Test: components/Feed.weeklyCard.test.js (the Feed starts with rounds, the card read once and on each refresh, one flair call per page, a missing function means no card and no rings), Feed.weeklyCup.test.js and Feed.thisWeek.test.js. The other Feed*.test.js files stand in for ThisWeekCard.
- components/RoundCard.js: wrap the 36px author avatar div in <CardRing flair={round.card_flair}>. Test: components/RoundCard.cardRing.test.js.
- components/UserProfile.js:
  - State cardBook, loaded with cardService.getCardBook(profileUser.id) once profileUser loads (reset on a profile change).
  - CardRing around the avatar; LastWeekChip and CardTitle on one wrapping row under full_name (like Profile.js), drawn only when one of them has something to show.
  - <CardBook book={cardBook} /> between the header card and ProfileStatsCard.
- components/Profile.js: getCardBook(null); CardRing around AvatarUpload; LastWeekChip and CardTitle under @username; <CardBook own book={cardBook} /> after the recap link.
- components/PostRoundModal.js:
  - On mount, getWeeklyCard() without remember. After a successful photo upload, read it again.
  - Show the tee line under AchievementBadges and the partner line under the "Who'd you play with?" heading, only when the card loaded and roundMayCount(round).
  - Update PostRoundModal tests if a query breaks.
- components/SingleRound.js: after a successful saveComment (line ~531), call cardService.checkProgress().
- components/AppShell.js:
  - (Later) WeeklySheetProvider around the shell, WeeklyCardChip first on the header's right side, the phone-width header (see "Where it shows", 1)), and forgetWeeklyStores() when the shell closes.
  - useEffect listener for 'dogleg:card-progress' sets cardToast.
  - Render <ShellToast key="card" message={progressToastText(cardToast)} onDismiss=...> as the LAST option in the existing toast chain.
  - trackEvent('card_progress_toast').
- utils/commentStarters.js: the question-chip guarantee, with commentStarters.test.js updated. (Later removed along with all the comment chips; see 11).)

DOCS
- /home/user/dogleg/docs/ai_context.md: the Feed top, the new RPCs and cardService, the localStorage keys.
- /home/user/dogleg/docs/feature_ideas.md: move this to "Built".

CUT LINE if the pass runs long, in this order: (1) the AppShell progress toast and checkProgress, (2) the PostRoundModal lines, (3) the question-chip guarantee. The strip, the rings, the Card Book and the reveal are the core and stay.

## Not in this version

- Bell notifications for card results, and web push. Without push, a bell item would only appear while the golfer is already looking at the reveal, and it would need notification-type changes in social_growth.sql.
- Rings anywhere other than round-card author avatars and profile headers: Cup rows, comment authors, follower lists, search. No flair next to names.
- Any card leaderboard, card comparison or "who missed" list. Streaks or runs of any kind.
- Showing per-hole stroke numbers or hole pars. Holes are only par, birdie, eagle or ace.
- Reactions as a scoring action.
- A rotating monthly bonus hole, or the same shared weekly quests for everyone. This is the later lever against novelty fade; keep the rules stable for at least one season so titles mean something.
- Rare or permanent pins: Recruiter, Ambassador, Club Captain recruiting tiers; The Starter retention pin (pays when a welcomed newcomer posts a second round); Career Day; Course Collector; Ace.
- A Card Book slide in /recap, and a share image. The share is text only.
- An admin UI for card stats and tuning, and moderation tooling beyond void_weekly_card_admin. There is only a read-only SQL snippet in database/README.md.
- (Done after launch, in a different shape: the top of the Feed did feel crowded, so the card and the Cup moved to the top-bar chip, the "This week" sheet and one compact "This week" card after the 4th round.)
- Settling other golfers' older weeks from someone else's read. Others' reads only settle last week.
- Backfilling more than the 4 weeks before launch.
- In-thread "reply to score" hints, comment-box placeholder changes, and the "that answer scores on @mike's card" toast.
- A setting to hide my card from my profile.
- Separate winter rules for the Southern Hemisphere or locations with year-round golf.
- Grouped notifications (roadmap #1). It becomes more urgent if comment volume rises, but it's a separate build.

## How this design was chosen

BASE: THE WEEKLY CARD
All three judges ranked it the strongest overall:
- commenting 9/8/9
- golf fit and fairness 9/8/9
- posting 8/7/8
Its golf-native frame ("−3 thru 4", no bogeys, a blank hole costs nothing) can't shame anyone, and it covers posting, commenting, conversation, welcoming, partners and invites in one glanceable object. It keeps the judges' favourite ideas:
- Back and Forth credits the golfer who was answered, never the one answering.
- Welcome Committee builds roadmap #3 with first-5 and fewer-than-3-commenter limits.
- Partners only score through linked rounds, so every tag is a reason for the friend to post.
- The hole-in-one fires on the invitee's first round, not their sign-up.
- The next-week ring is the right size of flair.
- The bag tags and titles give 6+ months of depth without a streak.
- The Wordle share always ends with the /join link.
- Settle-on-read uses an advisory lock, ON CONFLICT and p_now, so it is testable with no cron.

FATAL FLAWS FIXED
1. Ring inflation from solo play (judges 1, 2, 3)
   - Solo holes now cap at birdie, so they total at most −3, and the red ring starts at −4. Red always needs a stroke from a together hole (two golfers answering you, two linked partners, or an invitee's first round), and Lights out (−6) needs three.
   - The Welcome par is a scoring comment, not a reaction tap.
2. Weak sock-puppet gate. Grafted from Pins and Clubhouse: the established-golfer gate on every together-hole counterparty:
   - account at least 7 days old;
   - a prior counting round;
   - an outside follower;
   - not banned.
3. Back and Forth rule (c) let an owner farm their own round. It is removed: on your own round only @mention replies count, and answers must be from the owner or @mention you (Pins' tightest reply definition).
4. Heavy rules. The pars 4-4-5-3-4-3 and the stroke arithmetic are gone. It is just E / −1 / −2, with one line: "Eagles need company."
5. Easily dodged repeated-words rule. It is dropped. Gallery's cap (3 distinct friends, one stroke) makes dodging it pointless.
6. Settling inside other people's Feed loads. Others' reads now settle only that golfer's last week, at most 10 per call, write only the frozen row, never notifications, and never fail the Feed (the missing-function pattern).
7. The fragile reactions.created_at dependency is removed.
8. Notification-type drift. With no notification at all, social_growth.sql isn't touched.
9. Custom courses and pending nines count. The counting-round rule uses holes_played and rejects only true typos, never "differential IS NOT NULL".
10. Feed crowding. The strip was collapsed by default (Cup height), hidden during Getting Started, and the reveal showed only Monday to Wednesday. After launch that still pushed the first round almost off a phone's first screen, so the card and the Cup moved to a top-bar chip, a "This week" sheet and one compact card after the 4th round.

GRAFTED FROM THE OTHER DESIGNS
- Clubhouse:
  - all tuning numbers in one function, recomputed lazily;
  - launch from history (the 4 weeks before launch, so nobody starts empty);
  - top status mathematically needs friends;
  - the question chip, because questions get answers (later removed with all the comment chips);
  - permanent past-season titles.
- Pins:
  - the established gate;
  - the per-week time-zone lock;
  - the app_settings kill switch;
  - an explicit cut line;
  - flair stays out of comments;
  - "only real activation scores": the ace.
- Foursome:
  - the cooperative "your answer scores on their card" framing;
  - Invite buttons on the empty friend hole;
  - acknowledgement goes to the person who acted, via the toast.

REJECTED
- Clubhouse's decaying flag next to every name: status anxiety, and the most pervasive surface.
- Foursome's run streak, binary cold-start reward, and roughly 7 triggers on hot write paths.
- Pins' rotating 11-quest scope, fakeable performance pins, and 2-week finalization loss.

KNOWN TRADE-OFFS
- Rings can lag until someone's Feed shows that golfer's round, or the golfer opens Dogleg.
- Golfers with few friends rely on Tee It Up, Welcome Committee and answers on discovery rounds.
- Winter cards are mostly social. That's intended, with 2-hole signing and 1-card bag tags.
- The thresholds (−4 red, titles at 3/10/20) are guesses. Tune them after 4 weeks with the README query. Raising a title or bag-tag bar re-grades the season under way, so it takes that title or tag away from golfers who have it this season; ended seasons keep theirs.
