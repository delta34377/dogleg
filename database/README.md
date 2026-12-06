# Dogleg database files

The app has no server of its own. The browser talks straight to Supabase with
the public "anon" key plus the signed-in user's login token. So the database
itself decides what each user may read and write: its **grants** (which
columns a role may write), its **row level security policies** (which rows),
and its **functions** (RPCs). The files in this folder change those things.

You apply them **by hand**: Supabase dashboard → **SQL Editor** → **New
query** → paste the **whole** file → **Run**. Each file for this release
(`stats_layer.sql`, `feed_algorithm.sql`, `security_hardening.sql`, and the
repair/backfill files) runs as one transaction: if anything fails, nothing
changes, and you can fix the problem and run it again.

## The files

| File | What it is | When to run it |
|---|---|---|
| `stats_layer.sql` | The stats engine: score differentials, handicap index, Dogleg Score, badges, score limits, and the Stats tab / course page RPCs. | Run for this release. Safe to re-run; never rewrites old rounds. |
| `feed_algorithm.sql` | The feed RPCs. The live one is `get_feed_chronological_mixed`. | Run for this release (it now hides private rounds and banned users). Safe to re-run. |
| `security_hardening.sql` | Closes the "make yourself admin" hole and the other security gaps below. | Run for this release, **after** the two above. Safe to re-run. Re-run it after adding a column (see [The rule for new columns](#the-rule-for-new-columns)). |
| `social_growth.sql` | Newsletter opt-in, the welcome screen's golfers to follow, invite tracking, friend/milestone/mention/reply notifications, "Played with" partner tags, the weekly Dogleg Cup and the year in review. See [The social growth release](#the-social-growth-release). | Run **after** `security_hardening.sql`, once the new app is live. Safe to re-run. |
| `weekly_card.sql` | The Weekly Card: a six-hole social scorecard every week, avatar rings, the Card Book on profiles. See [The Weekly Card](#the-weekly-card). | Run **after** `social_growth.sql`, once the new app is live. Safe to re-run. |
| `growth_tracking.sql` | Where every golfer came from: which part of the app an invite link was shared from, invites that survive confirming the email in another browser, and how each new golfer found Dogleg. See [Growth tracking](#growth-tracking-where-golfers-come-from). | Run **after** `social_growth.sql` (before or after `weekly_card.sql`, either is fine), once the new app is live. Safe to re-run. |
| `handicap_page.sql` | The handicap calculator page (`www.dogleg.io/handicap`): an estimate from a few typed rounds that saves nothing, plus course and tee lookup for signed-out visitors. Also switches on "Add your recent rounds" in the app. See [The handicap calculator](#the-handicap-calculator-december-2026). | Run **last**, after the December versions of `social_growth.sql` and `weekly_card.sql` (it checks). Safe to re-run. |
| `claim_links.sql` | "Claim your round": the claim links a golfer sends the friends he typed by name in "Who'd you play with?", the public claim page's data, claiming a name, "Remove my name", and a switch for each kind of notification (Profile, Notifications). See [Claim your round](#claim-your-round-december-2026). | Run after the December versions of `social_growth.sql`, `weekly_card.sql` and `growth_tracking.sql` (it checks), and before `first_round_notes.sql`. Safe to re-run. |
| `first_round_notes.sql` | "Your friend posted their first round": one note to the golfer who brought someone to Dogleg (an invite link, a round they shared, or a claim link) when that golfer posts their first round. Once per golfer, at most 5 a day, never for private, hidden or entered-after-the-fact rounds, with its own switch in Profile, Notifications. See [First-round notes](#first-round-notes-december-2026). | Run after the latest `claim_links.sql` (it checks), and only once the app with its Privacy Policy wording is merged. Safe to re-run. |
| `year_wrap.sql` | Year wrap v2: the data for "Your 2026 film" at `/recap` (`get_year_wrap`: the year's rounds with hole scores, pars and yards, courses, clubs with map coordinates, the handicap index through the year), the video switch (on for everyone; one-line kill switch) and a self-test that runs it on production's own rows before anything is committed. See [Year wrap v2](#year-wrap-v2-december-2026). | Run **last**, after `claim_links.sql` and `first_round_notes.sql` (it checks for `social_growth.sql` and `stats_layer.sql`; it doesn't depend on `first_round_notes.sql`, so either order works). Safe to re-run; never changes the video switch once written. |
| `storage_policies.sql` | Photo storage rules (SECURITY-9). Only a signed-in golfer can upload, replace, see or delete files, and only in their own folder of `round-photos`. Visitors get no rule, and nobody can list other golfers' profile pictures. Pictures stay public by web address. Comes with `storage_policies_check.sql` (a read-only check) and `storage_policies_rollback.sql`. See [Photo storage rules](#photo-storage-rules-december-2026). | Already applied (2026-12-04). Any time, in any order. It changes no app table. Safe to re-run. |
| `scoreboard/` | Read-only reports the founder (or a weekly agent) runs in the SQL editor: `baseline.sql`, `growth_snapshot.sql` and `claims.sql` (the claim funnel). Counts only; they change nothing. | Any time. |
| `repair_nine_hole_totals.sql` | Optional one-time repair: finds nine-hole rounds that were scored as 18 holes and lets you fix them one by one. Changes nothing until you call its fix function. | Optional, after the three above. Read its header. |
| `stats_backfill.sql` | **Rewrites every user's history**: recomputes every round's stats and badges. | Only deliberately (read its warning). Not part of this release. |
| `notifications_hardening.sql` | July 2026 fix for forged notifications. | Already applied. Safe to re-run. |
| `admin_stats_engine.sql` | The admin "Stats Engine" panel RPCs, and `is_admin()`. | Already applied. Safe to re-run. |
| `admin_security_audit.sql` | Read-only diagnostic queries from the June 2026 audit. | Any time; changes nothing. |
| `tests/` | A local test database that imitates Supabase, used to test these files before they go anywhere near production. See `tests/README.md`. | Developers only. |

## The social growth release

This release adds the newsletter opt-in, the welcome screen for new golfers,
invite tracking, the new notifications, "Played with" partner tags, the
weekly Dogleg Cup, the year in review and the Weekly Card. Three SQL files,
and this time the **app goes first**:

1. **Merge the app** (the branch with these changes) to `master` and wait
   for Vercel to finish deploying. The new app works with the old database:
   every new section simply stays hidden until its SQL exists.
2. Check that the November hardening release is in (it is, if you ran
   `security_hardening.sql`). `social_growth.sql` stops with a clear message
   if it isn't, and changes nothing.
3. Paste **`feed_algorithm.sql`** (the whole file) and Run. New: a golfer
   who follows fewer than 5 people also gets the community's recent rounds,
   so a new account never opens an empty feed.
4. Paste **`social_growth.sql`** (the whole file) and Run. It's one
   transaction: if anything fails, nothing changes. It ends with a report
   table; every row should say ok, a number, or "on".
5. Paste **`weekly_card.sql`** (the whole file) and Run, any day of the
   week (see [The Weekly Card](#the-weekly-card)). One transaction again,
   ending with a report.

Why the app goes first: the database starts writing new kinds of
notification (milestones, mentions, partner tags...), and only the new app
knows how to show them in the bell.

You do **not** need to re-run `security_hardening.sql` afterwards: this file
adds no columns to profiles, rounds or comments, and locks its own internal
functions.

### What to do once it's in

- **Pick your "Dogleg picks"**: Admin → Growth → Dogleg picks. Every new
  golfer sees these first on the welcome screen, already ticked. Pick 5-10
  real, active golfers who post often (with photos) and are friendly in the
  comments. Your own account is a good first pick.
- **The newsletter list** is on the same page: Download CSV gives the email,
  username, sign-up date and where they said yes. When you start a newsletter,
  import it into an email tool (Buttondown, Beehiiv, Mailchimp...). The tool
  adds the unsubscribe link and your postal address that US law (CAN-SPAM)
  requires in every newsletter.
- **Importing a new list never removes anyone from your email tool**: someone
  who switched the newsletter off on their Profile page is simply missing
  from the new file, and the tool keeps sending to them. So before **each**
  send:
  1. Get the people to remove: Admin → Growth → **Download opt-outs CSV**
     (everyone who switched it off in the app, plus banned golfers, who are
     left out of the subscriber list). Without the app, the same list in the
     SQL editor:

     ```sql
     select u.email, p.username, e.newsletter_opted_out_at,
            case when e.newsletter then 'banned' else 'opted out' end as reason
     from public.email_preferences e
     join auth.users u on u.id = e.user_id
     left join public.profiles p on p.id = e.user_id
     where (not e.newsletter and e.newsletter_opted_out_at is not null)
        or (e.newsletter and coalesce(p.is_banned, false))
     order by e.newsletter_opted_out_at desc nulls last;
     ```
  2. Unsubscribe those emails in the email tool (most tools have a "bulk
     unsubscribe" or "import as unsubscribed" option).
  3. Then download a fresh subscriber list and import it.
- **Someone who unsubscribes in the email tool** stays unsubscribed there
  when you import again, but the app still shows their Profile switch as on
  and keeps them on your next download. Copy those emails over now and then,
  so the app agrees (put the emails in the list):

  ```sql
  update public.email_preferences e
  set newsletter = false, newsletter_opted_out_at = now(), updated_at = now()
  from auth.users u
  where u.id = e.user_id and e.newsletter
    and lower(u.email) in ('someone@example.com', 'another@example.com');
  ```
- **Try it yourself** with a second account: sign up, go through the
  welcome screen, follow, post a round, comment with `@yourname`, and open
  the bell on the main account. To try partner tags, follow the second
  account from your main account first: a golfer can only tag people who
  follow them (or who tagged them before), so a stranger can't tag anyone.
  A tagged golfer can take themselves off someone else's round.

### How to check it worked (read-only)

```sql
-- 1. The new tables exist (3 rows)
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('email_preferences', 'referrals', 'round_partners');

-- 2. Newsletter: how many said yes (the old sign-up box was copied in)
select count(*) filter (where newsletter) as subscribed, count(*) as decided
from public.email_preferences;

-- 3. No newsletter choice is left in the profiles everyone can read (0)
select count(*) from public.profiles where wants_newsletter;

-- 4. The three new triggers are on (3 rows, tgenabled = 'O')
select tgname, tgenabled from pg_trigger
where tgname in ('trg_dogleg_capture_profile_newsletter', 'trg_dogleg_round_social', 'trg_dogleg_comment_social');

-- 5. The app cannot write the new tables directly (all false)
select has_table_privilege('authenticated', 'public.email_preferences', 'INSERT') as prefs,
       has_table_privilege('authenticated', 'public.referrals', 'INSERT') as referrals,
       has_table_privilege('authenticated', 'public.round_partners', 'INSERT') as partners;
```

The functions need a signed-in user, so in the SQL editor they answer "Sign
in first". Check them in the app instead (the welcome screen, the Growth
page, the Cup card on the Feed, `/recap`).

### Things only production can answer

- **Adding a photo or caption after posting** updates the golfer's own round.
  That needs production's "update own rounds" policy, which isn't in git:
  `select policyname, permissive, cmd from pg_policies where schemaname = 'public' and tablename = 'rounds';`
  should list a PERMISSIVE row with cmd `UPDATE`. If not, the app shows "We
  couldn't save that" instead of saving (nothing else breaks).
- **Photos added later** are uploaded to `round-photos/<user id>/<round id>-<random>.jpg`,
  in the golfer's own folder like today's uploads. Production's storage
  rules (read on 2026-12-04) allow any name in that folder, and so does
  `storage_policies.sql`, so late photos work.

### How to roll it back

Only roll back the part that causes trouble. Paste into the SQL editor:

```sql
-- Stop the new notifications (rounds, comments). Posting is unaffected.
drop trigger if exists trg_dogleg_round_social on public.rounds;
drop trigger if exists trg_dogleg_comment_social on public.comments;
-- Show every new notification again, even about rounds that were hidden later
drop policy if exists dogleg_social_notifications_visible on public.notifications;
drop policy if exists dogleg_partner_notifications_visible on public.notifications;

-- Stop moving the old sign-up box into email_preferences
drop trigger if exists trg_dogleg_capture_profile_newsletter on public.profiles;

-- "Played with" (deletes every partner tag)
drop function if exists public.set_round_partners(uuid, uuid[], text[], uuid[]),
  public.set_round_partners(uuid, uuid[], text[]),
  public.link_partner_round(uuid, uuid), public.get_round_partners(uuid[]),
  public.get_recent_partners(integer), public.remove_me_from_round(uuid),
  public.dogleg_undo_claim_follow(uuid, uuid, timestamptz);
drop table if exists public.round_partners, public.round_partner_removals,
  public.round_claim_blocks, public.round_name_removals;

-- The Cup and the year in review (the app hides their cards)
drop function if exists public.get_weekly_cup(text), public.get_year_recap(integer);
```

Keep `email_preferences` (it is the record of who said yes to the newsletter)
and `referrals`. The previous feed function is in git history
(`git log -p database/feed_algorithm.sql`).

## The Weekly Card

`weekly_card.sql` adds the Weekly Card (the design is
[docs/weekly_card.md](../docs/weekly_card.md)): every Monday each golfer
gets a blank six-hole card for the social side of golf (post a round,
cheer friends, get answered, welcome a new golfer, play with a Dogleg
friend, bring a friend in), scored like golf with no bogeys. A card at 4
under or better puts a red ring on the golfer's avatar all next week (6
under: gold), and every signed card fills the Card Book on their profile.
The golf score never counts.

There is no scheduled job: a finished week is scored the first time
anyone's app reads it after Monday 00:00 in that golfer's time zone, then
stored for good in `weekly_cards`. Nobody can read that table from the app;
the app only gets what the functions decide to show (other people see your
ring and your book's totals, never your hole-by-hole card). It writes no
notifications and adds no columns to profiles, rounds or comments, so you do
**not** need to re-run `security_hardening.sql` afterwards. Its only changes
to posting: two tiny triggers make the server's clock, not the phone's, the
time of every new comment, and stop an edit from the app moving a comment
(or when a round was posted) in time. A third notes when two playing
partners' rounds were linked as the same game, in a new column,
`round_partners.linked_at`: a link made after one golfer's finished week
was already stored then counts in the week it was made, so both golfers
still score. Only the card reads that column: the app can still read
`round_partners` (where it can see the round), but only the columns it
had before, since a link time could date a partner's round that is private
by now. The card is scored by when things happened, so those times
must be real. The triggers only set a time and can never stop a post or a
link; posting rounds, comments, reactions, follows and partner tags
otherwise works exactly as before.

### Running it

1. `social_growth.sql` must be in first (the file stops with "Run
   social_growth.sql first" and changes nothing if it isn't). Since
   December 2026 it must be `social_growth.sql`'s latest version: the card
   shares its "entered after the fact" rule, and stops with "Paste the
   latest social_growth.sql again first" (changing nothing) without it. The
   app should be live already: it hides every card surface until this file
   exists.
2. Any day of the week is fine. The first run records that week's Monday
   (New York) as `launch_week`, and `backfill_from` 4 weeks earlier: those
   weeks are scored from rounds and comments already in the database the
   first time each golfer opens the app, so long-time golfers start with a
   real Card Book (and on the next Monday, a real reveal). Running it again
   never moves these dates.
3. Paste **`weekly_card.sql`** (the whole file) and Run. The first run takes
   a few seconds, and posting may pause for a moment while it adds 1
   column, 3 triggers and 5 indexes (a re-run skips them). It ends with a
   report: `tables`, `internal functions`, `partner link times`, `server
   clock` and `indexes` (added, or "ok (already there)"; if one says
   "skipped (table busy...)", just run the file again later),
   `launch_week`, `backfill_from`, `enabled: on`, `done`. If it stops with
   "The playing partners table (round_partners) was busy", nothing was
   changed: run it again in a minute.

### How to check it worked (read-only)

```sql
-- 1. The settings: {"enabled": true, "launch_week": "...", "backfill_from": "..."}
select value from public.app_settings where key = 'weekly_card';

-- 2. Stored cards: 0 right after the run; it grows as golfers open the app
select count(*) from public.weekly_cards;

-- 3. The app can't read or write the tables directly, nor read when
--    partners linked their rounds (all false)
select has_table_privilege('authenticated', 'public.weekly_cards', 'SELECT') as cards_read,
       has_table_privilege('authenticated', 'public.weekly_cards', 'INSERT') as cards_write,
       has_table_privilege('authenticated', 'public.weekly_card_state', 'SELECT') as state_read,
       has_table_privilege('authenticated', 'public.weekly_card_seasons', 'SELECT') as seasons_read,
       has_column_privilege('authenticated', 'public.round_partners', 'linked_at', 'SELECT') as link_time_read;

-- 4. The four app functions exist (4 rows)
select proname from pg_proc
where proname in ('get_weekly_card', 'get_card_book', 'get_card_flair', 'void_weekly_card_admin');

-- 5. The three clock triggers are on (3 rows, tgenabled 'O')
select tgname, tgenabled from pg_trigger
where tgname in ('trg_dogleg_comment_clock', 'trg_dogleg_round_keep_created', 'trg_dogleg_partner_linked_at');
```

The functions need a signed-in user, so in the SQL editor they answer "Sign
in first". Check them in the app: the ⛳ chip in the top bar (tap it for the
"This week" sheet), the "This week" card after the 4th round on the Feed,
and the Card Book on your profile.

### The kill switch

Hides the ⛳ chip, the card in the "This week" sheet and the card's line on
the Feed's "This week" card (the Cup's line stays), the rings and the Card
Book everywhere, at once. Nothing is
deleted, and turning it back on brings everything back.

To switch it **off**, run only this line:

```sql
update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'weekly_card';
```

To switch it back **on** later, run only this line:

```sql
update public.app_settings set value = jsonb_set(value, '{enabled}', 'true') where key = 'weekly_card';
```

(Don't paste both at once: the second line would switch it straight back
on. Running the whole `weekly_card.sql` again never changes this switch.)

### Striking a card

If someone clearly farmed a card (sock-puppet accounts answering them, for
example), an admin can strike that week: it then counts for nothing (no
ring, no bag tag, no title, not their card PR). In the SQL editor (put in the
username and the Monday that started the week):

```sql
update public.weekly_cards set voided = true
where user_id = (select id from public.profiles where username = 'their_username')
  and week_start = '2026-12-07';
```

If it says `UPDATE 1`, it's done. If it says `UPDATE 0`, that week isn't
stored yet (nobody has opened the app since it ended). Store their finished
weeks first, then run the same `update` again:

```sql
select public.dogleg_card_settle((select id from public.profiles where username = 'their_username'));
```

The current week can't be struck until it ends (on Monday). Banning a golfer
removes their ring and book, and stops anything they do counting on anyone
else's card.

### Tuning the numbers

Every threshold (holes that sign a card, the red and gold bars, the title
counts, how many friends make a birdie...) is in one function,
`dogleg_card_rules()`, near the top of `weekly_card.sql`. To change one, copy
that whole `CREATE OR REPLACE FUNCTION public.dogleg_card_rules() ...`
statement into the SQL editor, edit the number and Run it. This week's cards
use it on their next read; finished weeks keep the scores they had. The app
shows the numbers it gets from the database (the sign, red and gold bars and
every hole's birdie and eagle counts), so a tune shows up in its text too.
`partners_eagle` is also what the Card Book counts as a "Full foursome" (you
and 3 friends), so leave it at 3 unless you want that collectible to mean
something else; the card's own rows stop saying "foursome" when it isn't 3.

Titles and bag tags are counted from the stored cards with these numbers,
each time a book or card is read. So changing `titles`, `tag_cards` or
`tag_cards_winter` re-grades the season under way: raising one takes that
title or bag tag away from golfers who have it this season, and lowering
one hands it out. A season that has ended keeps the numbers it had when
the year turned (the first read on or after 1 January stores them, in
`weekly_card_seasons`), so a past season's titles never change. If you want
to raise one of those bars, early January is the kindest time: a tune from
New Year's Day on only counts for the new season. (1–3 January 2027 are
still 2026's last week; that week is graded with 2026's stored numbers.)
To see which seasons are stored:

```sql
select season, rules, frozen_at from public.weekly_card_seasons order by season desc;
```

If a season was ever stored with numbers you didn't mean (say you tuned on
31 December), you can put its numbers back by hand, for example
`update public.weekly_card_seasons set rules = jsonb_set(rules, '{titles,regular}', '3') where season = 2026;`

Two numbers are about time, and they are separate: `posted_within_days`
(8) is how many days after a game its round may be posted and still count
(so last summer's rounds typed in today earn nothing), and `link_days` (8)
is how long after both partners' rounds were posted a link between them
still counts in the week it was made. Playing Partners works out how far
back to look from both, so any values credit both partners. The app gets
`posted_within_days` from the card too, for the post-round screen.

**Keep a copy of your edited statement.** Running the whole `weekly_card.sql`
again (for a later update, say) puts every number back to the file's
defaults; run your saved statement again afterwards. If the file's
statement has a number your saved copy doesn't (a later update can add
one), copy it in; a copy saved before `link_days` existed works as it is
(8 days).

Before changing anything, look at how cards are doing (read-only; "active"
means at least one hole played; give it 4 weeks after launch):

```sql
-- How each week's cards finished (the last 8 weeks)
select week_start,
       count(*) filter (where thru > 0)            as active,
       count(*) filter (where signed)              as signed,
       count(*) filter (where tier = 'signed')     as card_signed,
       count(*) filter (where tier = 'red')        as in_the_red,
       count(*) filter (where tier = 'lights_out') as lights_out
from public.weekly_cards
where not voided and week_start >= current_date - 56
group by week_start
order by week_start desc;

-- How often each hole reaches each mark, as a % of active cards (the last 8 weeks)
select h ->> 'key' as hole,
       round(100.0 * count(*) filter (where h ->> 'mark' is not null) / count(*), 1) as pct_par_or_better,
       round(100.0 * count(*) filter (where h ->> 'mark' in ('birdie', 'eagle', 'ace')) / count(*), 1)
         as pct_birdie_or_better,
       round(100.0 * count(*) filter (where h ->> 'mark' in ('eagle', 'ace')) / count(*), 1) as pct_eagle_or_ace
from public.weekly_cards c
cross join lateral jsonb_array_elements(c.holes) with ordinality as e(h, o)
where not c.voided and c.thru > 0 and c.week_start >= current_date - 56
group by h ->> 'key', o
order by o;
```

How to read it: if most active cards end up in the red, the red ring means
little (lower `red_at`, for example to -5). If hardly anyone signs a card,
the bars are too high. If one hole is almost never played, its step text in
the app may need work before its numbers do.

### How to roll it back

Prefer the kill switch above: it hides everything and keeps every card.
A full rollback deletes every stored card and Card Book for good:

```sql
drop function if exists public.get_weekly_card(text), public.get_card_book(uuid),
  public.get_card_flair(uuid[]), public.void_weekly_card_admin(uuid, date);
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace and proname like 'dogleg\_card\_%' loop
    execute format('drop function %s', f);
  end loop;
end $$;
drop table if exists public.weekly_cards, public.weekly_card_state, public.weekly_card_seasons;
delete from public.app_settings where key = 'weekly_card';
```

The app hides the card once the functions are gone. The 5 indexes it added
(`comments_user_created_idx`, `comments_round_created_idx`,
`rounds_user_created_idx`, `rounds_created_idx`,
`follows_following_follower_idx`) can stay: they only speed up reads. So
can the three clock triggers (`trg_dogleg_comment_clock` on comments,
`trg_dogleg_round_keep_created` on rounds, `trg_dogleg_partner_linked_at`
on round_partners) and the `round_partners.linked_at` column: they keep
those times honest for everything else too. To remove them anyway:

```sql
drop trigger if exists trg_dogleg_comment_clock on public.comments;
drop trigger if exists trg_dogleg_round_keep_created on public.rounds;
drop trigger if exists trg_dogleg_partner_linked_at on public.round_partners;
drop function if exists public.dogleg_comment_clock(), public.dogleg_round_keep_created(),
  public.dogleg_partner_linked_at();
alter table public.round_partners drop column if exists linked_at;
```

## Growth tracking: where golfers come from

`growth_tracking.sql` answers "where did this golfer come from?" for every
new sign-up. It does three things:

1. **Invite channels.** Every invite link the app makes now says where it
   was shared from (`/join/mark?ch=recap`, or the short
   `www.dogleg.io/j/mark/r` printed on the year-in-review image). The
   `referrals` table gets a `channel` column. Only these values are ever
   stored: `welcome`, `profile`, `search`, `feed`, `card`, `recap`,
   `partner`, `share`, `postround`, `crew` (not used yet), `newsletter`,
   and (since December 2026) `claim`: a friend's claim link, see [Claim
   your round](#claim-your-round-december-2026). Anything else is stored as
   empty. Invites recorded before this file have
   no channel. `accept_invite(username)` keeps working exactly as before;
   the new app calls `accept_invite(username, channel)`.
2. **Invites that survive email confirmation.** Someone who signs up with
   email often confirms it in another browser (the Gmail app, say), which
   never saw the invite link. The sign-up form now saves the inviter in the
   account's sign-up details, and `claim_signup_invite()` applies it with
   exactly the same rules as an invite link, at most once per golfer.
   Signing up from a friend's shared round (whose link now names the friend
   who shared it) counts as that friend's invite too. (Only for a new
   account: someone who already has one and logs in from that round page
   doesn't follow the friend who shared it.)
3. **How each golfer found Dogleg.** A new private table,
   `signup_attribution`, one row per new golfer, written once by
   `record_signup_attribution(...)`: the campaign tags on the link they
   first opened (`utm_source` and friends), whether it was a Google ad
   click (yes/no only), the website that sent them (its name only), the
   page they landed on, and the friend tags (who invited them, from where,
   whose round they opened). For visitors in the EEA, the UK and
   Switzerland, and anyone who turned analytics off on the Privacy page,
   only the friend tags are kept (`eu_limited` is true on those rows). Only
   accounts created in the last 14 days are recorded, and only from a visit
   the app saved before the account was made, so golfers who signed up
   before the new app went live simply have no row. Nobody can read this
   table from the app.

It changes nothing else: no new notifications, no columns on profiles,
rounds or comments, so you do **not** need to re-run
`security_hardening.sql` afterwards.

### Running it

1. The app should be live already. Until this file is in, the app behaves
   exactly as before: it tries the new functions, quietly gets "not found",
   and carries on (invites are still recorded, just without a channel).
2. `social_growth.sql` must be in first. If it isn't, the file stops with
   "Run social_growth.sql first" and changes nothing.
3. Paste **`growth_tracking.sql`** (the whole file) and Run. It takes a
   second. It's one transaction: if anything fails, nothing changes. It
   ends with a report: `invite channels`, `accept_invite`, `signup invite`,
   `signup attribution` (with how many golfers are recorded so far) and
   `done`. If it stops with "The invites table (referrals) was busy",
   nothing was changed: run it again in a minute.
4. Safe to paste again at any time. If you ever re-run `social_growth.sql`,
   paste this file again after it (both versions of `accept_invite` keep
   working in between, the old one just doesn't record the channel).

### How to check it worked (read-only)

```sql
-- 1. The new column (1 row: channel)
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'referrals' and column_name = 'channel';

-- 2. Both versions of accept_invite, plus the two new functions (4 rows)
select oid::regprocedure from pg_proc
where proname in ('accept_invite', 'claim_signup_invite', 'record_signup_attribution');

-- 3. The app can't read the new table (both false)
select has_table_privilege('authenticated', 'public.signup_attribution', 'SELECT') as app_can_read,
       has_table_privilege('anon', 'public.signup_attribution', 'SELECT') as visitors_can_read;

-- 4. After a few sign-ups: where new golfers came from
select source, channel, count(*) from public.signup_attribution
group by source, channel order by count(*) desc;

-- 5. Which invite channels bring golfers in
select coalesce(channel, '(none)') as channel, count(*) from public.referrals
group by 1 order by 2 desc;
```

The functions need a signed-in user, so in the SQL editor they answer "Sign
in first". To see it work, sign up a test account from an invite link in a
private window, then run checks 4 and 5.

One more check, in the browser rather than the SQL editor, once the new app
is live: open **https://www.dogleg.io/api/geo**. It should show only
`{"eea":false}` when you are in the US (or `{"eea":true}` from Europe). If it
shows the Dogleg web page, an error, or nothing, tell a developer: until
that is fixed, the app treats every visitor as being in Europe, so every new
golfer is recorded with only the friend tags (source `unknown` in check 4).
Privacy is safe either way; only the numbers are missing.

### How to roll it back

The app keeps working without this file (it goes back to recording invites
without a channel). To remove it, two steps, in this order:

1. Paste **`social_growth.sql`** again and Run. That puts the original
   `accept_invite(username)` back (this file made it use a helper that the
   next step removes).
2. Then run:

```sql
drop function if exists public.accept_invite(text, text), public.claim_signup_invite(),
  public.record_signup_attribution(jsonb), public.dogleg_accept_invite(text, text),
  public.dogleg_invite_channel(text), public.dogleg_meta_username(jsonb),
  public.dogleg_attr_text(jsonb, integer);
drop table if exists public.signup_attribution;
alter table public.referrals drop constraint if exists referrals_channel_check;
alter table public.referrals drop column if exists channel;
```

Dropping the table deletes every "how they found Dogleg" row for good, and
dropping the column deletes every invite's channel (the invites themselves
stay).

## The handicap calculator (December 2026)

Three things, built together (the growth plan the founder approved):

1. **`www.dogleg.io/handicap`**, the Google Ads landing page for handicap
   searches. A signed-out visitor picks a course and tees, types 3 to 5
   recent rounds (up to 20) and gets "Your handicap estimate: 14.2",
   labelled "WHS-style estimate, not an official Handicap Index", with each
   round's differential. `handicap_page.sql` adds the three functions it
   calls, which anyone may call, signed in or not:
   - `get_handicap_estimate(rounds)`: works the estimate out with the stats
     engine's own functions (`stats_layer.sql`), so it is the same number
     the app shows once a new golfer saves the same rounds (the SQL tests
     check that for 3, 5, 8 and 20 rounds and for nine-hole rounds). It
     **saves nothing**: Postgres itself refuses any write in it.
   - `search_courses_public(words)` and `get_course_tees_public(course)`:
     course names, places, tees, ratings and slopes. Only public course
     data; never anything about a golfer. The search finds the courses
     that have every typed word somewhere in their club name, course name,
     city or state, in any order ("torrey pines south", "bethpage black",
     "papago az"); see [The course search](#the-course-search) below.
   Postgres can't rate-limit callers, so instead every input is small and
   checked (at most 20 rounds and 8,000 characters, real tee ids, scores
   9-200, dates in the last 12 months, search text of 2-60 characters of
   which at most 8 words have to be found, at most 25 results and 30
   tees; of a longer search text only the first 8,000 characters are
   read). An estimate or a tee list reads only the
   courses and tees it names: the file adds an index on `tees.course_id`
   (`tees_course_id_idx`, only if there is none yet; a few seconds to
   build), which nothing had. A course search reads the course list once
   (about 30 ms on the test machine, up to about 100 ms when nearly
   every course has the words typed). Supabase's own API limits apply
   on top.
2. **"Add your recent rounds"** in the app: a golfer adds a few rounds from
   earlier in the year and gets a handicap straight away. Rounds typed
   there are 9 or more days old, so they notify nobody and score nothing on
   the Weekly Card. They are saved as normal rounds (a total only), only
   when the golfer taps Save. **The one-Save change** (built on the working
   branch on 2026-12-06 and not live yet: it waits for the founder's
   go-ahead to merge): a golfer
   who arrives with rounds from the calculator saves all of them there with
   one Save, whatever their dates. Before it, a calculator round from the
   last 8 days went to Add Round instead. A calculator round played in the
   last 7 days is a fresh round to the database, like one posted with Add
   Round: it can notify followers, take a Welcome Committee place, score on
   the Weekly Card and be the golfer's first round. (The 7 days are counted
   from the server's UTC date on the day of the Save. When the golfer's own
   date is a different one, for example in the evening in the Americas or
   in the morning in Asia and Australia, the line sits a day earlier or
   later on their calendar. The app's own words say "the last 8 days",
   which covers both.) On such a visit a round the golfer adds by hand can
   be this recent too, and is then treated the same way. The change is in
   the app only. None of the SQL files you paste changed, and there is
   nothing to paste: the database has no rule against recent dates, and
   both forms save a round the same way. The welcome screen offers it from
   December to
   February, and always to a golfer who brings rounds from the calculator
   ("Save these and keep it automatic" carries them through sign-up); the
   Stats tab offers it while there is no handicap yet.
3. **A Weekly Card fix** for rounds entered after the fact (played more
   than 7 days before they were posted, the rule the round notifications
   already used): they no longer take a new golfer's three Welcome
   Committee places, and a new golfer's first round that wasn't entered
   after the fact (in their first 30 days, the card's new-golfer window)
   still gets the "posted their first round on Dogleg. Give them a
   welcome 👋" note to their followers (before, it went to the oldest typed-in
   round, which told nobody; a long-time golfer who always logs late never
   gets it). That's a change to `social_growth.sql` (the
   notification) and `weekly_card.sql` (the card), which now share one rule,
   `dogleg_round_backdated`. With the one-Save change (item 2) this still
   holds for typed-in old rounds. But a calculator round from the last 7
   days saved on "Add your recent rounds" is a fresh round. So for a new
   golfer it takes the first-round welcome at that Save, usually before
   anyone follows them, and their next round is no longer announced as
   their first round. It goes out as an ordinary round, or as a big moment
   (a personal best and so on) if it is one.

With the one-Save change, some comments in the SQL files are out of date:
they still describe "Add your recent rounds" as old rounds only (in
`handicap_page.sql`, `first_round_notes.sql`, `weekly_card.sql` and
`social_growth.sql`). They are stale on purpose: the files are left
unedited, so they still match what is live.

No new tables or columns (just one index on `tees`), so you do **not**
need to re-run `security_hardening.sql` afterwards.

### Running it

The app can go live before or after these files: until `handicap_page.sql`
is in, `/handicap` says "The calculator is coming soon" (and still offers a
free account), and "Add your recent rounds" stays hidden. Paste these four
files, in this order, one after the other (each the whole file, then Run;
each is one transaction: if anything fails, nothing changes):

1. **`social_growth.sql`** (again). It changes the round notification and
   adds the shared rule. It ends with its usual report and `done`.
2. **`weekly_card.sql`** (again). It changes the Welcome Committee rule. It
   stops with "Paste the latest social_growth.sql again first", changing
   nothing, if step 1 was skipped. Ends with its report and `done`.
3. **`growth_tracking.sql`** (again). Re-running `social_growth.sql` put
   back the old one-part `accept_invite`, so this puts the invite-channel
   version back (the app keeps working in between).
4. **`handicap_page.sql`** (new). It stops, changing nothing, with "Paste
   the latest database/social_growth.sql first" or "...weekly_card.sql
   first" if step 1 or 2 is missing. It ends with a report:
   `handicap estimate` (up to 20 rounds, saves nothing), `course lookup`
   (with how many courses it can search) and `done`.

All four are safe to paste again at any time.

### How to check it worked (read-only)

```sql
-- 1. The three functions anyone may call (3 rows, visitors_can_call true)
select p.oid::regprocedure, has_function_privilege('anon', p.oid, 'EXECUTE') as visitors_can_call
from pg_proc p where p.proname in ('get_handicap_estimate', 'search_courses_public', 'get_course_tees_public');

-- 2. The shared "entered after the fact" rule (2 rows)
select oid::regprocedure from pg_proc where proname in ('dogleg_round_backdated', 'dogleg_card_backdated');

-- 3. A course search: ONE row holding a list of up to 20 courses
--    ([{"course_id": ..., "course_name": ..., "club_name": ...}, ...])
select public.search_courses_public('pebble');
--    ...and several words in any order: a list with one course, Torrey
--    Pines Golf Course, "South" (an empty list, [], means the file in
--    production is still the version from before 2026-12-05)
select public.search_courses_public('torrey pines south');

-- 4. An estimate for three made-up 18-hole rounds on one rated tee of an
--    18-hole course (saves nothing): "ok": true and an "index"
select public.get_handicap_estimate(jsonb_build_array(
  jsonb_build_object('tee_id', t.tee_id, 'date', to_char(current_date - 60, 'YYYY-MM-DD'), 'score', 92, 'holes', 18),
  jsonb_build_object('tee_id', t.tee_id, 'date', to_char(current_date - 40, 'YYYY-MM-DD'), 'score', 88, 'holes', 18),
  jsonb_build_object('tee_id', t.tee_id, 'date', to_char(current_date - 20, 'YYYY-MM-DD'), 'score', 95, 'holes', 18)))
from (select t.tee_id::text
      from public.tees t join public.courses c on c.course_id = t.course_id
      where c.num_holes::text = '18'
        and t.slope::text ~ '^[0-9.]+$' and t.slope::numeric between 55 and 155
        and t.course_rating::text ~ '^[0-9.]+$' and t.course_rating::numeric between 60 and 80
      limit 1) t;

-- 5. The tees index the calculator relies on (1 row)
select indexrelid::regclass from pg_index
where indrelid = 'public.tees'::regclass and indkey[0] = (select attnum from pg_attribute
  where attrelid = 'public.tees'::regclass and attname = 'course_id');
```

Then, in a private browser window, open **https://www.dogleg.io/handicap**:
search a course you know, pick the tees, type three rounds and tap
"Calculate my handicap". You should see the estimate with its label and a
table of differentials. If the page says "coming soon", `handicap_page.sql`
isn't in yet.

### The course search

The search behind the calculator's course picker and "Add your recent
rounds" (`search_courses_public`; the work is in `dogleg_hcp_course_search`
in `handicap_page.sql`, and the comment above it has every rule). Since
2026-12-05:

- **Every typed word must be found** somewhere in the course's club name,
  course name, city or state, in any order: "torrey pines south",
  "bethpage black", "papago phoenix", "papago az", "papago arizona",
  "pinehurst no. 2". (Before, the whole phrase had to sit inside one of
  club name, course name or city, so all of these found nothing.)
- A word of three letters or more is found anywhere ("torr" finds Torrey
  Pines while the golfer is typing). A word of one or two letters must
  start a word or be the state ("portland or" is Portland in Oregon, not
  in Maine).
- **Little words never rule a course out:** golf, course, club, country,
  links, resort, gc, cc, the, at, of, and, no. "papago golf course" finds
  Papago Golf Club. Nor does the last word while it is being typed
  towards one of them: "bethpage black c", "... co" and "... cou" all keep
  Bethpage Black in the list. ("denver co" is still Denver in Colorado:
  one or two such letters are only left out when no course has them.)
- Capitals, apostrophes (straight or curly) and signs don't matter
  ("palmers", "we-ko-pa", "pinehurst #2"), and "&" is the same as "and"
  ("aberdeen golf and country club" finds Aberdeen Golf & Country Club).
  Spelling is not corrected ("tory pines" finds nothing) and an accent
  makes another letter ("montreal" does not find Montréal).
- **The order**, for the 8 rows the picker shows: first the courses that
  have the typed words in one piece in their club name, course name or
  city (those are the courses the search found before 2026-12-05, so
  "little club" still starts with The Little Club and "kansas city" with
  the clubs of Kansas City); then courses with the words in their own
  name, before courses that are only in a city of that name, before
  courses that needed their state's full name ("nevada": the towns called
  Nevada before the state); the state typed as its code first ("columbus
  in": Indiana); whole words before parts of words ("bay hill": Bay Hill
  before Bay Hills); names that start with what was typed; then A to Z by
  club, a club's courses together with numbers in order (#2 before #10).

Changing it only takes pasting `handicap_page.sql` again (the whole file;
it is safe to re-run and ends with its usual report). Nothing else has to
be pasted and **the app needs no deploy**: the function keeps its name,
what it is given and what it answers, so the live page uses the new search
at once. To go back, paste the earlier `handicap_page.sql` from git
history the same way.

It was checked against a copy of production's course list (22,587
courses): typed as "club + course", "club + city", "club, city, ST" and
similar, the course meant is in the first 8 rows 96 to 99 times in 100,
and 89 in 100 when the last word of the club's name is swapped for "golf
course" (0 to 1 in 100 before for all of those, except a club's name
typed alone, 96 before and after). What the search found before is still
listed first: a club called "The ..." typed without "The" is in the
first 8 rows 91 times in 100, as before.

How long one search takes (test machine, the real course list):

- an ordinary search: about 30 ms, about the same as before (31 against
  29 for a few words; a fully typed name is a little quicker than before,
  30 against 35 to 40);
- the first letters of a name: 38 ms against 29 before, on average over
  16 names typed letter by letter, because "go", "golf c" or "country c"
  are in nearly every club's name;
- such a search that nearly every course matches: 75 to 105 ms, against
  30 before, because every course found is put in order before the best
  25 are kept. That is about the most a search can cost: a text typed
  to be slow ("c c c c c c c c") takes about 100 ms.

These figures are from a test database of the kind that lower-cases
text the quick way. Production is the other kind (`datlocprovider` is
`i` in `select datlocprovider, datcollate from pg_database where datname =
current_database();`), where the old search was slower: 45 to 50 ms on
the test machine, so there every ordinary search got quicker.

On production itself (measured on 2026-12-06 by reading only: the new
search was run as a plain query next to the old one, and nothing was
changed): an ordinary search took about 65 ms against about 105 ms for
the old search, and a search that nearly every course matches ("golf c",
"go", "the c") 150 to 195 ms against 105 to 115. A signed-out visitor's
call may take 3 seconds at most (`statement_timeout`). Production's
server is small and its speed changes from one moment to the next
(during one measurement a plain read of the course list took 70 times
longer than usual), so read these as old against new, not as fixed
numbers.

### How to roll it back

The app goes back to "coming soon" on `/handicap` and hides "Add your
recent rounds" once the functions are gone:

```sql
drop function if exists public.get_handicap_estimate(jsonb), public.search_courses_public(text, integer),
  public.get_course_tees_public(text);
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace and proname like 'dogleg\_hcp\_%' loop
    execute format('drop function %s', f);
  end loop;
end $$;
```

Rounds golfers already saved stay: they are ordinary rounds. The index on
tees (`tees_course_id_idx`) can stay too: it only makes lookups faster. The
Weekly Card and notification changes don't need undoing. To go back to the
old rules anyway, FIRST drop the handicap functions as above (otherwise
"Add your recent rounds" would stay live under the old rules, and those
rounds would take new golfers' Welcome Committee places), then paste the
November versions of `social_growth.sql` and `weekly_card.sql` from git,
then `growth_tracking.sql` again.

## Claim your round (December 2026)

The plan is `docs/growth_plan.md` section 6. In short:

1. **Claim links.** Mike posts a round and types "Jake" and "Dave" in
   "Who'd you play with?". Under the names he gets **Send to the group
   chat** (one link for everyone) and **Jake's link** / **Dave's link**.
   Each is `www.dogleg.io/c/<12 letters>`, shared as the link alone (no
   message is written for him). Next to each name he sees Not opened,
   Opened (that name's own link), Claimed by @jake, or "Dave's name was
   removed from this round". When the group link has been opened he sees
   "Group link opened" once (the group link holds every name, so it can't
   say which friend opened it).
2. **The claim page.** Jake opens the link, taps his name, types his
   score and taps **Claim my round**. Not on Dogleg yet? He signs up (or
   signs in) first; the claim waits in his browser, and in his sign-up
   details for an email confirmed in another app. Then his name on Mike's
   round becomes his account, he and Mike follow each other, and Add
   Round opens filled in with Mike's course, tees, date and Jake's score.
   **Nothing posts until Jake taps Save Round.** Then Mike hears once,
   through the existing "jake logged their score from your round: 91".
   A claim itself sends no notification of any kind.
3. **Remove my name.** Anyone on the link can take a typed name off the
   round, without an account. The name can't be typed on that round again
   (it is kept, in small letters, with that round only, for that reason).
4. **Notification switches.** Profile now has a **Notifications** section:
   Reactions, Comments, Replies and mentions, New followers, Playing
   partners, Friends' rounds, and Mute all. The database itself skips a
   switched-off kind, whatever would have written it. (Since loop 2,
   `claim_links.sql` also knows the kind `invite_first_round`, "Invited
   friends' first rounds"; see [First-round notes](#first-round-notes-december-2026).)

The rules the database keeps:
- Links work only for a public round posted within 7 days of playing it,
  and stop 30 days after the round. Never for a private or hidden round,
  or a banned golfer's.
- The claim page shows the course, the date, the tees, the names still
  waiting, the usernames who already claimed, and **the poster's own
  score only**. Never anyone else's score, email or account id. Every
  problem (old, private, hidden, unknown, switched off) shows the same
  "This link has expired or the round isn't available any more."
- At most 5 claims a day per golfer. A claim that was taken off again
  (by the golfer, or by the claimer themselves) still counts for 24 hours
  after it was taken off, so taking yourself off doesn't free up another
  claim. A new account (30 days or newer) that
  claims is recorded as brought in by the round's golfer (`referrals`,
  channel `claim`). Only a claim writes that channel: no link can (the
  claim page's "See the round" link is an ordinary friend's invite,
  channel `partner`), so the scoreboard's claim numbers count real claims
  only. By default claims do **not** count on Weekly Card hole 6 (see the
  choices below).
- A claimed friend stays on the round even if Mike saves his partner list
  from a screen that loaded before the claim (it still says "Jake"): the
  database remembers which name was claimed and keeps that golfer instead
  of adding "Jake" again.
- **Taking a claimer off.** If the wrong person claimed "Jake", Mike sees
  "Claimed by @eve" and taps the × on her chip. He can type "Jake" again
  in the same save: the app tells the database which golfers he took off
  (`p_dropped` on `set_round_partners`), so eve goes and "Jake" comes back
  with a new link. Eve can't claim a name on that round again (the same
  group link can't put her back or make Mike follow her again; this is
  kept in `round_claim_blocks`, ids only). Mike can still tag her himself.
  If the claim made Mike follow eve (he didn't already), that follow is
  taken back with her, unless she is still on another of his rounds
  (then it goes when she comes off the last one). Eve's own follow of
  Mike stays; she can unfollow. A follow Mike already had before the
  claim, or made again himself afterwards, is left alone. Any removal of
  a claimer counts as "not them": if Mike takes the real Jake off a round
  Jake didn't play, the follow the claim made goes too (Mike can follow
  him again). If Mike deletes the round instead, nothing is undone. Eve's
  own round, if she posted one from the claim, still lists Mike until she
  edits it or taps Remove me on it.
- A list that has both the claimer and the name "Jake" adds a second
  friend called Jake.
- A golfer who claimed a name and then takes themselves off the round
  ("Remove me") leaves that name off the round too, as if they had tapped
  "Remove my name", and the follow back the claim made for the round's
  golfer goes too (as when the golfer takes them off, and with the same
  exceptions).
- Dogleg stores only the typed first name, never a phone number, email or
  contact of someone who isn't on Dogleg.
- "x played with you" and "x logged their score from your round" now go
  out only for a round played in the last 7 days and posted within 7 days
  of playing it (`social_growth.sql`). Tagging an older round still tags
  and links; it just tells nobody. One consequence: a friend who claims
  and posts more than 7 days after the round links quietly, so the poster
  isn't told.

### Running it

1. **Approve the Privacy Policy text, then merge the app.** The new
   Privacy Policy goes live with the app, before the SQL. It already
   describes claim links and Profile → Notifications, which only appear
   once `claim_links.sql` is in, so paste step 2 the same day as the
   merge. Until `claim_links.sql` is in, the new app behaves exactly as
   today: the picker still shows "Send Jake this
   round", there is no "Tag your group" in the card menu and no
   Notifications section on Profile, and `/c/...` links say "unavailable"
   (nobody has one yet). The browser's console shows a few "Failed to
   load resource" 404s (the app asking for `get_public_claim`,
   `get_my_claim_links` and `notification_prefs`, once per page load);
   that is expected until step 2, and nobody sees anything. Also waiting
   for `claim_links.sql`: a reaction or comment tapped on a shared round
   before signing up with email will survive confirming the email in
   another browser (kept in the sign-up details; the app always asks
   before sending it). The app adds it to the sign-up details only once
   the database has claim links, so it goes live with them.
2. Paste these four files, in this order, each the whole file, then Run
   (each is one transaction: if anything fails, nothing changes; each is
   safe to paste again):
   1. **`social_growth.sql`** (changed): the 7-day rule,
      `round_name_removals`, `round_claim_blocks`, and `set_round_partners`
      takes a fourth, optional part (`p_dropped`, the golfers taken off in
      that edit). The older three-part version is dropped first, so only
      one is left; today's app still works with it. Ends with its usual
      report and `done`. **Right after this step, check partner saving
      once:** in the app, open one of your rounds, change its "Played
      with" list and save. If it saves, all is well. (A phone with an
      older copy of the app open keeps working too; it reloads the new
      app on its next start.)
   2. **`weekly_card.sql`** (changed): claims don't count on hole 6 unless
      the founder switches them on. Ends with `done`.
   3. **`growth_tracking.sql`** (changed): lets `referrals` store the
      `claim` channel (only a claim writes it; links can't).
      Re-pasting `social_growth.sql` in step 1 put back the old one-part
      `accept_invite`, so this step is needed anyway. Ends with `done`.
   4. **`claim_links.sql`** (new). It first checks that steps 1-3 are in
      and stops, changing nothing, with "Paste the latest ... first" if
      one is missing. It ends with a small report whose **last line is
      `claims | ok`**. Above it: `claim columns`, `notification switches`,
      `claim links`, `switched-off notifications`, `claims switch` (on)
      and `founder choices` (mutual follow: yes; claims on Weekly Card
      hole 6: no; previews show: usernames).
   If a step stops with "... was busy; run this file again in a minute",
   nothing was changed: run it again.
3. You do **not** need to re-run `security_hardening.sql` or
   `handicap_page.sql` afterwards: no new columns on profiles, rounds or
   comments, and `claim_links.sql` locks its own internal functions.

### Before it goes live (founder checklist)

- **Approve the Privacy Policy wording before the app is merged** (it
  goes live with the app): the "Names your playing partners type."
  paragraph, including what is kept after "Remove my name" (or when a
  claimer takes themselves off), that a claimer the golfer took off can't
  claim on that round again, and that the golfer sees whether each link
  was opened; the claim sentence under "Invites" in section 1; the
  Notifications sentence in section 4; and the browser storage and
  sign-up details sentences in section 6 (which mention the score typed
  on the claim page). It is in `frontend/src/pages/PrivacyPolicy.js`
  (approved by the founder on Dec 2, 2026, and live since the app was
  merged as PR #23). If you switch mutual follow off, change "you and
  that golfer follow each other" there too.
- **Decide mutual follow knowing this:** anyone holding the group link
  (forwarded, or posted somewhere public) can claim a typed name. With
  mutual follow on, the round's golfer then follows that person, which
  also lets them tag the golfer on their own rounds. The golfer sees
  "Claimed by @username" and can take them off the round (tap × on their
  chip; typing the name again in the same save is fine). They then can't
  claim on that round again, and the follow their claim made for him is
  taken back, so he no longer follows them and they can't tag him any
  more (unless he follows or tags them himself). Until he notices, they
  can. Switching mutual follow off (one line, below) closes that.
- **Supabase Auth redirect URLs:** Supabase dashboard → Authentication →
  URL Configuration → Redirect URLs must allow
  `https://www.dogleg.io/c/**` (or a wildcard that covers it; `/rounds/**`
  already works, so there may be one). Otherwise the email confirmation
  link opens the home page instead of the claim page. The claim is still
  applied there, so this is polish, not a break.
- **A test claim** with a second account: post a round with a typed name,
  send yourself the link, claim it from a private window with a new
  account, post the round, and check you got exactly one notification.
- **By hand on a real iPhone and a real Android phone** (not possible in
  the test harness): the iMessage and WhatsApp link previews, email
  confirmation in the Gmail app, and sign-up inside Instagram's browser.
- **Go-live blocker: tap a claim link inside WhatsApp** on both phones
  before telling anyone about claim links. The link preview rule in
  `vercel.json` treats anything that calls itself "WhatsApp" as a preview
  bot, while the app treats WhatsApp as a person's in-app browser. Both
  can't be right. If WhatsApp's own browser says "WhatsApp" too, a person
  gets the preview page instead of the app, and its "Claim your round on
  Dogleg" link just reloads it (a loop). `/rounds/...` and `/join/...`
  links already work this way today. If it happens, turn claim links off
  with the kill switch (below) and tell Claude: the fix is a small change
  to the `vercel.json` rule.
- **Google Analytics sees claim links.** Page views in Google Analytics
  include the address, so `/c/<12 letters>` shows up there (Vercel's page
  counts get just `/c`). Only you can see it, and links stop working 30
  days after the round. The Google tag in `public/index.html` was left
  alone on purpose (the ads set-up). The claimer's score is not in any
  address: the Add Round page a claim opens carries it in the page's
  history state, so no analytics tool sees it.

### How to check it worked (read-only)

```sql
-- 1. The functions the app calls, and who may call them (6 rows):
--    get_public_claim and remove_partner_name: visitors true;
--    the other four: visitors false, golfers true
select p.oid::regprocedure,
       has_function_privilege('anon', p.oid, 'EXECUTE') as visitors_can_call,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as golfers_can_call
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('get_my_claim_links', 'get_public_claim', 'claim_partner_spot',
                    'claim_signup_claim', 'remove_partner_name', 'set_notification_pref');

-- 2. The app can't read the claim links or the removed names (all false)
select has_column_privilege('authenticated', 'public.round_partners', 'claim_token', 'SELECT') as golfers_read_links,
       has_column_privilege('anon', 'public.round_partners', 'claim_token', 'SELECT') as visitors_read_links,
       has_column_privilege('authenticated', 'public.round_partners', 'claimed_name', 'SELECT') as golfers_read_claimed_name,
       has_column_privilege('authenticated', 'public.round_partners', 'claim_followed_back', 'SELECT') as golfers_read_follow_note,
       has_table_privilege('authenticated', 'public.round_claim_links', 'SELECT') as golfers_read_group_links,
       has_table_privilege('authenticated', 'public.round_name_removals', 'SELECT') as golfers_read_removed,
       has_table_privilege('authenticated', 'public.round_claim_blocks', 'SELECT') as golfers_read_blocks;

-- 3. The notification switch check is on (1 row)
select tgname from pg_trigger
where tgrelid = 'public.notifications'::regclass and tgname = 'trg_dogleg_notification_prefs';

-- 4. The switches (1 row)
select value from public.app_settings where key = 'claims';

-- 5. A link that doesn't exist says unavailable (1 row: {"status": "unavailable"})
select public.get_public_claim('abcdefghjkmn');
```

The other functions need a signed-in golfer, so in the SQL editor they
answer "Sign in first". The test claim above is the real check.

### The kill switch and the founder's three choices

Each is one line in the SQL editor. None needs a re-paste or an app
change, and re-pasting `claim_links.sql` never changes them.

- **Kill switch** (every claim link shows "unavailable" and the picker
  shows no claim buttons; nothing is deleted):
  ```sql
  update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'claims';
  ```
  (`'true'` turns it back on.)
- **Mutual follow when a friend claims** (default: yes). To make the
  friend follow you without you following them back:
  ```sql
  update public.app_settings set value = jsonb_set(value, '{mutual_follow}', 'false') where key = 'claims';
  ```
  The claim page's line under the button changes by itself to "You'll
  follow mike".
- **Claims count on Weekly Card hole 6, Bring a Friend** (default: no). To
  count them from now on:
  ```sql
  update public.app_settings set value = jsonb_set(value, '{count_on_weekly_card}', 'true') where key = 'claims';
  ```
- **The name previews and the claim page show** (default: the username).
  To show first names instead:
  ```sql
  update public.app_settings set value = jsonb_set(value, '{poster_name}', '"first_name"') where key = 'claims';
  ```
  (`'"username"'` puts it back.) In-app text, like the Add Round banner,
  always uses @usernames.

Notification switches have no kill switch of their own: a golfer's choice
is theirs. To see how many golfers switched something off, run
`database/scoreboard/claims.sql` (below).

### The weekly numbers

`database/scoreboard/claims.sql` is the counts-only scoreboard for
`docs/growth_plan.md` section 4. Paste it into the SQL editor and Run (it
changes nothing; one table comes back, ending with "End of report"). It
shows the switches, the north star (active groups), the funnel (tag rate,
open rate, claim rate, claim to post, "Remove my name") since launch and
for the last 7 days, coming back and first-round answers, K_claim, the
source mix, ad activation, unconfirmed accounts, the guardrails (claims
undone, muted notifications) and totals, each next to its target. Never a
name, username, email, link or id. Shares and page views are only in
Google Analytics (events `claim_link_share`, `claim_page_view`).

### How to roll it back

**First choice: the kill switch** above. It stops every link at once and
keeps everything, so it can be turned back on.

To remove the claim links and notification switches completely (the app
goes back to "Send Jake this round" and hides the rest on its next page
load). Run it when few people are using the app: dropping the columns
briefly holds up partner tagging.

```sql
begin;
drop trigger if exists trg_dogleg_notification_prefs on public.notifications;
drop function if exists public.get_my_claim_links(uuid), public.get_public_claim(text, boolean),
  public.claim_partner_spot(text, uuid), public.claim_signup_claim(), public.remove_partner_name(text, uuid),
  public.set_notification_pref(text, boolean), public.dogleg_notification_allowed(),
  public.dogleg_claim_spot(text, uuid), public.dogleg_claim_lookup(text), public.dogleg_claim_token(),
  public.dogleg_claim_eligible(public.rounds), public.dogleg_claim_reason(public.rounds),
  public.dogleg_claim_poster_name(public.profiles), public.dogleg_claims_flag(text, boolean),
  public.dogleg_claims_on();
drop table if exists public.round_claim_links, public.notification_prefs;
alter table public.round_partners
  drop constraint if exists round_partners_claim_token_shape,
  drop column if exists claim_token, drop column if exists first_opened_at, drop column if exists claimed_at,
  drop column if exists claimed_name, drop column if exists claim_followed_back;
delete from public.app_settings where key = 'claims';
commit;
```

What stays, on purpose:
- **Claimed names stay** as ordinary partner tags (the golfer is on the
  round), and the follows and `claim` referrals they made stay.
- **Keep `round_name_removals` and `round_claim_blocks`** (and the
  December `social_growth.sql`): `set_round_partners` uses both tables, so
  dropping either would break every partner save. Names taken off stay
  off. (It also looks for the claimed name, but in a way that simply finds
  nothing once the column is gone.)
- The 7-day rule for partner notifications and the hole-6 filter stay.
  They are harmless without claim links (with the `claims` row gone,
  claims simply don't count on hole 6). To go back to the November
  partner rules anyway, first run
  `drop function if exists public.set_round_partners(uuid, uuid[], text[], uuid[]);`
  (the November file adds its own three-part version, and the app can't
  call either while both exist), then paste the November versions of
  `social_growth.sql`, `weekly_card.sql` and `growth_tracking.sql` from
  git, in that order, after the block above.
- Switched-off notifications go with `notification_prefs`: everyone gets
  every kind again.

## First-round notes (December 2026)

Growth loop 2 (`docs/growth_plan.md` section 2). When a golfer who joined
through someone's invite link, a round they shared, or a claim link they
sent posts their first round, the golfer who brought them hears once, so
they can welcome them:

> jake posted their first round at Rancho Park Golf Course. You brought
> them to Dogleg, so give them a welcome 👋

(Without a course or club name: "jake posted their first round. You
brought them to Dogleg, so give them a welcome 👋".) It is a new kind of
notification, `invite_first_round`. Tapping it opens the round. Who
brought whom comes from `public.referrals` (written for a sign-up from an
invite link, from a friend's shared round with `?via=`, or from a claim).

The rules the database keeps:
- **Once per golfer, ever.** A small record, `public.invite_first_round_notes`,
  remembers it was decided (the two account ids, the round id, what
  happened, when; no names, no messages). A row is written for each
  invited golfer's first fresh round once this is live (for a golfer who
  had already posted, their next fresh round, as `not_first`), also when
  nothing was sent (private, switched off, capped, already told, banned,
  not first), and it stays when that
  round is deleted (no link to rounds, on purpose). Deleting and
  re-posting a first round never sends it again. Nobody can read the
  record from the app. Rows go when either account is deleted.
- **At most 5 a day** for one golfer (rolling 24 hours). A 6th first round
  that day is never told, not even later.
- **"First round"** means the golfer has no other round that isn't hidden
  and wasn't entered after the fact (played more than 7 days before it was
  posted), the same rule as the existing "posted their first round on
  Dogleg" welcome. Rounds entered after the fact are only set aside in the
  golfer's first 30 days (the welcome's window): after that, any other
  round that isn't hidden makes it `not_first`, so a golfer who has logged
  late rounds for months isn't announced as posting their first. A golfer
  with no rounds at all is told whenever they post (unlike the welcome,
  which stops after 30 days).
- **Never** for a private or hidden round, or a round entered after the
  fact (rounds typed on "Add your recent rounds" are those; they don't use
  the note up, so the next fresh round still counts). With the one-Save
  change ("The handicap calculator", item 2), "Add your recent rounds" can
  also save calculator rounds from the last 7 days. Those are fresh
  rounds: one of them can be the golfer's first round and use the note up.
  A private first round uses it up quietly. Never if either golfer is
  banned.
- **Switch:** Profile → Notifications → "Invited friends' first rounds"
  (and Mute all). A note that was switched off when it was due is never
  sent later.
- **One note about the round, not two** (the rule is "skip if they
  already heard; a later partner note from jake takes it back"):
  - If the golfer who brought them already got a note from jake about
    that round, this one isn't sent. For example "jake posted their first
    round on Dogleg", which `social_growth.sql` sends to some of jake's
    followers (while jake's account is new, for a round with a notable
    badge, or when they follow each other); a follower who didn't get that
    gets this one instead.
  - If jake then tags them on that round ("jake played with you at ...")
    or logs his score from their round ("jake logged their score from your
    round: 91", the claim flow), that partner note is written as usual and
    this one is deleted. A golfer who switched off Playing partners keeps
    this one. If jake later takes them off the round, that partner note
    goes and this one doesn't come back (the same as the claim flow's
    "logged their score" today).
- Like the other round notes, it disappears for its reader while the round
  is hidden or private, or jake is banned, and comes back after.
- Posting a round is never affected: a problem in the note is logged as a
  warning and skipped.
- Known limit: two fresh rounds saved in one statement (not something the
  app does: it saves one round at a time) each see the other, so the golfer
  is recorded `not_first` and nobody is told. The existing first-round
  welcome behaves the same way.

### Running it

0. **Approve the Privacy Policy wording, then merge the app** (the new
   paragraph about the first-round note, plus a sentence each about the
   share picture and the sign-up code; it lives in
   `frontend/src/pages/PrivacyPolicy.js` and goes live with the app). The
   merge must come before step 2, which is what starts the notes: until
   then the live Privacy Policy says nothing about the note or its record,
   Profile has no switch for it, and the old app shows the note with the
   round's score. Right after the merge, add the code line to Supabase's
   "Confirm signup" email (docs/project_status.md, "Loop 2 and the share
   picture", founder step 2), since the new policy says that email has a
   code. Do step 1 after the merge too, as docs/project_status.md lists
   it (all of this SQL after the merge); pasting it before would do no
   harm, since the latest `claim_links.sql` only adds the new kind to its
   lists.
1. `claim_links.sql` must be its latest version, which knows the new kind
   (so golfers can switch it off):
   - If the "Claim your round" files are not pasted yet, paste them as
     planned (`social_growth.sql`, `weekly_card.sql`, `growth_tracking.sql`,
     `claim_links.sql`): `claim_links.sql` already includes the new kind.
   - If they are already in, paste **`claim_links.sql`** again (the whole
     file). It changed by one word in two lists; pasting it again is safe
     and keeps every switch and link. Last line `claims | ok`.
   - `social_growth.sql` changed only in its list of kinds (so a future
     paste keeps the new kind allowed). No need to paste it now.
   - Whenever `claim_links.sql` is pasted again later, use the repo's
     latest copy: an older copy (before this change) would drop the new
     kind from its lists, and golfers could then only stop these notes
     with Mute all. Once any golfer has switched the new kind off, an
     older copy doesn't even run: it stops with `check constraint
     "notification_prefs_type_check" of relation "notification_prefs" is
     violated by some row` and changes nothing. Paste the latest copy
     instead.
   - Whenever `social_growth.sql` is pasted again later, use the repo's
     latest copy too (not a saved SQL-editor snippet from before December
     2026). If the notifications table has a list of kinds
     (`dogleg_notifications_type_check`), an older copy rebuilds it without
     `invite_first_round`; from then on every first-round note fails that
     check without an error anyone sees and is recorded `muted` for good.
     Pasting `first_round_notes.sql` again puts the kind back (its report
     then says `notification types | ok (list refreshed)`).
2. Paste **`first_round_notes.sql`** (the whole file) and Run. One
   transaction: if anything fails, nothing changes. Safe to paste again.
   The first time, new rounds wait for it to finish (a second or two; it
   takes the rounds table first, so it can't deadlock with a round being
   posted). It ends with a small report: `notification types` (ok,
   "widened the old check" if the notifications table had a list of kinds,
   or "ok (already allows it)" when pasted again),
   `first round switch` (on), `first round ledger`, `first round trigger`,
   `partner notes take it back`, `hidden with its round`, and the **last
   line `first round notes | ok`**.
   - If it stops with "Paste the latest claim_links.sql first", do step 1,
     then this again. (Likewise "Paste the latest social_growth.sql first"
     or "Run database/security_hardening.sql first".)
   - If it stops with "... was busy; run this file again in a minute",
     nothing was changed: run it again.
3. You do **not** need to re-run `security_hardening.sql` or
   `handicap_page.sql` afterwards: no new columns on profiles, rounds or
   comments, and the file locks its own internal functions.

Once merged (step 0), the app has the switch and knows how to show the
note; nothing writes the note before step 2. If a golfer flips the new switch
while the database still has the older `claim_links.sql`, the app hides
just that switch for that page load (the database doesn't know the kind
yet) and nothing else changes.

### How to check it worked (read-only)

```sql
-- 1. Both triggers are on (2 rows)
select tgname from pg_trigger where not tgisinternal
  and tgname in ('trg_dogleg_round_social_invite', 'trg_dogleg_invite_note_take_back');
-- 2. The switch (1 row, {"enabled": true})
select value from public.app_settings where key = 'first_round_notes';
-- 3. What happened so far (counts only)
select outcome, count(*) from public.invite_first_round_notes group by outcome order by 1;
-- 4. The app can't read the record (false, false)
select has_table_privilege('authenticated', 'public.invite_first_round_notes', 'SELECT'),
       has_table_privilege('anon', 'public.invite_first_round_notes', 'SELECT');
```

What the outcomes in check 3 mean: `sent` (told), `already_told` (they
already had a note from the golfer about that round, such as the
first-round welcome), `capped` (a 6th in a day), `muted` (switched off, or Mute all),
`not_first` (the golfer had posted a fresh round before: before this file
was pasted, while the switch was off, or before the invite was recorded;
or, more than 30 days after joining, had any round on their profile, even
one entered after the fact; at launch this is the most common outcome,
since every invited golfer who has already posted gets one at their next
fresh round),
`private` (a private first round), `banned` (either golfer banned, or no
username). The real check is the test below.

**A test with a second account:** sign up with email from your own invite
link (`www.dogleg.io/join/<your username>`), post a round played today from
the new account, and check your main account's bell: "… posted their first
round at …", once. Post a second round from the new account: nothing more.
Don't follow the new account from your main account first: then you may
get the usual "… posted their first round on Dogleg" instead (the same
news, so this one is skipped, and check 3 says `already_told`).

### The kill switch

No new first-round notes from then on (nothing is deleted; first rounds
posted while it is off are not told later):

```sql
update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'first_round_notes';
```

(`'true'` turns it back on.) Pasting `first_round_notes.sql` again never
changes it. Each golfer's own switch is theirs; to see how many switched
it off, run `database/scoreboard/claims.sql` (its "Muted:" lines count
every kind).

### How to roll it back

First choice: the kill switch above. To remove it completely (run as one
block):

```sql
begin;
drop trigger if exists trg_dogleg_round_social_invite on public.rounds;
drop trigger if exists trg_dogleg_invite_note_take_back on public.notifications;
drop policy if exists dogleg_invite_notifications_visible on public.notifications;
drop function if exists public.dogleg_invite_first_round_note(), public.dogleg_invite_note_take_back(),
  public.dogleg_first_round_notes_on();
drop table if exists public.invite_first_round_notes;
delete from public.app_settings where key = 'first_round_notes';
delete from public.notifications where type = 'invite_first_round';
commit;
```

What stays, on purpose: the kind `invite_first_round` in the lists of
kinds (`claim_links.sql`, `social_growth.sql`, and the notifications
table's check if it has one; harmless), and golfers'
`invite_first_round` switches (harmless; the app hides the switch only if
saving it fails).

## Year wrap v2 (December 2026)

"Your 2026 film" at `/recap`: a short silent film of the golfer's year
(their rounds, best round and its scorecard, birdies, the courses and a
map of them, the handicap index and how it changed, and some of their
round photos), drawn on the phone, ending on a
poster. At the end the phone makes a video (MP4) and a picture of it; the
golfer shares them or nothing happens. Nothing is posted for them and the
database never receives the video or the picture.

`year_wrap.sql` adds what the film needs from the database:

- **`get_year_wrap(year, time zone)`**, for signed-in golfers only. It
  returns everything `get_year_recap(year)` returns, unchanged (so the
  older story and the lite film keep working), plus one new part, `wrap`:
  the golfer's rounds of that year (the newest 150) with hole scores, the
  card's pars, hole lengths in yards, the real par (never the app's
  default 72) and the round's photo address (for "My year in photos";
  added December 2026, see [The photos page](#the-photos-page-december-2026));
  the courses (pars, stroke index, tee yardages) and clubs
  (map coordinates, state, country; for a course typed in by hand, with no
  clubs row, the name and state typed on its public rounds when it has
  any; a course row's typed names likewise) they played, at most 40 of
  each; the handicap index after each day with a rated round (at most 60
  points: with more such days, each month's last one and 49 spread
  evenly); their
  sign-up date and how many rounds they had before that year; and the
  video switch below. The `wrap` part reads only the caller's own
  rounds (those of that year, and for "rounds before that year" and the
  handicap index their earlier ones too; never one a moderator hid; their own private rounds
  are in it, flagged: the film shows them like any other round, and what
  the golfer watches is what they share, less what they switch off on the
  end screen), the public course list, their own profile and the switch.
  Never: playing partners or claim links, reactions, comments, follows,
  invites, captions, tee times or any time of day, another golfer's
  photo, or anything about another golfer. (A round's own photo is in it,
  a private round's too: the film and its video show it unless the golfer
  switches Photos off.) **The v1 keys are `get_year_recap`'s, unchanged**,
  so they still include the biggest fan and the top playing partner
  (usernames, names and avatars) and the reactions, comments, fans and
  invite counts: the film never reads them (`recap/derive.js` copies none
  of them) and only the in-app fallback story shows them, never anything
  shared. Never wire a v1 key into the film or the poster. The function
  writes nothing (Postgres enforces it: it is `STABLE`).
- **The video switch**, `app_settings` key `year_wrap`, written once as
  `{"video": true}`: the video is **on for everyone**. Admins always get
  it, whatever the switch says. Re-pasting the file never changes the
  switch, so a switched-off video stays off.
- **A self-test**, `dogleg_year_wrap_selftest()`: before anything is
  committed, the paste runs `get_year_wrap` once as every golfer who has a
  round in this year's story (and, in January, last year's), on
  production's own rows. Postgres only checks a function's column names
  when it runs, so this is what proves the function works on production's
  real tables before the app relies on it. Only the database owner can run
  it (it is revoked from the app's roles and from the server key's
  `service_role`).

No new tables or columns, so you do **not** need to re-run
`security_hardening.sql` afterwards. `get_year_recap` is not touched:
re-pasting `social_growth.sql` later can't undo any of this.

### Running it

Either order works for the app and the SQL:
- **App first:** until this file is in, the new app asks for
  `get_year_wrap`, gets "not found" and plays the **lite film** from
  `get_year_recap` (no scorecards, map, photos page or handicap chart,
  and no video; the poster and the link still work). The browser's console
  shows one "Failed to load resource" 404 per visit to `/recap`; nobody
  sees anything.
- **SQL first:** today's app never calls `get_year_wrap`, so nothing
  changes until the new app is live.

Recommended: paste **`year_wrap.sql` last**, after `claim_links.sql` and
`first_round_notes.sql`; it doesn't depend on that one, so either order
works. Supabase dashboard → SQL Editor → New query → paste the whole file
→ Run. It is one transaction and safe to paste again. It first checks that
`social_growth.sql` (for `get_year_recap`) and `stats_layer.sql` are in,
and stops, changing nothing, if one is missing.

It ends with a small report. **The last line must be `get_year_wrap | ok`,
with `self-test | ok (N golfer-years)` above it** (N is about the number
of golfers with a round this year; 0 is fine on an empty database), and
`video switch | true` (or `false` if you had switched it off before a
re-paste).

**If it stops with `year_wrap.sql: nothing was changed. ...`**, nothing
was installed and nothing changed: the app keeps working exactly as
before (the lite film on a first paste; on a re-paste, the full film from
the version already installed, with the video switch as it was).
- "Paste the latest database/social_growth.sql first" or "Paste
  database/stats_layer.sql first": paste that file, then this one again.
- "The self-test failed (code message)": the function hit something in
  production's data or tables that the test database doesn't have. Copy
  the whole message to the developer. It normally contains only an error
  code and Postgres's description, never a golfer's name or id (some
  Postgres errors quote the value that failed, such as a number that
  didn't fit; only you see the message).

### The photos page (December 2026)

The film's "My year in photos" page (a pile of the golfer's round photos,
just before the end card, with a **Photos** switch on the end screen) needs
each round's photo from `get_year_wrap`. **Applied on 2026-12-04**
(Pacific time), right after the app release that has the photos page
(PR #28) was live: the report said `self-test | ok`, `video switch | true`
and `get_year_wrap | ok`, and both checks below passed (every photo
address starts with the project's own address). The version pasted on
2026-12-03 didn't send photos; with it the page and its switch simply
never appear (either order works: the app without the SQL shows no photos
page; the SQL without the app sends a photo address the old app ignores).

What changes: each round in `wrap.rounds` gets one more field, `photo`
(the round's `photo_url`, or null). Only the caller's own rounds, never a
hidden one, never another golfer's photo; a private round's photo is sent
(the film shows it like any other round's, in the video too, unless the
golfer switches Photos off). Nothing else changes; the report at the end
is the same.

After pasting, check that it is in (read-only; 1 row, `true`):

```sql
select position('photo_url' in p.prosrc) > 0 as sends_photos
from pg_proc p where p.oid = 'public.get_year_wrap(integer, text)'::regprocedure;
```

And check how the round photos' addresses start (read-only; it shows only
the storage address up to `round-photos/` and how many photos start with
it, never a golfer or a file name):

```sql
select left(photo_url, position('/round-photos/' in photo_url) + 13) as starts_with, count(*) as photos
from public.rounds where coalesce(btrim(photo_url), '') <> '' group by 1 order by 2 desc;
```

Every row must be **your project's address followed by
`/storage/v1/object/public/round-photos/`** (the same address as
`REACT_APP_SUPABASE_URL` in Vercel). The app only draws photos from exactly
that address, so a photo whose address starts with anything else (another
domain, `http` instead of `https`) is quietly left out: tell the developer.

### How to check it worked (read-only)

```sql
-- 1. The function, and who may call it (1 row: runs_as_owner true,
--    visitors_can_call false, golfers_can_call true)
select p.oid::regprocedure, p.prosecdef as runs_as_owner,
       has_function_privilege('anon', p.oid, 'EXECUTE') as visitors_can_call,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as golfers_can_call
from pg_proc p where p.oid = 'public.get_year_wrap(integer, text)'::regprocedure;

-- 2. The video switch (1 row: {"video": true})
select value from public.app_settings where key = 'year_wrap';

-- 3. The self-test again, any time (one number: the golfer-years it
--    checked; it changes nothing)
select public.dogleg_year_wrap_selftest();
```

`get_year_wrap` itself needs a signed-in golfer, so in the SQL editor it
answers "Sign in to see your year on Dogleg". The real check is the app:
open `/recap` signed in and watch your film to the end.

### The video switch (kill switch)

The video is on for everyone from the first paste. To switch it off for
everyone except admins (one line; no re-paste or app change; the film,
the poster and the link keep working, and the share button shares the
poster instead):

```sql
update public.app_settings set value = jsonb_set(value, '{video}', 'false') where key = 'year_wrap';
```

To turn it back on:

```sql
update public.app_settings set value = jsonb_set(value, '{video}', 'true') where key = 'year_wrap';
```

Only a clear yes (`true`, `"yes"`, `"on"`, `1`) turns it on; anything else,
or a missing row, is off. Admins (`profiles.is_admin`) always get the video,
so you can keep testing it while it's off for everyone else. The app also
falls back to the poster by itself on any phone that can't make the video,
including one that fails halfway.

### After launch: the founder's phone check

Right after the release, on your own iPhone, **in the installed Dogleg app
and in Safari**. (Since the one-film release of 2026-12-05:
the button that used to say "Send to my golf group" says **Save or share
your video**, and the video is exactly the film you watched.)

1. Open `/recap`: the film should start within a few seconds. Watch it to
   the end, and wait for **Save or share your video** (under about 30
   seconds; it says "Getting your video ready… n%" meanwhile, and **Share
   the poster** works while you wait).
2. One film: nowhere in the film or on the end screen does anything say
   "Different in your video", "Not in your video" or "What friends see",
   and there is no "Preview what friends see" button. Under the switches
   it says **In your video and poster**.
3. Tap **Save or share your video**: the share sheet should offer **Save
   Video, Messages, Instagram, Facebook and WhatsApp**.
4. **Save Video**, then play it in Photos: it plays, it is silent, it is
   the film you just watched (the same parts, your best round's course,
   day and scorecard, its Dogleg Score pill if it has one, the map with
   its names, your photos), and the last frame is the poster.
5. Back on the end screen, switch **Course names** off and tap **Watch
   again** at once: it says "Getting your film ready…" for a moment, then
   plays the film with no course or club names and no names or dates on
   the map. Wait for **Save or share your video** again, save it: the
   video has no names either. Switch Course names back on.
6. Send it to yourself in **Messages** and in **WhatsApp**.
7. Post it as an **Instagram Story** from Instagram (Save, then post from
   Instagram).
8. Check that the big year on the first frame and the big numbers are in
   the film's own display face, in the film, the video and the poster.
   Since the "Daylight" release (PR #27, live since 2026-12-04) that is the **heavy, rounded Outfit face**, the same as
   "A year of golf, drawn." in the link preview picture
   (`og-recap-v2.png`), not the phone's own bold system font. Before it
   (the first release, live since 2026-12-03) it is the **thin,
   high-contrast serif** (not a heavy Georgia-looking face).
9. Lock the phone while it says "Getting your video ready" and unlock it:
   it starts again by itself.

If any step fails in a way you don't want golfers to see, run the kill
switch above (you keep the video as an admin) and tell the developer
which step.

### How to roll it back

**First choice: the kill switch** above, if the problem is the video.

To remove it completely (the app goes back to the lite film on its next
visit to `/recap`; nothing else changes):

```sql
drop function if exists public.get_year_wrap(integer, text);
drop function if exists public.dogleg_year_wrap_selftest();
delete from public.app_settings where key = 'year_wrap';
```

## Photo storage rules (December 2026)

Golfers' pictures live in Supabase Storage, in two public buckets:
`round-photos` (the photo on a round) and `profile-pictures`. Rules
(policies) on `storage.objects` decide who may upload, replace, list or
delete a file. Showing a picture by its web address needs no rule, because
both buckets are public.

**Status: applied on 2026-12-04** by the developer, the same day the holes
were found. The self-test passed (22 checks), `storage_policies_check.sql`
said PASS, and the upload limits below were set. A visitor's listing now
comes back empty, and photos still show by address. Still to do by hand:
the app check with the file counts, deleting the old unused files, and the
two settings to look at (all below).

**What was open (SECURITY-9).** On 2026-12-04, `round-photos` had three
rules for everyone: "Anyone can delete", "Anyone can upload" and "Public
Access". The public key ships inside the web app, so anyone with it, signed
in or not, could:
- delete any golfer's round photo;
- upload any file into the bucket, even under another golfer's file name,
  so a round could show someone else's picture;
- list every file name. Names hold golfers' account ids and upload times.
  A private round's photo would be on that list too (on 2026-12-04 no
  private round had a photo).

`profile-pictures` was already safe for changes (own folder only), but any
visitor and any signed-in golfer could list all its file names.

**What `storage_policies.sql` changes:**
- `round-photos`: the three open rules go. Four new rules
  (`dogleg_round_photos_insert_own`, `_select_own`, `_update_own` and
  `_delete_own`) let a signed-in golfer upload, see, replace and delete
  files whose first folder is their own account id (`<account id>/...`).
  Visitors get no rule. A file outside any folder matches no rule.
- `profile-pictures`: the two listing rules ("Allow authenticated viewing
  1skn4k9_0" and "Allow public viewing 1skn4k9_0") go. One new rule,
  `dogleg_profile_pictures_select_own`, lets a signed-in golfer see their
  own folder. Removing an old picture needs it. The upload, replace and
  delete rules don't change.

Why each rule is needed: the Storage server checks an upload with INSERT.
An upload over the same name (the app's retry after a lost reply) needs
INSERT, SELECT and UPDATE. A remove needs DELETE and SELECT; without SELECT
a remove does nothing, and no error is shown. A listing needs SELECT.

**What doesn't change:**
- The app. It only ever uploads to and removes from the signed-in golfer's
  own folder, so it needs no change.
- Pictures stay public by address. The feed, round pages, profile pictures,
  link previews and the share picture keep working. So a picture is still
  visible to anyone who has its exact address. The fix stops people from
  finding addresses by listing. Addresses someone listed before the fix
  still work.
- The file deletes or moves no file, and it doesn't change the bucket
  settings (the upload limits below are set in the dashboard).
- No app table or column changes, so you don't need to re-run
  `security_hardening.sql`.

One small difference: suppose a golfer's login quietly expired while they
post a round with a photo. Now the photo upload fails first, and the app
asks "try again / post without photo". "Post without photo" then fails
too, with the usual "couldn't save" message. Signing in again fixes both.
Before, the photo went up and then the round failed. Nothing is lost
either way.

### Running it

Run it any time, in any order with the other files. Go to Supabase
dashboard → SQL Editor → New query. Paste the whole `storage_policies.sql`
and press Run. It is safe to paste again.

Supabase may first warn that the query is destructive. That is the old
rules being removed and the self-test's made-up files. Confirm and run it.
No real photo is deleted.

Before it commits, a self-test reads all the rules and tries them on
made-up files of two made-up golfers. It acts as a visitor, as another
golfer and as the owner. Everything it does is undone, and no real file is
touched. The report's last line must be `photo storage rules | ok`, with
`self-test | ok (22 checks, ...)` above it.

Changing a rule needs the photo table to itself for a moment. Uploads and
photo views wait for well under a second. If the table stays busy for more
than 3 seconds, the file stops with "Photo storage was busy; run this file
again in a minute".

**Any red error means nothing changed.** The file is all-or-nothing. The
app works as before, and the holes are still open. Copy the error to the
developer, with the result of `storage_policies_check.sql`. Don't make the
rules by hand in Storage → Policies instead. The usual messages start with
`storage_policies.sql: nothing was changed.`:
- "The round-photos and profile-pictures buckets must both exist and be
  public": open Storage → the bucket → Edit bucket. Both should be Public.
- "There is a storage rule this file does not know", "The storage rule
  "…" is not the one this file expects to replace" or "The self-test
  failed: …": someone added or changed a storage rule after 2026-12-04.
  The file only vouches for the rules it knows, so it stops.

### How to check it worked

Paste `storage_policies_check.sql` and press Run. It only reads, and it
shows no golfer's data. The first line must be `RESULT | PASS`. Below it
are 8 `rule` lines, each saying "own folder only", and 2 `bucket` lines.
Each bucket line says "public" and how many files the bucket holds. A FAIL
lists each problem, for example "still there: anyone can delete round
photos".

Then check the app. A blocked remove shows no error in the app, so this
check uses the file counts:
1. Run the check file and note the number of files on the `round-photos`
   line.
2. In the app, post a test round with a photo. Date it more than 7 days
   ago, so your friends get no notification for it. Change that round's
   photo. Then delete the round. Change your profile picture.
3. Run the check file again and note the `profile-pictures` number.
   `round-photos` must show the same number as in step 1.
4. Change your profile picture once more and run the check file again.
   `profile-pictures` must show the same number as in step 3.

If a number went up, removing a photo is being blocked. Photos still show,
but tell the developer. If another golfer posted a photo at the same time,
a number can be one higher; then try once more.

### The same day, in the dashboard

These aren't part of the SQL file, but do them right after the check says
PASS:
- **Upload limits.** Any signed-in account may upload pictures into its own
  folder (that is how the app works). Limits keep those to small pictures.
  The app only uploads JPEG: round photos are about 1 MB, profile pictures
  are small. In Storage → `round-photos` → Edit bucket, restrict the file
  size to 5 MB and set the allowed MIME types to `image/jpeg, image/png,
  image/webp`. Do the same for `profile-pictures` with 1 MB. They apply to
  new uploads only. Afterwards the check's bucket lines read "size limit
  5 MB" and "size limit 1 MB", with those three types. To undo, put back
  10 MB and `image/jpeg, image/jpg, image/png, image/webp, image/heic` for
  `round-photos`, and 5 MB and `image/png, image/jpeg, image/jpg,
  image/gif, image/webp` for `profile-pictures`. (The developer's SQL for
  this is at the end of `storage_policies.sql`.) Done on 2026-12-04.
- **Old files nothing uses.** On 2026-12-04, 27 round photos and 1 profile
  picture were not used by any round or profile: old uploads, files at the
  top of a bucket, and one from a deleted account. They are still public
  by address, and the rules don't let anyone but the dashboard remove
  them. The Privacy Policy says a deleted round's photo is removed, so
  delete them in Storage. Ask the developer for the list (it isn't in the
  repo, because the file names contain account ids). Delete only the files
  on that list. One file at the top of `round-photos` is still a round's
  photo and must stay.
- **Two settings to look at.** In Authentication → Sign In / Providers,
  "Allow anonymous sign-ins" should be off (the app never uses it). In
  Storage, open the S3 settings: the list of S3 access keys should be
  empty. S3 access keys get past every rule, so delete any you don't use.

### Taking down a reported photo

Hiding a round or a golfer in the admin tools does not remove their photos:
those stay public by address. To take a photo down, hide the round in the
admin tools, then go to Storage → `round-photos` (or `profile-pictures`) →
the golfer's folder (named by their account id, shown in Authentication →
Users) → delete the file. Phones and the CDN may keep showing the photo for
up to an hour after that (`cacheControl` 3600).

### How to roll it back

Paste `storage_policies_rollback.sql` and press Run. It puts back the exact
8 rules of 2026-12-04, holes included, and removes the 5 new ones. Files
are not touched. Supabase may warn that the query is destructive; confirm
it. The last line is `photo storage rules (rolled back) | ok`. After that,
`storage_policies_check.sql` says FAIL, which is expected. Paste
`storage_policies.sql` again to fix it again.

### For developers

- A new upload path must stay inside `<userId>/` in its bucket. Any other
  path fails with 403 ("new row violates row-level security policy"). The
  rules check only the first folder: a name like `<userId>/a/b.jpg` is
  allowed, and Storage stores names as written. What a file may contain is
  set by the bucket's MIME type list, so keep SVG and HTML off it.
- The app can't list a bucket or remove another golfer's file. A remove
  that the rules block comes back as 200 with an empty list, not as an
  error, which is why the check above counts files.
- The app's retry after "already exists" uploads with `upsert: true`. With
  the own-folder UPDATE rule that now replaces the earlier file (before, it
  failed and the app kept the earlier upload). The address doesn't change,
  so phones and the CDN may show the earlier picture for up to an hour
  (`cacheControl` 3600).
- Both buckets have an own-folder UPDATE rule, and Postgres combines rules
  of one kind with OR. So a golfer can move a file between their own
  folders in the two buckets (Storage's move). That is harmless (they could
  upload it there anyway), but a move skips the destination bucket's size
  and type limits.
- Some paths skip these rules by design: the service role (Dashboard →
  Storage, the service key, every edge function's environment), S3 access
  keys, and a signed upload URL once it is made (anyone holding it can
  write to that one path until it expires). The app uses none of them.
- If photos of private rounds must ever be truly private, move them to a
  private bucket and serve them with signed URLs. Keep file names random
  even then: Storage's move and copy endpoints can tell whether a name
  exists before they check the rules.
- To list the files nothing uses (run it in the SQL editor; it only reads;
  the output contains account ids, so don't paste it into the repo):

  ```sql
  SELECT o.bucket_id, o.name, o.created_at
  FROM storage.objects o
  WHERE o.created_at < now() - interval '1 day'   -- skip a save in progress
    AND ((o.bucket_id = 'round-photos'
          AND NOT EXISTS (SELECT 1 FROM public.rounds r
                          WHERE split_part(split_part(r.photo_url, '/round-photos/', 2), '?', 1) = o.name))
      OR (o.bucket_id = 'profile-pictures'
          AND NOT EXISTS (SELECT 1 FROM public.profiles p
                          WHERE p.avatar_path = o.name
                             OR split_part(split_part(p.avatar_url, '/profile-pictures/', 2), '?', 1) = o.name)))
  ORDER BY 1, 2;
  ```
  On 2026-12-04 it listed 28 files (27 in `round-photos`, 1 in
  `profile-pictures`). A round hidden by an admin still counts as using its
  photo.
- Tests: `database/tests/test_storage_10_photo_policies.sql`. The storage
  stub is in `supabase_shim.sql` section 2b. Production's old rules are in
  `mock_schema.sql` section 9.

## Run order for the November 2026 hardening release

Run these **before** merging the matching app changes (the new app sends
`holes_declared` and uses `get_public_round`):

0. the read-only column check below
1. `stats_layer.sql`
2. `feed_algorithm.sql`
3. `security_hardening.sql`
4. optional: `repair_nine_hole_totals.sql`

Then merge the frontend.

`security_hardening.sql` refuses to start if step 1 is missing, and tells you
so. Before you start, it is wise to look at **Database → Backups** in the
dashboard and note the time.

### Step 0: check the column types (read-only, changes nothing)

The base tables were created in the dashboard, so git doesn't know the exact
type of a few `rounds` columns. The files handle every type below, but it is
worth one look before running anything. Paste this into a new query:

```sql
select column_name, data_type, udt_name
from information_schema.columns
where table_schema = 'public' and table_name = 'rounds'
  and column_name in ('scores_by_hole', 'course_pars', 'stats_by_hole',
                      'achievements', 'played_at')
order by column_name;
```

What each row may say (`data_type`, with `udt_name` in parentheses):

| Column | Fine | Stop if it says |
|---|---|---|
| `scores_by_hole`, `course_pars` | `ARRAY` (`_int4`, `_int2`, `_int8`, `_numeric` or `_text`), `jsonb`, `json` | `text`, `character varying`, anything else |
| `stats_by_hole`, `achievements` | `jsonb`, `json`, or no row at all (`stats_layer.sql` adds them) | `text`, `character varying`, anything else |
| `played_at` | `timestamp with time zone`, `timestamp without time zone`, `date` | `text`, `character varying`, anything else |

If every row is in the "Fine" column, carry on with step 1. If one is not,
**don't run the files yet**: send the query's output to a developer. A list
of scores stored as plain text, for example, would make the new score checks
refuse every hole-by-hole round. Nothing has changed at this point, so there
is nothing to undo.

## What `security_hardening.sql` does

1. **Nobody can make themselves an admin any more.** Until now any signed-in
   user could write *every* column of their own `profiles` row, including
   `is_admin` (which `is_admin()` trusts), `is_banned` and `handicap_index`.
   Now the app may write every profile column **except** `is_admin`,
   `is_banned`, `handicap_index`, `follower_count` and `following_count` (and
   `banned_at`, `banned_by`, `ban_reason` if those exist). The stats engine and
   the admin functions still can, because they run as the database owner.
   It also **keeps the stopgap trigger you installed on 2026-11-20**,
   `trg_dogleg_guard_profile_columns`, as a second lock: if a future
   `grant all ... to authenticated` (a common tutorial line, or a dashboard
   click) ever brings back the "write every column" right, a signed-in user
   still can't change `is_admin`, `is_banned` or `handicap_index`. The file
   re-creates it with exactly the definition you installed, so that changes
   nothing; it is there so git matches the live database.
2. **The server-computed round columns are server-only**: `holes_played`,
   `differential`, `dogleg_score`, `strokes_vs_usual`, `achievements`,
   `short_code`, and `is_deleted` (also `comments.is_deleted`), so nobody can
   forge stats or un-hide something a moderator hid. Every other round column,
   including `id` and `holes_declared`, stays writable.
3. **Only your own rows, and banned users can't post.** For rounds, reactions,
   comments and follows the database now insists that you write as yourself
   and that you are not banned, whatever other policies exist. Deleting your
   own things still works when banned. Also: your profile row only.
4. **Privacy.** Other people's private rounds and rounds by banned users are
   hidden everywhere (table reads, the feed, share links). You always see your
   own.
5. **Notifications** can no longer be edited through the API (the app never
   did; a leftover policy allowed it).
6. **`get_public_round(code)`**: the one function signed-out visitors use to
   open a shared round link. It returns only a public round.
7. The internal `dogleg_*` stats helpers can no longer be called from the app.
8. **Clean-up, first run only** (while the hole is still open): every admin
   flag except yours (the account with `markgreenfield1@gmail.com`) is
   removed, and any handicap index that doesn't match the golfer's rounds is
   recomputed. If you had made someone else an admin on purpose, add them back
   afterwards (see [Admin rights](#admin-rights)). Later re-runs leave admins
   alone.
9. **Phone numbers, every run.** For accounts created by phone, the old app
   copied the number into `profiles.phone`, and every signed-in user can read
   every profile row, so anyone could read it. The file empties that copy
   (`update public.profiles set phone = null where phone is not null`). The
   numbers stay in **Authentication → Users**, which is what sign-in uses;
   nothing in the app reads the copy. It runs on every run because the live
   app can still copy a number in until the new app is deployed: re-running
   the file afterwards clears any such copy too. The column itself stays, and
   the app may still write it, because the live app sends a `phone` value
   (almost always empty) when it creates a profile.

When it finishes, the SQL editor shows a small report table: which columns are
now server-only, which accounts lost the admin flag, which handicap indexes
were recomputed, how many phone numbers were removed from profiles, and
"self-check passed".

## How to check it worked

Paste each of these into a new query. All are read-only.

```sql
-- 1. Must return 0 rows: no app role may write a protected column
select r as role, c as column_name, p as privilege
from unnest(array['anon','authenticated']) r,
     unnest(array['is_admin','is_banned','handicap_index']) c,
     unnest(array['INSERT','UPDATE']) p
where has_column_privilege(r, 'public.profiles', c, p);

-- 2. Must be false (this was true before the fix)
select has_column_privilege('authenticated', 'public.profiles', 'is_admin', 'UPDATE');

-- 3. Must be true: the app can still edit profiles and post rounds
select has_column_privilege('authenticated', 'public.profiles', 'username', 'UPDATE')
   and has_column_privilege('authenticated', 'public.rounds', 'holes_declared', 'INSERT');

-- 4. Who is an admin? Should be only you (plus anyone you re-added)
select id, username from public.profiles where is_admin;

-- 5. The new guard policies (expect 15 rows)
select tablename, policyname, cmd from pg_policies
where schemaname = 'public' and policyname like 'dogleg\_guard\_%' order by tablename, cmd;

-- 6. A share link works for a public round (paste a real short code)
select public.get_public_round('PASTE_A_CODE') -> 'round' ->> 'id';

-- 7. The second lock is in place: one row, tgenabled = 'O'
select tgname, tgenabled from pg_trigger
where tgrelid = 'public.profiles'::regclass and tgname = 'trg_dogleg_guard_profile_columns';

-- 8. Must be 0: no phone numbers left in profiles. (An error saying column
--    "phone" does not exist is fine too: then there was nothing to clear.)
select count(*) from public.profiles where phone is not null;
```

Then try the app with a normal (non-admin) account: sign up a new account,
edit your profile and photo, post a round, react, comment, follow and unfollow,
delete a comment, delete a round, open notifications, and open a share link
while signed out. All of it should work exactly as before.

## If something goes wrong

### It stops with "Run database/stats_layer.sql first"
Nothing was changed. Run `stats_layer.sql`, then `feed_algorithm.sql`, then
this file again.

### If security_hardening.sql stops with PREFLIGHT FAILED
Nothing was changed. The message lists database functions that write one of
the newly server-only columns but run with the *caller's* rights (they are not
`SECURITY DEFINER`). After the lockdown they would fail with "permission
denied", so the file stops first. These functions exist only in production,
not in git. For each one listed, pick one:

- **It is a trigger function** (no arguments, and
  `select prorettype::regtype from pg_proc where proname = 'the_function_name';`
  says `trigger`; for example `update_follow_counts()`, which keeps follower
  counts): the app can't call those directly, so it is safe to make it run as
  the owner. Run this, then `security_hardening.sql` again:
  ```sql
  alter function public.the_function_name() security definer set search_path = public;
  ```
- **It is called from the app and already checks who is calling** (it uses
  `auth.uid()` or `is_admin()`): make it run as the owner, then run
  `security_hardening.sql` again:
  ```sql
  alter function public.the_function_name(argument types from the message)
    security definer set search_path = public;
  ```
  Only do this if the function checks who is calling: a `security definer`
  function that doesn't check can be used by anyone to do what it does.
  When unsure, paste the function's code (`select pg_get_functiondef('public.the_function_name'::regproc);`)
  to a developer first.
- **It is old and unused**: `drop function public.the_function_name(argument types);`
- **Only you (SQL editor) or a server with the service key ever runs it**: it
  will keep working (those bypass these grants). Tell the file to ignore it by
  adding this line at the very top of the query, then run again:
  ```sql
  set dogleg.preflight_ignore = 'the_function_name';   -- comma-separate several
  ```

### It stops with "self-check failed"
Nothing was changed. The message says which privilege could not be removed or
granted. This usually means some grant was made by a role other than
`postgres`. Send the message to a developer.

### Something in the app stops working afterwards
Look at the browser console for the error.

- **"permission denied for column X"**: the app writes a column this file
  didn't expect. If X is *not* one of the protected columns, re-run
  `security_hardening.sql` (it re-grants every unprotected column), or
  `grant insert (X), update (X) on public.<table> to authenticated;`.
- **"new row violates row-level security policy"**: the app wrote a row
  that isn't the user's own, or the user is banned. See the rollback list
  below for the policy involved.

## The rule for new columns

`profiles`, `rounds` and `comments` no longer use "the app may write every
column". When a new column is added to one of them and the app must write it,
either **re-run `security_hardening.sql`** (it recomputes the list), or run:

```sql
grant insert (new_column), update (new_column) on public.<table> to authenticated;
```

Otherwise the app gets **"permission denied for column new_column"**. (A new
column the app must *not* write needs nothing: it is server-only by default.
If it must be server-only forever, add it to the list at the top of
`security_hardening.sql` so a re-run keeps it that way.)

Similarly, a new `dogleg_*` function becomes callable from the app until
`security_hardening.sql` is re-run.

## Admin rights

```sql
-- give someone admin rights (or restore yours)
update public.profiles set is_admin = true where username = 'their_username';
-- take them away
update public.profiles set is_admin = false where username = 'their_username';
```

Only the SQL editor (or another admin function) can do this now.

## Bans

`toggle_user_ban_admin` (the admin dashboard) or, in the SQL editor,
`update public.profiles set is_banned = true where username = '...';`

A banned user can still sign in and delete their own things, but can't post
rounds, reactions, comments or follows, and their rounds disappear for
everyone else (feed, profile, course page, share links). Their comments still
show inside the signed-in app's feed and round pages (only the public share
page hides them); use "Delete All Content" for those. To stop them signing in
at all, also ban them in **Authentication → Users**.

## How to roll back each part

Only roll back the part that causes a problem, and tell a developer: each
rollback below re-opens the hole that part closed. Paste into the SQL editor.

```sql
-- PART 1, profiles. Prefer granting the one column the app needs (see
-- "Something in the app stops working"). While the second lock
-- (trg_dogleg_guard_profile_columns) exists, this does NOT re-open
-- is_admin / is_banned / handicap_index: the trigger still refuses them.
-- It does let the app write follower_count / following_count (and ban
-- details) again.
grant insert, update on public.profiles to authenticated;
-- A FULL rollback of the profiles lockdown would also drop the second lock.
-- That RE-OPENS "make yourself admin". Only on a developer's advice:
--   drop trigger trg_dogleg_guard_profile_columns on public.profiles;
-- PART 1, rounds / comments
grant insert, update on public.rounds to authenticated;
grant insert, update on public.comments to authenticated;

-- PART 3 + 4: one guard policy (names from check 5 above), e.g.
drop policy dogleg_guard_comments_insert on public.comments;
-- ...or all of them at once
do $$ declare p record; begin
  for p in select tablename, policyname from pg_policies
           where schemaname = 'public' and policyname like 'dogleg\_guard\_%' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- PART 5, notifications
grant update on public.notifications to authenticated;
create policy "Users can update own notifications" on public.notifications
  for update using (auth.uid() = user_id);

-- PART 6, the share-link function (signed-out share links then show "not available")
drop function public.get_public_round(text);

-- PART 7, if the app ever needs one internal function back (it shouldn't)
grant execute on function public.dogleg_example(uuid) to authenticated;
```

PART 8 (the clean-up) can't be undone automatically: the report lists who
lost the admin flag (re-add them as above), and recomputed handicap indexes
are the correct values anyway. PART 8b (phone numbers) needs no undo: the
numbers are still in **Authentication → Users**.

`feed_algorithm.sql`: the previous version is in git history
(`git log -p database/feed_algorithm.sql`); paste the old function to undo the
privacy filter.

## Still to check by hand in production

These live only in production, so the files here could not cover them:

- **`get_my_rounds_with_everything`** (the My Rounds tab, SECURITY-10). Check:
  ```sql
  select prosecdef, pg_get_functiondef(oid) from pg_proc where proname = 'get_my_rounds_with_everything';
  ```
  If `prosecdef` is **true**, it skips the privacy policy, and anyone could call
  it with someone else's user id to get their private and hidden rounds.
  Either make it use `auth.uid()` instead of its `user_id_param`, or remove
  `security definer` (`alter function ... security invoker;`). If it is
  false, it is covered by the new policies.
- **The admin analytics RPCs** (`get_dashboard_overview`, `get_top_rounds`,
  `update_user_segments`, ...; ADMIN-2): check that each starts with an
  `is_admin()` check.
- **Storage bucket policies** (`round-photos`, `profile-pictures`;
  SECURITY-9): fixed by `storage_policies.sql`, applied on 2026-12-04
  (`storage_policies_check.sql` said PASS, upload limits set). Still to
  do: the app check with the file counts, the old files and the two
  settings. See
  [Photo storage rules](#photo-storage-rules-december-2026).

Putting the real schema in git (next section) makes all of this reviewable.

## Put the real production schema in git

Today the base tables, policies, grants and about 19 RPCs exist only in
production, so nobody can review them and the test database has to guess.
Capture them in git. This needs your database password, so **run it on your
own computer**, never paste the password into a chat, and never commit it.

Find your project's **Reference ID** under **Project Settings → General**, and
the database password you chose when creating the project (reset it under
**Project Settings → Database** if you don't have it).

**Option A: Supabase CLI** (needs Node.js and Docker Desktop running):

```bash
cd dogleg
npx supabase login                               # opens the browser once
npx supabase init                                # only the first time; creates supabase/
npx supabase link --project-ref YOUR_PROJECT_REF # asks for the database password
npx supabase db pull                             # writes supabase/migrations/<time>_remote_schema.sql
git add supabase && git commit -m "Production schema snapshot"
```

**Option B: pg_dump** (needs the PostgreSQL client tools, version 17 or newer:
`brew install postgresql@17` on a Mac). Copy the **Session pooler** connection
string from the dashboard's **Connect** button and put your password in it:

```bash
cd dogleg
export DB_URL='postgresql://postgres.YOUR_PROJECT_REF:YOUR_PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres'
mkdir -p database/schema
pg_dump "$DB_URL" --schema-only --schema=public --no-owner \
  > database/schema/production_public.sql          # tables, policies, grants, functions
psql "$DB_URL" -c "select * from pg_policies where schemaname = 'storage'" \
  > database/schema/production_storage_policies.txt  # the photo bucket rules
unset DB_URL
git add database/schema && git commit -m "Production schema snapshot"
```

Re-take the snapshot after each change you make in the dashboard. Better
still, make SQL files in this folder the only way the database changes.
