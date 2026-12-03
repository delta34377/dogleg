-- ============================================================================
-- Dogleg — "Your friend posted their first round" (2026-12, growth loop 2)
-- ============================================================================
-- WHAT THIS ADDS (the plan is docs/growth_plan.md section 2, loop 2)
--   When a golfer who joined through someone's invite link, a round they
--   shared (?via=) or a claim link they sent (public.referrals: invitee ->
--   inviter) posts their first round, the
--   golfer who brought them hears once, so they can welcome them:
--     "jake posted their first round at Rancho Park Golf Course. You
--      brought them to Dogleg, so give them a welcome 👋"
--   A new kind of notification, 'invite_first_round'. Tapping it opens the
--   round. The rules:
--   * Once per invitee, ever. A small record (public.invite_first_round_notes,
--     ids only, nobody can read it from the app) remembers that it was
--     decided, so deleting and re-posting a first round never sends it again.
--   * At most 5 a day for one golfer (the 6th invitee's first round that
--     day is never told, not even later).
--   * Never for a private or hidden round, or a round entered after the
--     fact (played more than 7 days before it was posted: "Add your recent
--     rounds" saves those, and they don't use the note up). A private first
--     round uses it up quietly. Never if either golfer is banned.
--   * "First round" means the golfer has no other round that isn't hidden
--     and wasn't entered after the fact (the same rule as the first-round
--     welcome in social_growth.sql). Rounds entered after the fact are only
--     set aside in the golfer's first 30 days (the welcome's window); after
--     that, any other round that isn't hidden means it isn't their first.
--   * Each golfer can switch it off: Profile -> Notifications -> "Invited
--     friends' first rounds" (the switch claim_links.sql enforces for every
--     kind). A note that was switched off is never sent later.
--   * One note about the round, not two: if the golfer who brought them
--     already got a note from jake about that round (for example "jake
--     posted their first round on Dogleg", which social_growth.sql sends to
--     some of jake's followers), this one isn't sent. And if jake then tags
--     them on that round ("jake played with you", "jake logged their score
--     from your round"), that partner note is sent as usual and takes this
--     one back (and if jake takes them off again, neither note is left).
--   * Like the other round notes, it disappears for its reader while the
--     round is hidden or private, or the invitee is banned, and comes back
--     after.
--   Nothing changes for posting: a problem here is logged as a warning and
--   the round posts as always.
--
-- HOW TO RUN (details, checks and rollback: database/README.md, section
-- "First-round notes (December 2026)")
--   Run it only AFTER the app is merged and live (with its Privacy Policy,
--   which describes this note and its record, and the Profile switch for
--   it): this file is what starts the notes. Its checks can't tell whether
--   the app is merged, so that's up to you.
--   Run it LAST, after the latest claim_links.sql (which now knows the new
--   kind, so it can be switched off). It checks and stops, changing nothing,
--   with "Paste the latest claim_links.sql first" if that isn't in.
--   Supabase dashboard -> SQL Editor -> New query -> paste this ENTIRE file
--   -> Run. One transaction: if anything fails, NOTHING changes. Safe to
--   re-run. It ends with a small report whose last line is
--   "first round notes | ok".
--   You do NOT need to re-run security_hardening.sql or handicap_page.sql
--   afterwards: this file adds no columns to profiles/rounds/comments and
--   locks its own internal functions.
--
-- KILL SWITCH (no new first-round notes from then on; nothing is deleted,
-- and first rounds posted while it is off are not told later)
--   update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'first_round_notes';
--   ('true' turns it back on.) Re-running this file never changes it.
--
-- ROLLBACK: database/README.md, "First-round notes (December 2026)".
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_first_round_report;
CREATE TEMP TABLE dogleg_first_round_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place, in their December 2026 versions
DO $prereq$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NULL
     OR to_regprocedure('public.dogleg_is_banned(uuid)') IS NULL THEN
    RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. Run database/security_hardening.sql first, then this file again.';
  END IF;
  IF to_regclass('public.referrals') IS NULL
     OR to_regprocedure('public.dogleg_round_backdated(date, timestamptz)') IS NULL
     OR to_regprocedure('public.dogleg_round_place(text, text)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
                    WHERE p.oid = to_regprocedure('public.dogleg_notify(uuid, text, uuid, text, uuid, uuid)')
                      AND p.prorettype = 'boolean'::regtype)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
                    WHERE t.tgrelid = 'public.rounds'::regclass
                      AND t.tgname = 'trg_dogleg_round_social'
                      AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. Paste the latest social_growth.sql first, then this file again.';
  END IF;
  -- claim_links.sql's latest version knows the new kind, so golfers can
  -- switch it off (its check before every notification does the rest)
  IF to_regclass('public.notification_prefs') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
                    WHERE t.tgrelid = 'public.notifications'::regclass
                      AND t.tgname = 'trg_dogleg_notification_prefs'
                      AND NOT t.tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
                    WHERE c.conrelid = to_regclass('public.notification_prefs')
                      AND c.conname = 'notification_prefs_type_check'
                      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''invite_first_round''%')
     OR to_regprocedure('public.set_notification_pref(text, boolean)') IS NULL
     OR pg_catalog.pg_get_functiondef(to_regprocedure('public.set_notification_pref(text, boolean)'))
          NOT LIKE '%''invite_first_round''%' THEN
    RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. Paste the latest claim_links.sql first, then this file again.';
  END IF;
END $prereq$;


-- ============================================================================
-- LOCK ORDER (the first run only)
--   A round being posted locks rounds first and then, in its triggers,
--   notifications (and profiles). This file needs a lock on rounds to add
--   its trigger (PART 4) and locks on notifications (PARTS 1, 5 and 6). It
--   takes the rounds lock first, before anything else, so it never holds
--   notifications while it waits for a round that is being posted (the two
--   would deadlock and one of them would be stopped, maybe that golfer's
--   notes). Only while the trigger is missing: a re-run doesn't lock rounds.
--   New rounds wait for this file to finish (a second or two). If rounds is
--   busy for more than 3 seconds, the whole file stops, changing nothing.
-- ============================================================================

DO $lock_order$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
                 WHERE tgrelid = 'public.rounds'::regclass
                   AND tgname = 'trg_dogleg_round_social_invite'
                   AND NOT tgisinternal) THEN
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      -- The lock CREATE TRIGGER takes; kept until the file commits
      LOCK TABLE public.rounds IN SHARE ROW EXCLUSIVE MODE;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The rounds table was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
  END IF;
END $lock_order$;


-- ============================================================================
-- PART 1 — The notification type check
--   If production's notifications table has a CHECK on "type" (the one
--   social_growth.sql keeps, dogleg_notifications_type_check, or an older
--   one), it is replaced with one that also allows 'invite_first_round'.
--   The same detection and list as social_growth.sql PART 0, whose list now
--   has the new kind too, so pasting that file again keeps it allowed.
--   When the check already allows it (a re-run), the table isn't touched.
--   NOT VALID: rows already there are not re-checked. If the table is busy
--   for more than 3 seconds, the whole file stops, changing nothing.
-- ============================================================================

DO $types$
DECLARE
  c record;
  dropped text[] := ARRAY[]::text[];
  known_types text := $t$('reaction', 'comment', 'follow', 'invite_joined', 'welcome',
    'friend_round', 'milestone', 'mention', 'reply', 'partner_tag', 'leaderboard', 'invite_first_round')$t$;
  v_old_timeout text := current_setting('lock_timeout');
  v_result text;
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  BEGIN
    FOR c IN
      SELECT con.conname
      FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = 'public.notifications'::regclass
        AND con.contype = 'c'
        AND con.conname <> 'dogleg_notifications_type_check'
        AND pg_catalog.pg_get_constraintdef(con.oid) ~* '\mtype\M'
    LOOP
      EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c.conname);
      dropped := dropped || c.conname::text;
    END LOOP;

    IF cardinality(dropped) > 0 THEN
      ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS dogleg_notifications_type_check;
      EXECUTE 'ALTER TABLE public.notifications ADD CONSTRAINT dogleg_notifications_type_check CHECK (type IN '
              || known_types || ') NOT VALID';
      v_result := 'widened the old check (' || array_to_string(dropped, ', ') || ')';
    ELSIF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                  WHERE conrelid = 'public.notifications'::regclass
                    AND conname = 'dogleg_notifications_type_check'
                    AND pg_catalog.pg_get_constraintdef(oid) LIKE '%''invite_first_round''%') THEN
      -- Nothing to do, so no lock on notifications
      v_result := 'ok (already allows it)';
    ELSIF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                  WHERE conrelid = 'public.notifications'::regclass
                    AND conname = 'dogleg_notifications_type_check') THEN
      ALTER TABLE public.notifications DROP CONSTRAINT dogleg_notifications_type_check;
      EXECUTE 'ALTER TABLE public.notifications ADD CONSTRAINT dogleg_notifications_type_check CHECK (type IN '
              || known_types || ') NOT VALID';
      v_result := 'ok (list refreshed)';
    ELSE
      v_result := 'ok (no restriction on type)';
    END IF;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The notifications table was busy; run this file again in a minute.';
  END;
  PERFORM set_config('lock_timeout', v_old_timeout, true);
  INSERT INTO dogleg_first_round_report (item, result) VALUES ('notification types', v_result);
END $types$;


-- ============================================================================
-- PART 2 — The switch (app_settings 'first_round_notes')
--   Written once, by the first run. Re-runs never touch it, so a switched-off
--   note stays off.
-- ============================================================================

INSERT INTO public.app_settings (key, value)
VALUES ('first_round_notes', '{"enabled": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- The kill switch. On unless app_settings says enabled is a clear "false"
-- (a missing row, or a typo, leaves it on), the same rule as the claims
-- switch (dogleg_claims_on).
CREATE OR REPLACE FUNCTION public.dogleg_first_round_notes_on()
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT NOT coalesce((SELECT lower(btrim(s.value ->> 'enabled')) IN ('false', 'f', '0', 'no', 'off')
                       FROM public.app_settings s WHERE s.key = 'first_round_notes'), false)
$$;

INSERT INTO dogleg_first_round_report (item, result)
SELECT 'first round switch',
       CASE WHEN public.dogleg_first_round_notes_on() THEN 'on' ELSE 'OFF (app_settings first_round_notes)' END;


-- ============================================================================
-- PART 3 — The record: one row per invitee, once it was decided
--   invitee_id  the golfer who was brought in (one row each, ever)
--   inviter_id  the golfer who brought them
--   round_id    the round it was decided on (no link to rounds on purpose:
--               the row must stay when that round is deleted, or a
--               re-posted "first round" would be told again)
--   outcome     sent          the note was written
--               already_told  they already had a note about that round
--                             (they follow the invitee and got "posted their
--                             first round on Dogleg", for example)
--               capped        the 6th or later in 24 hours for that inviter
--               muted         switched off (or Mute all) when it was due
--               not_first     the invitee had posted a fresh round before:
--                             before this file was pasted, while the switch
--                             was off, or before the invite was recorded;
--                             or, more than 30 days after joining, had
--                             posted any round (even one entered after the
--                             fact). (So at launch, every invitee who has
--                             already posted gets this row at their next
--                             fresh round, with that round's id.)
--               private       the first round was private
--               banned        either golfer was banned, or the invitee had
--                             no username
--   Ids only: no names, no messages. Nobody can read it from the app (no
--   grants, row level security on); the founder can count outcomes in the
--   SQL editor (README). Rows go when either golfer's account is deleted.
-- ============================================================================

DO $ledger$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
  v_had boolean := to_regclass('public.invite_first_round_notes') IS NOT NULL;
BEGIN
  IF NOT v_had THEN
    -- It points at profiles, which briefly holds up profile changes while
    -- it is created (the first run only)
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      CREATE TABLE IF NOT EXISTS public.invite_first_round_notes (
        invitee_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
        inviter_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
        round_id   uuid,
        outcome    text NOT NULL CONSTRAINT invite_first_round_notes_outcome_check
                   CHECK (outcome IN ('sent', 'already_told', 'capped', 'muted', 'not_first', 'private', 'banned')),
        created_at timestamptz NOT NULL DEFAULT now()
      );
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The profiles table was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
  END IF;
  INSERT INTO dogleg_first_round_report (item, result)
  VALUES ('first round ledger', CASE WHEN v_had THEN 'ok (already there)' ELSE 'added public.invite_first_round_notes' END);
END $ledger$;

-- The index for the 5-a-day count, and row level security. Each only when
-- missing: CREATE INDEX IF NOT EXISTS and ENABLE ROW LEVEL SECURITY lock the
-- record table even when there is nothing to do (until the file commits),
-- and a round posted by an invited golfer reads that table, so a re-run
-- leaves it alone. (REVOKE takes no lock on the table.)
DO $ledger_setup$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF to_regclass('public.invite_first_round_notes_sent_idx') IS NULL
     OR NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c
             WHERE c.oid = 'public.invite_first_round_notes'::regclass) THEN
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      IF to_regclass('public.invite_first_round_notes_sent_idx') IS NULL THEN
        CREATE INDEX IF NOT EXISTS invite_first_round_notes_sent_idx
          ON public.invite_first_round_notes (inviter_id, created_at DESC) WHERE outcome = 'sent';
      END IF;
      IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c
              WHERE c.oid = 'public.invite_first_round_notes'::regclass) THEN
        ALTER TABLE public.invite_first_round_notes ENABLE ROW LEVEL SECURITY;
      END IF;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The first-round record was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
  END IF;
END $ledger_setup$;

REVOKE ALL ON public.invite_first_round_notes FROM PUBLIC, anon, authenticated;


-- ============================================================================
-- PART 4 — The note
--   A trigger after every new round. Almost every round stops at the first
--   step (one lookup: was this golfer brought in by someone?). It runs right
--   after social_growth.sql's round trigger (same-event triggers run in name
--   order: trg_dogleg_round_social, then trg_dogleg_round_social_invite), so
--   the "posted their first round on Dogleg" or "posted a round" notes about
--   this round are already written when it checks for them.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_invite_first_round_note()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inviter uuid;
  rnd public.rounds;
  invitee public.profiles;
  v_outcome text;
  v_place text;
  v_msg text;
  v_added int;
BEGIN
  BEGIN
    -- 1. Brought in by someone?
    SELECT r.inviter_id INTO v_inviter FROM public.referrals r WHERE r.invitee_id = NEW.user_id;
    IF v_inviter IS NULL THEN
      RETURN NULL;
    END IF;

    -- 2. Switched off: nothing is recorded; the invitee's next round counts
    --    as not_first unless this one is deleted
    IF NOT public.dogleg_first_round_notes_on() THEN
      RETURN NULL;
    END IF;

    -- 3. Once per invitee, ever
    IF EXISTS (SELECT 1 FROM public.invite_first_round_notes l WHERE l.invitee_id = NEW.user_id) THEN
      RETURN NULL;
    END IF;

    -- 4. Read the round back (as social_growth.sql's trigger does). A hidden
    --    round, or one entered after the fact, decides nothing: a later
    --    fresh round can still be their first.
    SELECT * INTO rnd FROM public.rounds WHERE id = NEW.id;
    IF NOT FOUND
       OR coalesce(rnd.is_deleted, false)
       OR rnd.played_at IS NULL
       OR coalesce(public.dogleg_round_backdated(rnd.played_at::date, now()), true) THEN
      RETURN NULL;
    END IF;

    -- 5. What happens with it. Not their first round if they have another
    --    visible round: one they posted fresh, or, after their first 30
    --    days, any round at all. In the first 30 days, rounds entered after
    --    the fact ("Add your recent rounds") reached nobody, so the first
    --    fresh round is still their first (as social_growth.sql's
    --    first-round welcome); after that, someone who has been logging
    --    rounds late for months hasn't just posted their first round.
    SELECT * INTO invitee FROM public.profiles WHERE id = rnd.user_id;
    IF EXISTS (SELECT 1 FROM public.rounds o
               WHERE o.user_id = rnd.user_id
                 AND o.id <> rnd.id
                 AND NOT coalesce(o.is_deleted, false)
                 AND (NOT coalesce(public.dogleg_round_backdated(o.played_at::date, o.created_at), false)
                      OR rnd.created_at > (SELECT u.created_at FROM auth.users u WHERE u.id = rnd.user_id)
                                          + interval '30 days')) THEN
      v_outcome := 'not_first';
    ELSIF coalesce(rnd.is_private, false) THEN
      v_outcome := 'private';
    ELSIF public.dogleg_is_banned(rnd.user_id)
          OR public.dogleg_is_banned(v_inviter)
          OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_inviter)
          OR btrim(coalesce(invitee.username, '')) = '' THEN
      v_outcome := 'banned';
    ELSIF EXISTS (SELECT 1 FROM public.notifications n
                  WHERE n.user_id = v_inviter
                    AND n.actor_id = rnd.user_id
                    AND n.round_id = rnd.id
                    AND n.type IN ('friend_round', 'milestone', 'partner_tag')) THEN
      -- They already heard about this round: one note, not two
      v_outcome := 'already_told';
    ELSE
      -- At most 5 a day per inviter. One invitee's round at a time per
      -- inviter, so two first rounds posted at the same moment can't both
      -- squeeze in as the 5th.
      PERFORM pg_advisory_xact_lock(hashtextextended('dogleg_first_round:' || v_inviter::text, 0));
      IF (SELECT count(*) FROM public.invite_first_round_notes l
          WHERE l.inviter_id = v_inviter
            AND l.outcome = 'sent'
            AND l.created_at > now() - interval '24 hours') >= 5 THEN
        v_outcome := 'capped';
      ELSE
        v_outcome := 'sent';
      END IF;
    END IF;

    -- 6. Record it (a simultaneous round of the same golfer may have won)
    INSERT INTO public.invite_first_round_notes (invitee_id, inviter_id, round_id, outcome)
    VALUES (rnd.user_id, v_inviter, rnd.id, v_outcome)
    ON CONFLICT (invitee_id) DO NOTHING;
    GET DIAGNOSTICS v_added = ROW_COUNT;
    IF v_added = 0 OR v_outcome <> 'sent' THEN
      RETURN NULL;
    END IF;

    -- 7. The note. Starts with the username (the bell shows it in bold).
    --    No score, no date, nobody else named.
    v_place := public.dogleg_round_place(rnd.club_name, rnd.course_name);
    v_msg := invitee.username || ' posted their first round' || coalesce(' at ' || v_place, '')
             || '. You brought them to Dogleg, so give them a welcome 👋';
    IF NOT public.dogleg_notify(v_inviter, 'invite_first_round', rnd.user_id, v_msg, rnd.id) THEN
      -- Switched off (or Mute all), or the note couldn't be written: it is
      -- never sent later
      UPDATE public.invite_first_round_notes SET outcome = 'muted' WHERE invitee_id = rnd.user_id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A problem here must never stop a round posting
    RAISE WARNING 'dogleg_invite_first_round_note: round % skipped: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

-- Added only if missing: adding it briefly holds up new rounds, so a re-run
-- doesn't touch the table at all
DO $trigger$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
             WHERE tgrelid = 'public.rounds'::regclass
               AND tgname = 'trg_dogleg_round_social_invite'
               AND NOT tgisinternal) THEN
    INSERT INTO dogleg_first_round_report (item, result) VALUES ('first round trigger', 'ok (already on)');
  ELSE
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      -- The name must sort after trg_dogleg_round_social (see above)
      CREATE TRIGGER trg_dogleg_round_social_invite
        AFTER INSERT ON public.rounds
        FOR EACH ROW EXECUTE FUNCTION public.dogleg_invite_first_round_note();
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The rounds table was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
    INSERT INTO dogleg_first_round_report (item, result) VALUES ('first round trigger', 'on (added)');
  END IF;
END $trigger$;


-- ============================================================================
-- PART 5 — A partner note about the same round takes it back
--   When the invitee tags the golfer who brought them on that round
--   ("jake played with you at ...", from the post-round screen or Add
--   Round), or logs their score from that golfer's round ("jake logged
--   their score from your round: 91", the claim flow), that note says more,
--   so the first-round note about the round goes. Only for a partner note
--   that was really written: a golfer who switched off "Playing partners"
--   keeps the first-round note. The record stays "sent". If jake later takes
--   them off the round, that partner note goes and the first-round note does
--   not come back (the same as the claim flow's "logged their score").
--   The trigger is added only if missing (a re-run doesn't touch the
--   notifications table), so a later change to its WHEN needs a DROP
--   TRIGGER first; the function itself is replaced on every run.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_invite_note_take_back()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.notifications
  WHERE user_id = NEW.user_id
    AND actor_id = NEW.actor_id
    AND round_id = NEW.round_id
    AND type = 'invite_first_round';
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Never blocks the partner note (or the tag) it runs for
  RAISE WARNING 'dogleg_invite_note_take_back: skipped: %', SQLERRM;
  RETURN NULL;
END;
$$;

DO $take_back$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
             WHERE tgrelid = 'public.notifications'::regclass
               AND tgname = 'trg_dogleg_invite_note_take_back'
               AND NOT tgisinternal) THEN
    INSERT INTO dogleg_first_round_report (item, result) VALUES ('partner notes take it back', 'ok (already on)');
  ELSE
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      CREATE TRIGGER trg_dogleg_invite_note_take_back
        AFTER INSERT ON public.notifications
        FOR EACH ROW
        WHEN (NEW.type = 'partner_tag' AND NEW.round_id IS NOT NULL)
        EXECUTE FUNCTION public.dogleg_invite_note_take_back();
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The notifications table was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
    INSERT INTO dogleg_first_round_report (item, result) VALUES ('partner notes take it back', 'on (added)');
  END IF;
END $take_back$;


-- ============================================================================
-- PART 6 — Hidden with its round
--   Like the other notes about a round (social_growth.sql), a first-round
--   note disappears for its reader while the round is hidden or private, or
--   the invitee (who posted it) is banned, and comes back after. A
--   RESTRICTIVE policy can only hide rows; other kinds are not affected.
--   Added only if missing (a re-run doesn't touch the notifications table),
--   so a later change to its rule needs a DROP POLICY first.
-- ============================================================================

DO $visible$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies
                 WHERE schemaname = 'public'
                   AND tablename = 'notifications'
                   AND policyname = 'dogleg_invite_notifications_visible') THEN
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      CREATE POLICY dogleg_invite_notifications_visible ON public.notifications
        AS RESTRICTIVE FOR SELECT TO anon, authenticated
        USING (
          coalesce(type, '') <> 'invite_first_round'
          OR (
            NOT public.dogleg_is_banned(actor_id)
            AND (round_id IS NULL OR EXISTS (
                  SELECT 1 FROM public.rounds r
                  WHERE r.id = notifications.round_id
                    AND NOT coalesce(r.is_deleted, false)
                    AND NOT coalesce(r.is_private, false)
                    AND NOT public.dogleg_is_banned(r.user_id)))
          ));
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE EXCEPTION 'first_round_notes.sql: nothing was changed. The notifications table was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
  END IF;
  INSERT INTO dogleg_first_round_report (item, result) VALUES ('hidden with its round', 'ok');
END $visible$;


-- ============================================================================
-- PART 7 — Who may call what
--   Nobody but the database owner: the triggers call these as the owner.
--   No new function for the app. (Supabase lets everyone run a new
--   function unless told otherwise, so each is set here.)
-- ============================================================================

REVOKE ALL ON FUNCTION public.dogleg_first_round_notes_on() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dogleg_invite_first_round_note() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dogleg_invite_note_take_back() FROM PUBLIC, anon, authenticated;

INSERT INTO dogleg_first_round_report (item, result) VALUES ('first round notes', 'ok');

COMMIT;

SELECT item, result FROM dogleg_first_round_report ORDER BY n;
