# Dogleg growth plan: "Your round is already here"

*For the founder and the engineer, Dec 2, 2026. Made by a structured workflow: a code map, a usage-data brief, outside research (Nikita Bier's tbh/Gas, golf apps, Splitwise/Venmo/Strava/Wrapped), four competing plans (Bier-style, multiplayer, broadcast, funnel realist), a red-team judge and a synthesis. The counts-only query behind the numbers is `database/scoreboard/growth_snapshot.sql`.*

**Straight answer first:** no plan gets a 99-account web app "to #1" this winter, and Dogleg has no App Store listing to climb. What can be built is one loop that turns each posted round into 1-3 friends who already have something waiting for them. Realistic K this winter is 0.15-0.3 new golfers per posting golfer per month. That won't replace ads. It makes each ad-bought golfer worth about 1.2-1.4 golfers, and the extras arrive with their group, which is what keeps people around.

## 1. The big idea

Golf is played in groups of 2-4, mostly the same people every weekend, and every group already has a text thread. When Mike posts his round and names Jake and Dave, Dogleg gives him one link whose preview reads "mike logged your round at Rancho Park". Each friend taps his own name and claims his round. It is Gas's "someone picked you", except it's true, positive, and sent by a friend from his own phone. Each claim brings in a golfer who already follows someone, whose first round is linked to a friend's and gets answered, and who will be named again next Saturday. We win one foursome and one group chat at a time, starting in the states where it is golf season now: FL, AZ, TX, NV and southern CA.

## 2. The loops, ranked

**1. Claim your round (build first)**
- **What the golfer does:** He names friends in "Who'd you play with?", which already sits under the Dogleg Score. Then he taps **Send to the group chat**, which sends the link only. He can also send one person their own link.
- **What the friend sees:**
  - Preview: "mike logged your round at Rancho Park Golf Course".
  - Landing page: "Which one are you?", then "What did you shoot?", then "Claim my round". After sign-up, Add Round opens already filled in. He taps Post and his round is linked to Mike's.
- **Why it spreads:** It is about him, it comes from someone he played with an hour ago, and it never says "invite". Groups repeat every week.
- **Honest K:** 0.35 tag rate × 2 names × 0.45 sent and opened × 0.18 claim ≈ 0.06 per round. That is about 0.17 per posting golfer per month (range 0.03-0.3), or **2-6 claimed golfers in the first 30 days**.
- **Build:** About 7 days (section 6).
- **Founder rules:**
  - The share sends the URL only, which retires today's canned partnerShareText.
  - It stores only first names, token-gated, removable without an account, and expiring after 30 days. No non-user scores are stored.
  - The claimer taps Post himself.
  - It adds no new notification type.

**2. Your group comes with you (activation fixes that feed loop 1)**
- **What the golfer does:**
  - Tags his group inside score entry, right above Post, and later from the card menu ("Tag your group").
  - Confirms his email with a 6-digit code in the same tab, so a pending invite, claim or reaction survives.
  - If someone he invited posts a first round, he gets one note telling him.
- **Why it matters:** 62% of ad sign-ups don't post in week 1, 12 of 99 accounts never confirmed, and tags are lost when the post-round screen closes.
- **Honest K:** It amplifies loop 1. Moving "posted within 7 days" from 38% to 50% adds about 1.2 posters per 10 ad sign-ups, and each of them feeds loop 1.
- **Build:** About 5 days. **As built (Dec 2, 2026), with the share picture up front: [6.12](#612-loop-2-and-the-share-picture-as-built-dec-2-2026).**
- **Founder rules:**
  - Tagging an older round saves names only, with no notification and no link. (As built, loop 1's rule was kept instead: golfers and names are tagged and linked with no notification. A question for the founder in [project_status.md](project_status.md#loop-2-and-the-share-picture-2026-12-02-live-since-2026-12-03).)
  - The `invite_first_round` note goes once per invitee ever, at most 5 a day, with its own switch. It never goes for a private, hidden or backdated round.

**3. The scorecard is the link (preview renderer plus a win button)**
- **What the golfer does:** On a genuine win he sees **Send it to the group**, which sends the link only. A genuine win is breaking 100, 90, 80 or 70, a personal best, a course best, most birdies, or a Dogleg Score of 8 or more, on a public round from the last 7 days.
- **What the friend sees:**
  - Preview: "mike broke 90 for the first time: 88 at Papago", over a server-drawn scorecard (circled birdies, boxed bogeys, "Dogleg Score 8.4 / 10").
  - Landing page: the round. "Join Dogleg to react and comment" comes first, then "What's yours? Handicap estimate in about a minute, no sign-up" (/handicap, unchanged).
- **Why it spreads:** It looks like a real card, not an ad. The same renderer draws the claim previews.
- **Honest K:** About 0.04 (0.02-0.1).
- **Build:** About 6 days, no SQL. @vercel/og is ESM and api/ is CommonJS, so allow time for bundling.
- **Founder rules:**
  - The image never shows a negative "vs usual", a loss label, a photo, emoji or partner names.
  - Private and hidden rounds get the stock image.
  - It says "better than usual", not "his usual".

**4. "Tell me when they claim" (web push, installed golfers only)**
- **What the golfer does:** Right after sending a claim link, he taps "Tell me when they claim". Permission is asked inside that tap, Home Screen app only. In Safari the button explains Add to Home Screen instead.
- **What the friend sees:** Nothing. Non-users never get pushes.
- **Why it matters:** Mike answers Jake's first round within minutes. That is the honest fix for first-round silence.
- **Honest K:** About +0.03, indirect.
- **Build:** About 7 days: a Supabase Database Webhook plus a `send-push` Edge Function using VAPID keys.
- **Founder rules:**
  - It pushes only rows already in the notifications table and respects notification_prefs.
  - At most 4 a day, and 1 per round per type every 6 hours.
  - Quiet from 9pm to 7am.
  - No comment text on the lock screen and no scheduled nudges.
  - The Privacy Policy covers push endpoints.

**5. Who won the day (winners-only game card)**
- **What the golfer does:** Once 2 or more rounds of one game are linked, the cards show "Low round: mike 84 · Best day: jake (Dogleg Score 8.1)". **Send the result** shares the link.
- **What the friend sees:**
  - Preview: "Rancho Park, Sat Dec 6: jake had the best day".
  - Landing page: the claim page, with "2 of 4 scores in. Best day is still open."
- **Why it spreads:** The Dogleg Score is handicap-adjusted, so a 25-handicap can win.
- **Honest K:** +0.02-0.05. Its real job is bringing groups back weekly.
- **Build:** About 5 days, **only after 5 linked games exist**.
- **Founder rules:**
  - Winners only. No ranks, no last place, and missing players are never named.
  - No points and no money.
  - It reuses the existing partner_tag wording, so no new notification type.

**6. Year recap as a link (until Jan 15)**
- **What the golfer does:** The /recap share sends `www.dogleg.io/j/<username>/r` alone. Saving the image stays as the second button.
- **What the friend sees:**
  - Preview: "mike's 2026 in golf".
  - Landing page: the invite page, with "Make yours: add a few rounds and get your handicap estimate".
- **Why it spreads:** It is the Wrapped moment, and sending a link avoids the iOS bug that drops the link from an image share.
- **Honest K:** 1-3 sign-ups in total.
- **Build:** Half a day. The year-card image adds 2 days and only happens if the renderer is live by Dec 12.
- **Founder rules:**
  - The handicap tile shows only if it improved. (Changed on 2026-12-02: the handicap shows in every direction, in neutral words, and the golfer can switch it off.)
  - Never top_partner.
  - The card goes public only after the golfer taps Share, and he can switch it off.
- **As built (Dec 2, 2026; live since Dec 3 as PR #26; year in review v2, [project_status.md](project_status.md#year-in-review-v2-your-2026-film-2026-12-02-live-since-2026-12-03)):**
  - **What the golfer sends:** the film's video (MP4) or its poster (PNG), with `www.dogleg.io/j/<username>/r` as the only text (no share title either); "Send my link" sends the link alone, as does the share button on an empty year. The poster's last line prints the same link ("Make your own year in golf"). No text is written for him, nothing posts without his tap.
  - **Preview** (chat apps, `api/og/invite.js`, 1 Dec to 15 Jan in New York time, code `r` only): "@mike's 2026 in golf", "Make yours: add a few rounds you remember and get your own film and a handicap estimate.", image `og-recap-v2.png` (the film's Daylight art: the dog and a dogleg hole on white, no year, names or scores; the first look's `og-recap.png` stays for previews made before). Other codes, `/join/` and other dates: the invite preview, unchanged. Our edge keeps the preview page for a day, or for an hour in the 24 hours before the season starts or ends (`s-maxage`); chat apps keep their own copies as long as they like (a message already sent keeps its preview).
  - **Landing** (`InvitePage`, signed out, code `r`, in season on New York's calendar, like the preview): "@mike's 2026 in golf", his name and photo as on any invite, the Make yours line and one button, **Make my film** → sign-up (the form says "Make your 2026 film: create your free account, then add a few rounds you remember. You'll follow @mike.") → "Add rounds you played in 2026" (`/recent-rounds?from=recap`: course, date and score, saved by date, no notifications; the handicap estimate on its done screen) → "Watch my 2026 film" → their own film → the 3-step welcome screen on the next page they open (never before the film; a golfer who never opens the film gets it on the first other page). The header's "Sign up free" on the landing goes the same way as Make my film. The invite (channel `recap`) is stored as before, so the new golfer follows Mike. Signed-in visitors get Mike's profile, as before. No film data and no public recap page.
  - **Measure:** GA4 `recap_landing_view` and `recap_landing_start` (year only), `recap_share` (`method`: video, poster, link, copy, download, save_sheet), sign-ups with invite channel `recap` (`referrals.channel`).
  - **Known gaps:** a Google sign-up from the landing comes back to the home address, picks a username and goes on to "Add rounds you played in 2026"; in a real browser there is usually no welcome screen first (the profile is still loading when the app opens the saved page), and only rarely, when the profile has already loaded, does the welcome screen show first. Since the final pass (2026-12-03): the welcome screen waits until after the first film and its "Take me to my feed" then opens the Feed; the header's "Sign up free" on the landing follows Make my film; inside Instagram's and the other in-app browsers, where Google refuses to sign in, the film's sign-up offers email only (with "Want to use Google? Go back to the link and open it in Safari or Chrome…"). Since the final pass round 2: the add-rounds form links to the film only when the golfer already has a round of that year on Dogleg, so a brand-new golfer from the landing can't open an empty film there (and lose the guided path under the welcome screen); the empty film itself offers "Add rounds you played in 2026"; and the welcome screen over the film's own "Add past rounds" closes onto that page. Since the final pass round 3: the Feed's "Your 2026 film is ready" banner asks again after a new golfer saves their first rounds (a "no rounds yet" answer is no longer kept for the page load), when it next mounts (a reload, or the Feed switching from its empty view to its list; not on in-app navigation alone). From the final pass round 4 until one film (2026-12-05, not live yet): a golfer who had no handicap index on 1 January (most golfers the landing brings) shared their Dogleg handicap with the year's index, not the chart their own film showed (the chart's start moved with a private round's day), and their own film marked that part with a chip (since round 5 it reads "My Dogleg handicap: 19.0." and "HANDICAP" on the poster, not "first", which read as the first index being the year's end one). With one film the video shows the film's own handicap part, and there are no chips. Still open: a reload on the film page itself shows the welcome screen first; an unknown or renamed username's landing still says "You'll follow @…" (in files on the do-not-touch list or for the founder). Two more items stood here and are dealt with by the sign-up screen fixes ([6.12 B](#612-loop-2-and-the-share-picture-as-built-dec-2-2026), where their status is). One: inside Instagram's and Facebook's in-app browsers "Continue with Google" was hidden on every invite link (`/join/u`, `/j/u/c`, `/j/u/x`, `/j/u/r`), not only on the film's landing, because Google refuses sign-in there; with the fixes the sign-up screen hides it in those browsers whichever page the golfer came from. Two: the check-email message after sign-up sat above the fold; with the fixes the check-your-email panel is placed so that its green box is near the top of the screen.

**7. Ads follow the season north (the seed)**
- **What happens:** The /handicap ad and page stay unchanged. The ads session moves the geography and the founder approves:
  - Dec-Feb: FL, AZ, TX, NV and southern CA.
  - March: GA, SC, NC, AL, LA and TN.
  - April: VA, MD, OK, KS, MO, KY and northern CA.
  - May: the Northeast and Midwest.
- **Budget:** Raise it only once the claim rate is 15% or more.
- **K:** None. This is the input that K multiplies.
- **Founder rules:** Never "official", "USGA", "GHIN" or "Handicap Index". Every ad claim stays on the page, and gclid is kept.

**8. Gated for later: the Crew link and the "Who gets strokes?" match card**
- **Crew:** One link for a named group. Joining means members follow each other, plus a winners-only Monday result. Build it only once 3 or more active groups exist.
- **Match card:** Each member's strokes per hole. Signed-out visitors see only the creator's number, it carries no dates, and it expires after 14 days.
- **Honest K:** Unknown, about 0.1 at most each.
- **Founder rules:** Neither one ever says who's playing when.

## 3. 30/60/90 days

**Runs on its own:** golfers share from their own phones. Claims, follows, round links and referral credit all happen in SQL. A weekly scheduled agent runs the counts-only scoreboard. Kill switches live in `app_settings`.

**Only the founder (about 30 minutes in total):**
1. **Week 1:**
   - Reconnect the Supabase connector to the Dogleg project. Today it points at an unrelated "roundbook" project, and this is what lets the scoreboard run without him.
   - Paste the updated `social_growth.sql`, then `claim_links.sql`. (As
     built: four files, `social_growth.sql`, `weekly_card.sql`,
     `growth_tracking.sql`, then `claim_links.sql`; see 6.11.)
   - Approve the Privacy Policy paragraph (6.7) and answer three yes/no questions (6.10).
2. **Week 2 (by Dec 16):**
   - Paste the push keys, following the engineer's step list.
   - Add the line `Or type this code: {{ .Token }}` to Supabase's "Confirm signup" email template.

**Days 1-30 (Dec 3 - Jan 1)**
- **Dec 3:** the agent runs `growth_snapshot.sql` for the baseline.
- **Dec 3-9:** build claim v1. Live Thu Dec 10, so the first weekend is Dec 12-13.
- **Dec 10-16:** scorecard renderer, win button, link-first recap and the email code.
- **Dec 17-23:** push, before Christmas week, which is peak family golf in FL, AZ and southern CA.
- **Dec 28-Jan 1:** tagging inside score entry and the inviter first-round note.

**Days 31-60 (January)**
- **Jan 11, or 40 claim-page opens if sooner:** first decision against section 4. Fix the leakiest step before anything new.
- **5 or more linked games:** build Who won the day.
- **Claim rate 15% or more:** the ads budget goes up in the five states.
- **Jan 15:** the recap ends.
- **3 or more active groups:** the Crew link.

**Days 61-90 (Feb 1 - Mar 2)**
- No new surfaces unless a gate passes. Work only on the worst funnel step.
- The match card only with 8 or more active groups.
- Late February: the ads session proposes the March states.

## 4. Metrics, targets and kill lines

**Where the numbers come from:** the weekly `database/scoreboard/claims.sql`, counts only. It reads `round_partners` (`claim_token`, `first_opened_at`, `claimed_at`), `round_claim_links`, `referrals.channel`, `signup_attribution.source`, `rounds` and `notifications`.

"Eligible" means a public round posted within 7 days of play.

**North star: active groups.** These are 3 or more golfers linked by tagged rounds or claim follows, all of whom posted in the last 14 days. Today there are about 0. Targets: **2 by Dec 31, 6 by Jan 31, 12 by Feb 28.**

| Step | Measured as | Target | Fix or kill line |
|---|---|---|---|
| Tag rate | eligible rounds with a plain name ÷ eligible rounds | ≥35% by Jan 1 | <15% after 3 weeks and 40 rounds: move tagging into score entry first |
| Open rate | named rows whose link a person opened ÷ named rows | ≥50% | <25% after 30 names: make per-name links the default |
| Claim rate | claimed ÷ opened | ≥15% | <8% after 40 opens: fix the page before building more |
| Claim to post | claimers who posted the claimed round | ≥80% | <60%: fix prefill and Post |
| Comes back | claimer posts again 24h+ later within 14 days | ≥40% | watch |
| First-round answer | claimers' first rounds answered by another golfer within 24h | ≥70% | watch |
| K_claim | `referrals.channel='claim'` in 30 days ÷ golfers who posted | 0.15 by Jan 31, 0.25 by Feb 28 | <0.1 after 6 weeks and 60 tagged rounds: stop building loops; spend on activation and ads |
| Ad activation | `signup_attribution.source='ad'` posting within 7 days | 50% (now 38%) | <45% after 20 ad sign-ups: don't raise budget |
| Unconfirmed | new accounts never confirmed | <5% (now 12%) | watch |
| Source mix | claim and invite channels ÷ all sign-ups | ≥25% by Feb 28 | below: stop adding loops |

**Guardrails.** Any of these pauses that piece:
- more than 3% of claims undone (the claimer leaves the round, or the poster untags him);
- "Remove my name" on more than 5% of opened names;
- any notification type muted by more than 10% of the golfers who get it;
- any complaint about a name or score shown without consent.

At about 10-15 rounds a week, judge on counts of 30-40 events, not on decimals. Don't run A/B tests.

## 5. Ideas rejected

- **19th Hole awards:** fixed labels look like the removed comment chips, and handing ribbons to 2 of 3 players implies a public loss.
- **Live group scoring, live outings, a public /games skins calculator:** 3-4 weeks of work against native apps, shows where a group is right now, and is close to betting. Revisit trips later as an after-the-fact board.
- **Crew season standings:** everyone below first suffers a public loss.
- **SEO course pages and crowns:** K is 0, the data licence is unclear, and there is about 1 golfer per club.
- **/handicap?via sharing or a partner section on /handicap:** it risks the only page that converts paid traffic.
- **Poster-typed friend scores:** a forwarded link would expose a non-user's bad score.
- **"Type the 7 names you play with" at welcome:** it comes too early and stores names with no round.
- **A new partner_claimed notification:** one event would send 4 notes.
- **Cup podium image:** most boards have 1-2 people.
- **Invite-to-unlock, invite points, Weekly Card extensions:** farmable.
- **Contact sync, texts or emails to non-users, anonymous polls, ambassadors, founder-account seeding:** against the rules, and staged growth decays (BeReal, the NGL fine).

## 6. First build spec: "Claim your round" v1

> **Built on the branch (Dec 2, 2026), merged as PR #23 and #24.** What differs from
> this spec, and why: [6.11](#611-as-built-dec-2-2026). The spec below is
> kept as written.

About 7 engineer-days. The SQL only adds. Until the founder pastes it, the new app sees the missing RPC (PGRST202) and behaves exactly as today.

### 6.1 User stories
1. Mike names Jake and Dave and sends one link to his group chat, or a link to one friend. He sees each name's state: not opened, opened, claimed or removed.
2. Jake isn't on Dogleg. He taps the link, picks his name, types his score, signs up and posts his round, linked to Mike's, in about a minute. It still works if he confirms his email in the Gmail app.
3. Sam is on Dogleg but was typed as a plain name. He signs in and claims without making a second account.
4. Dave removes his name without an account.
5. No claim link ever shows a score other than the poster's own posted score.
6. The founder can turn claims off with one line of SQL.

### 6.2 Screens and states

**PartnerPicker** (post-round screen and the new "Tag your group" card-menu sheet) calls `get_my_claim_links` after saving. States: eligible with unclaimed names (hint, green button, per-name list, status chips); private round; old round (posted more than 7 days after play, or played more than 30 days ago); all claimed. Sharing calls `navigator.share({ url })` only, falling back to copying the link with a "Link copied" toast.

**ClaimPage** at `/c/:token` is public, lazy-loaded and not in `SIGNED_IN_ONLY_PATHS`. States: loading; unavailable (one generic state for expired, private, hidden, deleted, banned, unknown or switched off); pick your name (group link only); score; sign-up sheet; signed in as someone else (claims at once); signed in as the poster; already on this round; already claimed; daily cap hit; remove-name confirm, then done.

After the claim, the app opens `/add?with=<roundId>&claim=1` with course, tees, date, holes and score prefilled. After Post, the existing flow calls `link_partner_round` (CourseSearch.js:217) and shows the "Add your recent rounds" card.

### 6.3 Exact copy

No comment text anywhere, and every share sends the URL only. Placeholders:
- `{poster}`: the username by default (see 6.10);
- `{place}`: from `dogleg_round_place`;
- `{day}`: for example "Saturday, Dec 6";
- `{name}`: as typed.

**Previews** (`api/og/claim.js`, noindex, `og:site_name` = `Dogleg`)
- **Group link:**
  - og:title: `{poster} logged your round at {place}`
  - og:description: `{day} · {tees} tees · Tap your name to claim your round`
  - og:image: the absolute `/og-image.png` (1200x630) in v1. From week 2, a scorecard showing course, date, the poster's score and "2 more scores to claim". It never shows other names or scores.
- **Per-name link:** `{name}, {poster} logged your round at {place}`
- **Unavailable:** title `Dogleg`, with the stock image.

**ClaimPage**
- Header: `{day} · {place}`.
- **Group link:** `{poster} tagged you in this round. Which one are you?`, then a button per unclaimed name. Claimed rows read `@{username} · Claimed`.
- **Per-name link:** `{name}, {poster} tagged you in this round.`
- **Poster row:** avatar, `@{poster} · {score}`, and `See the round`, which goes to `/rounds/<code>?via={poster}&ch=partner` (as built: never `ch=claim`, see 6.11).
- **Score:** `What did you shoot?` with the helper `{holes} holes · {tees} tees, from {poster}'s round`. If the score is out of range: `Enter a score between {min} and {max}.`
- **Button:** `Claim my round`. Under it, either `Free. You and {poster} will follow each other. Nothing posts until you tap Post.` or, without mutual follow, `Free. You'll follow {poster}. Nothing posts until you tap Post.`
- **Sign-up sheet:** titled `Save your round`. `Already on Dogleg? Sign in` comes first and full size, then `Continue with Google`, then `Sign up with email`. Google is hidden inside the Instagram, Facebook, TikTok and WhatsApp browsers. Added with the sign-up screen fixes ([6.12 B](#612-loop-2-and-the-share-picture-as-built-dec-2-2026), where their status is): where the Google button shows, one small line under the three buttons, `By continuing with Google, you confirm you are at least 13 years old and agree to the Terms of Service and Privacy Policy.`, with nothing to tick.
- **Footer:** `{poster} typed your first name when tagging this round. That's all Dogleg has about you. Not you, or don't want to be on it?` followed by the link `Remove my name`.
- **Remove:** `Take "{name}" off {poster}'s round?` with [Remove my name] [Cancel]. Then: `Done. Your name is off this round.`
- **Signed in as the poster:** `This is the claim link for {names}. Send it to your group chat.`
- **Already on the round:** `You're already on this round.`
- **Already claimed:** `{name}'s round has been claimed.`
- **Daily cap:** `You've claimed 5 rounds today. Try again tomorrow.`
- **Unavailable:** `This link has expired or the round isn't available any more.`
- **Add Round banner:** `Your round from {poster}'s card. Check it and tap Post.`

**PartnerPicker**
- Hint: `{names} aren't on Dogleg yet. Send them this round and they can claim their own score.`
- Button: `Send to the group chat`, then `Or send one person their own link`, then `{name}'s link`.
- Chips: `Not opened`, `Opened`, `Claimed by @{username}`, `{name}'s name was removed from this round` (as built: anyone with the group link can remove a name, so the chip doesn't blame the friend). `Opened` is the name's own link; `Group link opened` shows once.
- Private round: `Private rounds can't be claimed. Names stay on your card.`
- Old round: `Claim links work for rounds posted within a week of playing, for 30 days after the round.`

### 6.4 Data model and SQL

**Edit in place in `social_growth.sql`,** the only file that defines these functions. It is safe to re-run.
- **`set_round_partners`:**
  - Send `partner_tag` only for rounds played in the last 7 days and posted within 7 days of play. Today a backdated round can trigger it.
  - Skip names listed in `round_name_removals`.
  - Claimed rows are already golfer rows, and the app passes their ids, so they survive re-saves. The claim's follow satisfies the anti-spam rule. A case-only rename updates in place, so the token survives.
- **`link_partner_round`:**
  - Apply the same 7-day rule.
  - Before sending `partner_tag`, delete any `friend_round` or `milestone` note from the caller to the tagger about `p_my_round_id`.

**New `database/claim_links.sql`.** It runs after `social_growth.sql`, `weekly_card.sql` and `growth_tracking.sql`, in one transaction, safe to re-run. It ends with a report row "claims: ok".
- **Kill switch:** an `app_settings` row with key `claims` = `{"enabled": true, "mutual_follow": true}`, read by `dogleg_claims_on()` in the same way as the Weekly Card switch.
- **New `round_partners` columns:**
  - `claim_token text`, with a unique partial index: 12 characters from `abcdefghjkmnpqrstuvwxyz23456789` (about 59 bits), drawn from `gen_random_uuid()` bytes.
  - `first_opened_at timestamptz` and `claimed_at timestamptz`.
  - (as built) `claimed_name text`: the typed name that was claimed, so an out-of-date partner list that still sends it keeps the claimed golfer.
  - (as built) `claim_followed_back boolean`: the claim made the poster follow the claimer, so that follow can be undone if the claimer comes off.
  - None of them go into the column grant (social_growth.sql:1351).
- **`round_claim_links`** (`round_id` PK referencing rounds with cascade delete, `token` unique, `created_at`, `first_opened_at`) and **`round_name_removals`** (`round_id`, `name_lower`, `removed_at`). Both have RLS on and every privilege revoked from anon and authenticated.
- **`notification_prefs`** (`user_id`, `type`, `off`; primary key on user and type). Types are the known types plus `all`. Under RLS a golfer sees only his own rows, which he changes with `set_notification_pref(p_type, p_on)`. A **BEFORE INSERT trigger on `notifications`** returns NULL for muted types. That covers every path: dogleg_notify, the notifications_hardening triggers, friend_round and milestone.
- **`dogleg_claim_eligible(round)`:** the round is not deleted (hidden) and not private, the poster isn't banned, `created_at - played_at <= 7 days`, `now() < played_at + 30 days`, and claims are on.
- **RPCs** (SECURITY DEFINER, `search_path = public`):
  - **`get_my_claim_links(p_round_id)`:** poster only.
    - Mints the group and per-name tokens the first time it is called. This is how rounds tagged since Nov 29 get links.
    - Returns `{eligible, reason, group_token, rows:[{row_id, name, token, opened, claimed_username, removed}]}`.
  - **`get_public_claim(p_token, p_count_open DEFAULT false)`:** for anon and authenticated users.
    - Returns the kind of link and the round: short code, place, day, tees, holes, score limits, and the poster's username, avatar and score.
    - Also returns the unclaimed slots (just one for a per-name link) and the claimed usernames.
    - It never returns any other score, account ids or emails.
    - Every failure returns the same `{status:'unavailable'}`.
    - It stamps `first_opened_at` only when `p_count_open` is true: the app passes true, the preview bot never does.
  - **`claim_partner_spot(p_token, p_row_id)`:** signed in, has a username, not banned. Locks the row.
    - **Refuses:**
      - ineligible rounds and token/row mismatches (P0002);
      - rows already claimed;
      - the poster (42501);
      - anyone already on the round or listed in `round_partner_removals`;
      - a 6th claim in 24 hours (claims taken off again in that time still count).
    - **Then:**
      - Sets `partner_id = uid`, `partner_name = NULL`, `claimed_at = now()`, which keeps the golfer_or_name CHECK true.
      - Adds the follow from the claimer to the poster, plus the follow back if `mutual_follow` is on. It deletes the follow notes, using the pattern at growth_tracking.sql:199.
      - For accounts 30 days old or newer, the same rule as `dogleg_accept_invite`, it inserts a `referrals` row with channel `claim` (ON CONFLICT DO NOTHING) and sends no `invite_joined`.
    - Returns the prefill.
  - **`claim_signup_claim()`:** modelled on `claim_signup_invite` (growth_tracking.sql:279). Reads `pending_claim {token,row_id,score}` from the sign-up details, claims, then strips it.
  - **`remove_partner_name(p_token, p_row_id)`:** anon allowed. Works on unclaimed rows of an eligible token only. Deletes the row and records it in `round_name_removals`.
- **New channel `claim`:** add it to `referrals_channel_check` (growth_tracking.sql:105). Claims are counted from `referrals`. (As built: NOT to `dogleg_invite_channel` or the app's `INVITE_CHANNELS`, so only a claim writes it and the scoreboard counts real claims only.) ClaimPage clears any pending invite from the same poster when it saves the pending claim, so Mike is credited once and never also gets `invite_joined`.

### 6.5 Frontend files

**New:**
- `components/ClaimPage.js`
- `services/claimService.js`
- `utils/pendingClaim.js`: key `dogleg_pending_claim`, kept 30 days, every access wrapped in try/catch
- `utils/inAppBrowser.js`
- `api/og/claim.js` and `api/_lib/claimPreview.js`, reusing roundPreview.js `renderPage` and its escaping
- tests for each

**Changed:**
- `PartnerPicker.js` (:112, :337-342, :509-515), and `partnersService.js`: `partnerShareText` is no longer used here, and `prefillFromRound` (:197) gains the score.
- `CourseSearch.js:108`: the `claim=1` prefill and banner.
- `RoundCard.js:443`: "Tag your group".
- `App.js`: the route and the public path (:149).
- `firstVisit.js:373` and `AuthContext.js:426`: carry `pending_claim` and the pending reaction or comment.
- `AppShell.js:165`: a `usePendingClaim` hook.
- `AuthScreen.js`: the claim sign-up variant.
- `utils/invite.js:61`: (as built) `claim` is NOT a link channel; the claim page's "See the round" uses `partner`.
- Profile: a **Notifications** section with switches for Reactions, Comments, Replies and mentions, New followers, Playing partners, Friends' rounds and Mute all.
- `pages/PrivacyPolicy.js`.
- `vercel.json`: a bot rewrite from `/c/:token` to `/api/og/claim?token=:token`, placed before the catch-all, and `X-Robots-Tag: noindex` on `/c/(.*)`.

### 6.6 Notifications

There is no new type, and a claim sends nothing by itself. Mike hears about it once, when Jake posts, through the existing `partner_tag`: "jake logged their score from your round: 91". That is deduplicated per round, and the duplicate `friend_round` and `milestone` notes are deleted. `partner_tag` keeps its cap of 3 a day and stops for backdated rounds. Every type, plus Mute all, can now be switched off, and the database enforces it.

### 6.7 Privacy Policy addition (founder approves)

> **Names your playing partners type.** When a Dogleg golfer tags who they played with, they can type a friend's first name. Dogleg stores only that name with the round, never a phone number, email or contact. Anyone the golfer sends the round's claim link to can see the names still waiting to be claimed, with the course, date and the golfer's own score. If you claim your name, it is linked to your Dogleg account and you and that golfer follow each other. If it isn't you, or you don't want to be on it, tap "Remove my name" on the link (no account needed) or contact us. Claim links stop working 30 days after the round. You can turn off each kind of notification in Profile, Notifications.

### 6.8 Analytics

GA4 events, consent-gated, through `utils/track.js`: `claim_link_share {kind, method}`, `claim_page_view {kind}`, `claim_name_pick`, `claim_signup_start {method}`, `claim_done {new_account}`, `claim_post_done`, `claim_name_removed`, `notif_pref_change {type, on}`. The database is the source of truth.

### 6.9 Tests

**SQL** (in `database/tests` and `apply_order.txt`, run in the usual column-type variants):
- Every ineligible case returns the same unavailable shape; anon can't read the new columns or tables; `get_public_claim` leaks no other score or ids and stamps opens only when asked.
- Every refusal in `claim_partner_spot` works, and two simultaneous claims of one row leave exactly one winner.
- After a claim: the CHECK holds, `link_partner_round` succeeds, Mike has exactly one notification, and a `claim` referral is recorded for new accounts only.
- Re-saving keeps claimed rows and tokens, removed names stay removed, and backdated rounds send no `partner_tag`.
- The prefs trigger blocks every type and `all`; `claim_signup_claim` clears the sign-up details.

**Jest:**
- every ClaimPage and PartnerPicker state;
- shares send the URL only;
- storage that throws;
- the sign-up details carry the claim;
- in-app browser detection;
- preview titles and escaping;
- `vercelConfig.test.js`: the rewrite order, `/api` not swallowed, and the noindex header.

**Manual:** iMessage and WhatsApp previews on a real iPhone, email confirmation in the Gmail app, and sign-up inside Instagram's browser.

### 6.10 Rollout, kill switch and founder questions

**Rollout:**
1. Merge the frontend. It behaves as it does today until the SQL exists.
2. The founder pastes `social_growth.sql`, then `claim_links.sql`, and checks for "claims: ok". (As built: `social_growth.sql`, `weekly_card.sql`, `growth_tracking.sql`, then `claim_links.sql`; the last report line is `claims | ok`.)
3. The engineer does a test claim with a second account. Live by Dec 10.

**Kill switch:** `update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'claims';` After that, every link shows "unavailable" and the picker hides its buttons. Data is kept.

**Founder questions:**
1. **Mutual follow on claim?** Recommended: yes. The button says so.
2. **Do claims count on Weekly Card hole 6?** Recommended: no. The filter would be `channel IS DISTINCT FROM 'claim'`, added in weekly_card.sql in the same release.
3. **Username or first name in previews?** Username is the default. "Mike" reads better in a group chat and is already public on the round page.

### 6.11 As built (Dec 2, 2026)

Built on the branch `claude/sleepy-carson-xx3ek6`; not merged, SQL not
pasted. Founder steps: [project_status.md](project_status.md), "Claim your
round v1". Paste order, checks, kill switch and rollback:
[database/README.md](../database/README.md), "Claim your round". The three
questions in 6.10 were built with the recommended answers (yes, no,
username); each is one SQL line to change. Where the build differs from
this spec, and why:

**Copy**
- "Nothing posts until you tap **Save Round**", and the Add Round banner
  says "Check it and tap Save Round.": the button is called Save Round.
- Already claimed reads `@{username}'s round has been claimed.`: a claim
  replaces the typed name with the golfer's account, so the name is gone.
- The per-name preview's description is `{day} · {tees} tees · Tap to
  claim your round`; a one-name picker hint says "isn't on Dogleg yet".
- The poster's view with no names left says "Nothing left to claim on this
  link." and lists who claimed (no share button); a failed "Remove my name" says "Couldn't remove your name.
  Check your connection and try again."; Profile → Notifications has the
  line "Choose what shows in your bell."
- The 6.7 paragraph adds "and the usernames of golfers who already claimed
  theirs", because the group page shows them, and two sentences the app
  needs: "When a name is removed, Dogleg keeps it (in small letters) with
  that round only, so it can't be added to that round again, and the
  golfer sees that it was taken off. The golfer can also see whether each
  claim link they sent has been opened (not by whom)." The founder
  approves it.
- The example "Saturday, Dec 6" is a Sunday in 2026; the page shows the
  real weekday.
- The sign-up sheet is a centred dialog (the app has no bottom sheet),
  with a "Not now" button under the three choices. Closing it forgets the
  saved claim, so nobody else signing in on a shared computer gets it.
- The poster opening a name's own link sees "This is Jake's own link.
  Send it to Jake." and "Send Jake this link" (not the group chat: anyone
  there could claim or remove that name).
- "You're already on this round." adds "To log your score from it, tap
  See the round."
- A banned account's claim shows the database's "This account can't claim
  rounds" instead of doing nothing.
- The Add Round banner and the sign-in lines say "@mike's scorecard", not
  "card" (the app's Weekly Card is something else).

**How it behaves**
- Until `claim_links.sql` is in, the picker keeps today's "Send Jake this
  round" (with its message), and "Tag your group" and Profile →
  Notifications stay hidden: the app behaves exactly as today.
- The pending reaction or comment carried through an email sign-up goes
  live with `claim_links.sql` (the app adds it to the sign-up details only
  once the database has claim links), so before the SQL a sign-up sends
  exactly what it does today. It always asks before sending.
- A new golfer's welcome screen waits while a claim is under way (it
  would otherwise cover the app before the claim is applied).
- `claim_partner_spot` returns the round id, not a prefill: once the
  claimer is on the round, Add Round fills in course, tees, date and holes
  from it, and the score comes from the claimer's own browser or sign-up
  details. The score is never stored in a database table (an email
  sign-up keeps it in the account's sign-up details until it is applied,
  as the Privacy Policy says).
- The post-round "Add your recent rounds" card is new: it shows only after
  a claim, and only once `handicap_page.sql` is in. The picker was already
  directly under the score.
- "Opened" on a name is that name's own link only; the picker shows
  "Group link opened" once (the group link holds every name, so it can't
  say who opened it). The scoreboard's open rate still counts a name as
  opened when its own link or the group link was opened.
- A claimed friend survives an out-of-date partner list: if Mike saves a
  list loaded before the claim (it still says "Jake"), the database keeps
  the claimed golfer (`claimed_name`) and doesn't add "Jake" again.
- Taking a wrong claimer off works: the app sends the golfers Mike took
  off in that edit (`set_round_partners`' new `p_dropped`), so "remove
  @eve, type Jake again" is one save. A golfer Mike takes off after they
  claimed can't claim on that round again (`round_claim_blocks`), so the
  same group link can't make Mike follow them again. A list with both the
  claimer and "Jake" adds a second Jake. A claimer who takes themselves
  off leaves the name off the round, like "Remove my name". Either way the
  follow the claim made for Mike is undone, unless the claimer is still on
  another of his rounds or Mike followed them again himself, and the
  claim still counts toward the claimer's 5 a day.
- A link with nothing left on it (every name removed, none claimed) is
  "unavailable" in the database too, and a preview asks people to tap
  only when a name is still waiting.
- A brand-new account picks up a claim saved in its browser only if it
  was made within a day of the claim (a shared computer). An email
  sign-up carries a claim in its sign-up details only if it was saved in
  the last day, by the same rule.
- An invite from the claim's poster waiting in the browser is held back
  while the claim is tried and put back (and applied) if the claim
  doesn't go through, so the friend is still credited once.
- Profile → Notifications shows nothing until the golfer's switches have
  been read (no flash before the SQL is in), and while Mute all is on
  every other switch reads as off.
- "Tag your group" (with the picker) and Profile → Notifications are
  downloaded only when shown, so the landing pages don't carry them.
- Inside Instagram, Facebook, TikTok and WhatsApp, where Google sign-in is
  hidden, the sheet says "Signed up with Google? Open this page in Safari
  or Chrome (in most apps: tap ••• and choose Open in browser)." and the
  sign-in screen says "Signed up with Google? Go back to the claim link
  and open it in Safari or Chrome (…)". With the sign-up screen fixes
  ([6.12 B](#612-loop-2-and-the-share-picture-as-built-dec-2-2026), where
  their status is), the sign-in screen hides Google in those browsers
  whichever page the golfer came from, not only from a friend's link.
  Away from a friend's link (the home page, the calculator) its sign-in
  form uses the sheet's sentence, "Signed up with Google? Open this page
  in Safari or Chrome (…)", and adds "Your calculator rounds stay in this
  browser, so they won't be waiting there." when calculator rounds are
  waiting; its sign-up form there shows just the email form. The same
  fixes put one small line under the sheet's three buttons, above "Not
  now", where the Google button shows: "By continuing with Google, you
  confirm you are at least 13 years old and agree to the Terms of Service
  and Privacy Policy." (The same line sits under the Google button on the
  sign-in screen.)
- Names saved together come back A to Z, not in typed order.
- A claim also deletes an "x joined from your invite" note from the
  claimer to the poster (the page's "See the round" link is an invite link
  too, and could race the claim). Mike is credited once, by the claim.
- The 7-day rule covers the claimer's post too: a friend who claims and
  posts more than 7 days after the round is linked quietly, so the poster
  isn't told.
- `set_round_partners` also takes back the duplicate "posted a round" note
  when its own same-day link sends "logged their score". Both functions
  delete that note only after "logged their score" really went out, so a
  golfer who switched off Playing partners still hears about the round.
- A link whose names were all removed previews as plain "Dogleg", the same
  as the page's "unavailable".

**Database**
- `round_name_removals` and `round_claim_blocks` live in
  `social_growth.sql`: `set_round_partners` uses them, so partner saves
  would fail between the two pastes otherwise. `set_round_partners` gets
  a fourth, optional part (`p_dropped`); the file drops the older
  three-part version first, so the app's call can only mean one.
- Only `referrals`' channel check gets `claim`; `dogleg_invite_channel`
  and `signup_attribution` don't, because no link may set it ("See the
  round" uses `partner`). A sign-up from the claim page that claims
  nothing is an ordinary friend sign-up, so "Claims undone" and K_claim
  can't be inflated by it.
- The paste order is four files: `social_growth.sql`, `weekly_card.sql`,
  `growth_tracking.sql`, then `claim_links.sql` (weekly_card and
  growth_tracking changed too, and re-pasting social_growth puts back the
  old one-part `accept_invite`). The report line is `claims | ok`.
- The `claims` row holds four switches (`enabled`, `mutual_follow`,
  `count_on_weekly_card`, `poster_name`), so each founder answer is one
  SQL line. The hole-6 filter reads the channel through a helper so
  `weekly_card.sql` still works without `growth_tracking.sql`.
- `database/scoreboard/claims.sql` (section 4's query) also reads
  `reactions` and `comments` (first-round answer) and Supabase's
  confirmation dates (unconfirmed accounts). "Claims undone" counts new
  accounts whose claim is no longer on the poster's rounds, plus golfers
  who took themselves off; a poster untagging an older account isn't
  counted there (since this round's fixes it is noted in
  `round_claim_blocks`, ids only, so that golfer can't claim on that
  round again).

**Not in v1:** the scorecard image (previews use the stock
`/og-image.png`) and push. Google Analytics sees the `/c/<link>` page
addresses (the Google tag was left alone because of the ads rules);
Vercel Analytics gets just `/c`. The claimer's score never goes in an
address (it travels in the page's history state).

### 6.12 Loop 2 and the share picture: as built (Dec 2, 2026)

Built in the worktree branch `loop2-work` (on top of master with PR #23
and #24); not committed or merged, SQL not pasted. Founder steps:
[project_status.md](project_status.md), "Loop 2 and the share picture"
(the app is merged first, which puts the new Privacy Policy live, and
`first_round_notes.sql` is pasted only after that). SQL order, checks,
kill switch and rollback:
[database/README.md](../database/README.md), "First-round notes".

On top of loop 2 (section 2), the founder asked on Dec 2 for the round's
share picture to show by itself right after Save Round, so more golfers
send it by text or social. That is part D below.

**A. Tag your group inside score entry**
- "👥 Who'd you play with?" now sits in the Add Round form, between "Add
  a note" and Save Round: recent partners as chips, a search of golfers who
  follow you, and "+ Add a friend who's not on Dogleg". Same rules as the
  post-round picker (at most 7, followers only, never yourself, names
  tidied and counted once). The form saves nothing itself; the picks are
  saved right after the round, keeping anyone already on it. A name typed
  in the name box but not added with "Add" goes too when Save Round is
  tapped (and on the post-round screen, when Done or View round is).
- The post-round screen then shows "✓ Saved." and the claim links for
  every name straight away (no extra tap), and still lets the golfer edit
  the list.
- In a round logged from a tag or a claim, the friend whose round it is
  shows first as a fixed chip ("@mike ✓"); the picks are saved after the
  two rounds are linked, so mike stays on. If the link hasn't answered
  within 10 seconds (a stalled connection), nothing is saved from the
  form (a list read before the link lands would take mike off again): the
  post-round screen says "Who you played with isn't saved yet. Waiting
  for a connection…" and, once the link answers, the picker shows the
  picks with "Try again".
- A round played more than a week ago shows "Played a week or more ago,
  so tagging won't notify anyone." (counted from the UTC date, like the
  database, so it matches what happens when the round saves). The
  database's rule, unchanged from loop 1: golfers and names are both saved on such a round and linked
  quietly, nobody is told. (Section 2 said "names only" for an older
  round; the build kept loop 1's rule.)
- If saving the picks fails (after one automatic retry for a dropped
  connection; each try gives up after 10 seconds, so a stalled connection
  always ends, and a try that gave up doesn't write later), the round
  stays posted and the post-round picker shows the picks again with the
  reason and "Try again" (the "send their link" line comes back once that
  works). Until the picker has read the round, "Who you played with isn't
  saved yet. Waiting for a connection…" shows instead, and Done or View
  round waits up to 5 seconds for that read, then saves the picks through
  the picker; if it still hasn't come, the screen stays once with "Tap
  Done again to leave without saving who you played with." (so one tap
  never drops them without a word; a Done that was waiting for the save
  when it failed does the same). If the picker can't read the round at
  all, the picks are lost and the screen says "We couldn't save who you
  played with." Closing the post-round screen (Escape, a tap outside) while they
  are still saving waits up to 5 seconds for the save ("Saving who you
  played with…" under the picture, whose Share, Save image and Copy link
  keep working), so a quick failure still shows "Try again"; after that
  it closes anyway, as before, and a later failure is only counted.
  Closing it while Done or View round waits cancels them: the golfer
  stays on Add Round.
- Names only: a "name" that looks like an email address or a phone number
  (an "@" inside a word or before something like "gmail.com", an address
  spelled out as "dave at gmail dot com" or "dave (at) gmail (dot) com", a
  full-width "＠", or 7 or more digits; a best guess) is refused
  with "Just their name, please (no email or phone number)." in both
  pickers, and Save Round stops on it (the message is scrolled into view
  above the keyboard, and the box turns red). The database doesn't check
  this (`set_round_partners` is in `social_growth.sql`, which isn't being
  pasted again for this).
- The heading, search and "+ Add a friend" show at once; only the recent
  chips wait for the database, so Save Round moves down by one chip row
  (40 px) at most when they arrive, not 200 px. The search and name boxes
  are 16 px (iPhone Safari zooms into smaller boxes), and the search
  results scroll into view when they open.
- Closing the post-round screen or the "Tag your group" sheet with Escape
  or a tap outside saves changes to the list but not a half-typed name in
  the name box (Done, View round and "Save changes" still add it).
- "Tag your group" in the round card's menu was already built in loop 1.

**B. The 6-digit email code**
- After an email sign-up, the "check your email" panel has a code box
  ("Got a 6-digit code in the email? Type it here."), a Confirm button,
  and three text buttons: "Didn't get it? Send it again", "Wrong email?
  Start again" and "Already confirmed? Sign in" (each 44 px
  tall to tap). Focusing the code box brings Confirm into view (the number
  keypad has no return key). The code
  signs in in the same tab, so a claim, a tapped reaction or an invite
  waiting in this browser goes through. The link in the email still works.
- **The sign-up screen fixes** (the founder asked for the sign-up screen
  to be fixed) changed this panel. They were built on the working branch
  on 2026-12-07 and are not live yet: they wait for the founder's OK on
  the Google line, their look at the email allowance, the note to the ads
  session, and their go-ahead to merge. All of it is in
  [project_status.md](project_status.md), the entry at the top. For this
  panel:
  - It also opens when a golfer signs in with the right password before
    confirming their email. They used to read "Invalid email or
    password". Now the green box says "Your email isn't confirmed yet.
    Tap the link in the email we sent you. Can't find it, or the link no
    longer works? Send it again below.", and the code box and the three
    buttons are there as after a sign-up.
  - "Didn't get it? Send it again" is new (as built on Dec 2 there was no
    resend button: the app had never had one for sign-up, and the plan
    said to add one only if it existed). It asks for a new confirmation
    email to the same address. After a sign-up the new email's link opens
    the same page as the first one's. After a sign-in before confirming
    it opens the page they were heading for this time. One line under
    the button says how it went:
    - for a minute after their sign-up or their own last send, the
      button answers by itself and nothing is sent: "Too soon to send
      another email. Wait a minute, then try again.";
    - after a sign-up: "Asked for a new email. Use the newest one: older
      ones stop working. Still nothing? You may already have an account:
      sign in below.";
    - after a sign-in before confirming: "Sent. Use the newest email:
      older ones stop working.";
    - when the sign-in service will not send one for now: "Can't send
      another email right now. Try again later."; when it could not be
      reached: "Couldn't send the email. Check your connection and try
      again."
  - The panel is placed so that its green box is near the top of the
    screen, with the code box and Confirm in view.
  - The line above the panel now says "Confirm your email…" from the
    calculator and from a shared round too, as it did from a claim link,
    an invite link and a year film.
- Wrong or old code: "That code didn't work. Check the numbers and try
  again, or send the email again below." (Until the sign-up screen fixes
  it ended "or tap the link in the email.") Too many tries: "Too many tries.
  Wait a minute, then try again." Supabase's own words never show. The
  message sits right under the digits, above Confirm, the box turns red
  (and stays red while it has focus), and Confirm is scrolled back into
  view, so all three show above the number keypad.
- Live only once the founder adds `{{ .Token }}` to Supabase's "Confirm
  signup" email; until then the email has no code and the box's wording
  doesn't promise one. The new Privacy Policy sentence ("The email that
  confirms your address has a link and a code") goes live with the
  merge, so the founder steps add `{{ .Token }}` straight after the
  merge, in the same sitting.

**C. "Your friend posted their first round"**
- New notification kind `invite_first_round`: "jake posted their first
  round at Rancho Park Golf Course. You brought them to Dogleg, so give
  them a welcome 👋". Tapping it opens the round. No score.
- The inviter comes from `public.referrals`: a sign-up from an invite
  link, from a friend's shared round (`?via=`), or from a claim link.
- "First round": no other round that isn't hidden and wasn't entered
  after the fact; rounds entered after the fact are set aside only in the
  invitee's first 30 days (after that, a golfer with any round on their
  profile isn't announced, as `not_first`).
- Once per invitee ever (a small ids-only record, written for each
  invitee's first fresh round once this is live, sent or not; for an
  invitee who had already posted before the paste or while the switch was
  off, at their next fresh round, as `not_first`), at most 5 a day per
  golfer, never for a private, hidden or backdated round, never if either
  account is banned, with its own switch ("Invited friends' first rounds"
  in Profile → Notifications) and Mute all. Kill switch: `app_settings`
  `first_round_notes`.
- Dedup, as decided: **skip if they already heard; a later partner note
  from the invitee takes it back.** If the inviter already got
  a note from the invitee about that round (for example "posted their
  first round on Dogleg", which goes to some followers: while the
  invitee's account is new, for a notable badge, or when they follow each
  other), this one isn't sent. If the invitee then tags the inviter on that
  round (the form's tagging, or the claim flow's "logged their score"),
  that partner note takes the first-round note back. So the inviter gets
  one note about that round, not two. (If the invitee later takes the
  inviter off the round, that partner note goes and the first-round note
  does not come back.)
- A private first round uses the note up quietly; backdated rounds don't
  use it up.

**D. The share picture up front**
- Right after Save Round, the post-round screen leads with the round's
  picture (the same one the Share card draws), drawn on the phone (about
  a quarter of a second in desktop Chromium), with a grey "Making your picture…" box until then.
  Under it: a big green **Share** (the phone's share sheet with the picture
  and the round's link, nothing else written), then **Save image** and
  **Copy link** (Copy link works while the picture is still being drawn).
  Computers get Save image (a download) and Copy link; iPhones and other
  apps' built-in browsers (Instagram, Facebook...) without picture sharing
  get Copy link and "Press and hold the picture to save it."
- A slow photo doesn't hold the picture back: it waits 1.5 seconds for
  the photo, and if the photo comes later it's drawn again with it.
- The picture is sized from the visible screen height, so the picture,
  Share and the Save/Copy row are all in view without scrolling in a
  375x553 viewport (an iPhone SE in Safari with its bars), 375x667 and
  390x844 (measured in Chromium with the Dogleg Score showing). Under
  them: "Add a photo" (it goes on the picture too), then the Dogleg Score
  details, badges, handicap, "Who'd you play with?" with the claim links,
  the caption, Invite friends, View round / Done. When the form had names
  of friends not on Dogleg (and the round can have claim links: not
  private, not entered more than a week after playing), a line right
  under Save image / Copy link, "Dave isn't on Dogleg yet: send their
  link ↓", scrolls down to the claim links (about 1,200 px down the
  screen otherwise). The round's Share link can't be used to claim a
  score; the claim link can. The line shows only once those names' claim
  links are on the screen, so never when claims are switched off (the
  kill switch) or unavailable, before `claim_links.sql` is in (the old
  "Send Jake this round" shares written words), when saving the names
  failed (until "Try again" saves them), or for a name taken off since.
- If the picture can't be drawn (or takes over 8 seconds), today's green
  Share button (the Share card) takes its place for the rest of that
  screen, the photo tile says "Show your friends the course" instead, and
  a photo added is shown by itself, as before. When the Share card can't
  draw the picture either, it shows "Preview unavailable" and leaves out
  Share Image (it used to show it greyed out); Copy Link and Copy for
  group chat still work.
- The Share card's own "Share Image" now sends the picture and link with
  no words too (it used to add "I shot 88 at …!").
- The picture never shows playing partners' names. A new round is never
  private (the app has no private switch), and the Share card has no
  private-round rule, so neither does the picture.
- The link is the Share card's (`?via=<you>&ch=share`), so sign-ups from
  it credit the golfer.

**How to judge it** (counts only, Google Analytics and the weekly
scoreboard; section 4's targets are unchanged):
- the tag rate (section 4) before and after: tagging in the form is the
  fix section 4 names for a tag rate under 15%;
- `partners_saved` with `source: 'score_entry'` vs the post-round picker's;
- `round_share` with `from: 'post_round'` per `post_round_image`
  `{ status: 'ready' }` (how many golfers who see the picture send it),
  split by `method` (share sheet, save image, copy link). On iPhone, Save
  image opens the share sheet with only the picture and counts
  `save_image` whatever app is picked there, so some of those are shares;
- `signup_code_verify` by `status`, and the scoreboard's unconfirmed
  accounts (target under 5%, now 12%);
- the first-round record's outcomes (`database/README.md`, "How to check
  it worked") and how many golfers switch the new note off (guardrail:
  10%).
