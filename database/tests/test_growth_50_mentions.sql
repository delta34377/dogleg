-- ============================================================================
-- test_growth_50_mentions.sql — @mentions and replies in comments
-- (social_growth.sql part 5)
-- ============================================================================
-- * 'mention': "@name" at the start or after a non-username character, 3-20
--   letters/digits/underscores, any case, each person once, at most 5. Never
--   the commenter, the round's owner (they get 'comment'), banned golfers,
--   an email address (me@gmail.com) or a name cut short (@ + 21 letters).
--   Limits (anyone can be named): one mention from the same golfer every 6
--   hours, whatever the round, and at most 20 a day from one golfer; someone
--   left out by a limit doesn't get a 'reply' instead.
-- * 'reply': earlier commenters (last 14 days) hear about a new comment; not
--   the commenter, the owner, anyone mentioned in it, banned golfers or
--   hidden comments' authors; one per person per round per 6 hours; at most
--   20, the most recent commenters first.
-- * Nothing on private or hidden rounds, rounds by banned golfers, from
--   banned commenters or for hidden comments. A failing notification never
--   blocks the comment, and the notifications disappear for their reader
--   while the comment or round is hidden/private or the sender is banned.
-- ============================================================================

SELECT tests.create_user('olly@mention.test')     AS olly     \gset
SELECT tests.create_user('carl@mention.test')     AS carl     \gset
SELECT tests.create_user('mia@mention.test')      AS mia      \gset
SELECT tests.create_user('max_2@mention.test')    AS max2     \gset
SELECT tests.create_user('gmail@mention.test')    AS gmail    \gset
SELECT tests.create_user('bad@mention.test')      AS bad      \gset
SELECT tests.create_user('early1@mention.test')   AS early1   \gset
SELECT tests.create_user('early2@mention.test')   AS early2   \gset
SELECT tests.create_user('oldtimer@mention.test') AS oldtimer \gset
SELECT tests.create_user('twenty@mention.test', 'abcdefghijklmnopqrst') AS twenty \gset
SELECT tests.create_user('casey1@mention.test', 'Casey') AS casey_upper \gset
SELECT tests.create_user('casey2@mention.test', 'casey') AS casey_lower \gset
SELECT tests.create_user('pal' || g || '@mention.test') FROM generate_series(1, 7) g;
UPDATE public.profiles SET is_banned = true WHERE id = :'bad';

-- Olly's rounds (played in August, so the round notifications of part 4 stay out of it)
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'olly', 'total_score', 90,
  'played_at', '2026-08-01T00:00:00')) ->> 'id' AS r \gset
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'olly', 'total_score', 91,
  'played_at', '2026-08-02T00:00:00')) ->> 'id' AS r2 \gset
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'olly', 'total_score', 92,
  'played_at', '2026-08-03T00:00:00')) ->> 'id' AS r3 \gset
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'olly', 'total_score', 93,
  'played_at', '2026-08-04T00:00:00', 'is_private', true)) ->> 'id' AS r_private \gset
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'olly', 'total_score', 94,
  'played_at', '2026-08-05T00:00:00')) ->> 'id' AS r_hidden \gset
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 1. Mentions
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r',
  'content', '@MIA great putt on 18')) ->> 'id' AS c1 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(user_id::text || ' ' || message) FROM public.notifications WHERE comment_id = :'c1' AND type = 'mention'),
  ARRAY[:'mia' || ' carl mentioned you: “@MIA great putt on 18”'], 'mia is mentioned, whatever the case');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE comment_id = :'c1' AND type = 'mention' AND round_id = :'r' AND actor_id = :'carl'), 1,
  'with the comment, its round and carl as the sender');
SELECT tests.assert_eq(
  (SELECT array_agg(type) FROM public.notifications WHERE user_id = :'olly' AND comment_id = :'c1'),
  ARRAY['comment'], 'the owner gets the usual "commented on your round", nothing more');

SELECT tests.login_as(:'mia');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE type = 'mention' AND comment_id = %L$q$, :'c1')), 1,
  'mia can read it');
RESET ROLE;

-- What is not a mention
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r',
  'content', 'Email me@gmail.com or ping @olly, @carl, @bad, @nobody_here, @mi, x@max_2, '
             || '@abcdefghijklmnopqrstu and (@max_2).')) ->> 'id' AS c2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(user_id) FROM public.notifications WHERE comment_id = :'c2' AND type = 'mention'),
  ARRAY[:'max2'::uuid],
  'only (@max_2): not an email address, the owner, yourself, a banned golfer, unknown or too-short names, '
  || 'x@max_2, or a 21-letter name cut down to a real 20-letter one');

-- The start of a line, a line break, repeats: one notification. (carl
-- mentioned mia in c1 just now: move that 7 hours back so the 6-hour limit
-- doesn't hide this one; section 1b tests the limit itself.)
UPDATE public.notifications SET created_at = created_at - interval '7 hours' WHERE type = 'mention';
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r',
  'content', E'@mia\n@MIA @Mia, hi @mia!')) ->> 'id' AS c3 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(user_id::text || ' ' || message) FROM public.notifications WHERE comment_id = :'c3' AND type = 'mention'),
  ARRAY[:'mia' || ' carl mentioned you: “@mia @MIA @Mia, hi @mia!”'],
  'mentioned four times: one notification, the line break shown as a space');

-- At most 5, in the order they appear
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r',
  'content', 'Who is in? @pal7 @pal1 @pal2 @pal3 @pal4 @pal5 @pal6')) ->> 'id' AS c4 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(p.username ORDER BY p.username) FROM public.notifications n JOIN public.profiles p ON p.id = n.user_id
   WHERE n.comment_id = :'c4' AND n.type = 'mention'),
  ARRAY['pal1', 'pal2', 'pal3', 'pal4', 'pal7'], 'the first five people named');

-- Long comments are cut at 80 characters
UPDATE public.notifications SET created_at = created_at - interval '7 hours' WHERE type = 'mention';
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r',
  'content', 'Hey @mia ' || repeat('x', 100))) ->> 'id' AS c5 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE comment_id = :'c5' AND type = 'mention'),
  'carl mentioned you: “Hey @mia ' || repeat('x', 71) || '…”', 'the first 80 characters, then …');

-- Two usernames that differ only in case: the exact one wins
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r',
  'content', 'nice one @Casey')) ->> 'id' AS c6 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(user_id) FROM public.notifications WHERE comment_id = :'c6' AND type = 'mention'),
  ARRAY[:'casey_upper'::uuid], '@Casey is Casey, not casey');

SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE type = 'mention' AND user_id IN (:'olly', :'carl', :'bad', :'gmail', :'twenty')),
  0, 'never: the owner, the commenter, a banned golfer, @gmail from an email, a cut-down name');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE type = 'reply' AND round_id = :'r'), 0,
  'carl is the only commenter on this round, so no replies');


-- ----------------------------------------------------------------------------
-- 1b. Limits: a stranger can't flood anyone's tray with mentions
-- ----------------------------------------------------------------------------
-- spammer knows nobody and comments on their own public round. victim once
-- commented there too (so would normally hear 'reply' about new comments).
SELECT tests.create_user('spammer@mention.test') AS spammer \gset
SELECT tests.create_user('victim@mention.test')  AS victim  \gset
SELECT tests.create_user('target' || g || '@mention.test') FROM generate_series(1, 25) g;
SELECT tests.login_as(:'spammer');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'spammer', 'total_score', 99,
  'played_at', '2026-08-01T00:00:00')) ->> 'id' AS r_spam \gset
RESET ROLE;
SELECT tests.login_as(:'victim');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'victim', 'round_id', :'r_spam',
  'content', 'nice round'));
RESET ROLE;

-- 50 comments naming victim: one notification
DO $$
BEGIN
  PERFORM tests.login_as(tests.user_id('spammer@mention.test'));
  SET LOCAL ROLE authenticated;
  FOR i IN 1..50 LOOP
    PERFORM tests.api_insert('public.comments', jsonb_build_object(
      'user_id', tests.user_id('spammer@mention.test'),
      'round_id', (SELECT id FROM public.rounds WHERE user_id = tests.user_id('spammer@mention.test')),
      'content', 'visit scam.example @victim ' || i));
  END LOOP;
  RESET ROLE;
END $$;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'victim' AND actor_id = :'spammer' AND type = 'mention'),
  1::bigint, '50 comments naming victim: one mention notification');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'victim' AND actor_id = :'spammer' AND type = 'reply'),
  0::bigint, '...and no replies instead (victim was named in every one)');

-- 25 more golfers, five per comment: 19 more, then the daily limit of 20
DO $$
BEGIN
  PERFORM tests.login_as(tests.user_id('spammer@mention.test'));
  SET LOCAL ROLE authenticated;
  FOR i IN 0..4 LOOP
    PERFORM tests.api_insert('public.comments', jsonb_build_object(
      'user_id', tests.user_id('spammer@mention.test'),
      'round_id', (SELECT id FROM public.rounds WHERE user_id = tests.user_id('spammer@mention.test')),
      'content', (SELECT string_agg('@target' || (i * 5 + g), ' ') FROM generate_series(1, 5) g)));
  END LOOP;
  RESET ROLE;
END $$;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE actor_id = :'spammer' AND type = 'mention'), 20::bigint,
  'at most 20 mention notifications a day from one golfer');
SELECT tests.assert_eq(
  (SELECT array_agg(p.username ORDER BY p.username) FROM public.notifications n JOIN public.profiles p ON p.id = n.user_id
   WHERE n.actor_id = :'spammer' AND n.type = 'mention' AND p.username IN ('target19', 'target20', 'target25')),
  ARRAY['target19'], 'the first 19 golfers named are told, the rest are not');

-- A day later the limit starts again; the same golfer after 6 hours too
UPDATE public.notifications SET created_at = created_at - interval '25 hours' WHERE actor_id = :'spammer';
SELECT tests.login_as(:'spammer');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'spammer', 'round_id', :'r_spam',
  'content', '@target20 @victim hi again'));
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE actor_id = :'spammer' AND type = 'mention' AND created_at > now() - interval '1 hour'), 2::bigint,
  'next day: target20 and victim can be told again');
DELETE FROM public.notifications WHERE actor_id = :'spammer' OR user_id = :'spammer';


-- ----------------------------------------------------------------------------
-- 2. Replies
-- ----------------------------------------------------------------------------
-- A comment from 20 days ago (written as the SQL editor would)
INSERT INTO public.comments (round_id, user_id, content, created_at)
VALUES (:'r2', :'oldtimer', 'back in the day', now() - interval '20 days');

SELECT tests.login_as(:'early1');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'early1', 'round_id', :'r2',
  'content', 'nice')) ->> 'id' AS e1 \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE comment_id = :'e1' AND type = 'reply'), 0,
  'the 20-day-old commenter is not told');

SELECT tests.login_as(:'early2');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'early2', 'round_id', :'r2',
  'content', 'great round')) ->> 'id' AS e2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(user_id::text || ' ' || message) FROM public.notifications WHERE comment_id = :'e2' AND type = 'reply'),
  ARRAY[:'early1' || ' early2 also commented on olly''s round'], 'early1 hears that early2 commented too');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE comment_id = :'e2' AND type = 'reply' AND round_id = :'r2' AND actor_id = :'early2'),
  1, 'with the round, the comment and the sender');

-- A banned golfer's comment (written as the SQL editor would: a banned
-- golfer can't comment through the app)
INSERT INTO public.comments (round_id, user_id, content) VALUES (:'r2', :'bad', 'spam spam @mia');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE actor_id = :'bad' AND type IN ('reply', 'mention')), 0,
  'a banned commenter tells nobody');

-- Six hours later... (stands in for time passing)
UPDATE public.notifications SET created_at = created_at - interval '7 hours' WHERE type = 'reply';

SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r2',
  'content', '@early2 well played')) ->> 'id' AS c7 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(n.type || ' ' || p.username || ': ' || n.message ORDER BY n.type)
   FROM public.notifications n JOIN public.profiles p ON p.id = n.user_id WHERE n.comment_id = :'c7'),
  ARRAY['comment olly: carl commented on your round',
        'mention early2: carl mentioned you: “@early2 well played”',
        'reply early1: carl also commented on olly''s round'],
  'early2 gets the mention (not also a reply); early1 the reply; not the 20-day-old or banned commenter');

-- The owner answers: early1 heard about this round under 6 hours ago
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'olly', 'round_id', :'r2',
  'content', 'thanks all')) ->> 'id' AS c8 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(p.username || ': ' || n.message ORDER BY p.username)
   FROM public.notifications n JOIN public.profiles p ON p.id = n.user_id WHERE n.comment_id = :'c8'),
  ARRAY['carl: olly replied on their round', 'early2: olly replied on their round'],
  'the owner''s reply reaches carl and early2; early1 is rate-limited; the owner gets nothing');

-- A hidden comment's author is not part of the conversation any more
UPDATE public.comments SET is_deleted = true WHERE id = :'e2';
UPDATE public.notifications SET created_at = created_at - interval '7 hours' WHERE type = 'reply';
SELECT tests.login_as(:'mia');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'mia', 'round_id', :'r2',
  'content', 'late to the party')) ->> 'id' AS c9 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(p.username ORDER BY p.username)
   FROM public.notifications n JOIN public.profiles p ON p.id = n.user_id WHERE n.comment_id = :'c9' AND n.type = 'reply'),
  ARRAY['carl', 'early1'], 'early2''s only comment is hidden: no reply for them');
UPDATE public.comments SET is_deleted = false WHERE id = :'e2';

-- At most 20, the most recent commenters first
INSERT INTO public.comments (round_id, user_id, content, created_at)
SELECT :'r3', tests.create_user('chatter' || g || '@mention.test'), 'comment ' || g,
       now() - (23 - g) * interval '1 minute'
FROM generate_series(1, 22) g;
DELETE FROM public.notifications WHERE round_id = :'r3';
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r3',
  'content', 'what a thread')) ->> 'id' AS c10 \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE comment_id = :'c10' AND type = 'reply'), 20,
  '22 earlier commenters, 20 replies');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications n JOIN public.profiles p ON p.id = n.user_id
   WHERE n.comment_id = :'c10' AND n.type = 'reply' AND p.username IN ('chatter1', 'chatter2')), 0,
  'the two oldest commenters are the ones left out');


-- ----------------------------------------------------------------------------
-- 3. Private and hidden rounds, banned owners, hidden comments: nothing
-- ----------------------------------------------------------------------------
INSERT INTO public.comments (round_id, user_id, content)
VALUES (:'r_private', :'early1', 'first'), (:'r_hidden', :'early1', 'first');
UPDATE public.rounds SET is_deleted = true WHERE id = :'r_hidden';   -- a moderator hides it

SELECT tests.create_user('banned_owner@mention.test') AS banned_owner \gset
SELECT tests.login_as(:'banned_owner');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'banned_owner', 'total_score', 99,
  'played_at', '2026-08-01T00:00:00')) ->> 'id' AS r_banned_owner \gset
RESET ROLE;
INSERT INTO public.comments (round_id, user_id, content) VALUES (:'r_banned_owner', :'early1', 'first');
UPDATE public.profiles SET is_banned = true WHERE id = :'banned_owner';
-- (mentions too: otherwise the 6-hour limit alone would keep carl's
-- mentions of mia below at zero, and this section would prove nothing)
UPDATE public.notifications SET created_at = created_at - interval '7 hours' WHERE type IN ('reply', 'mention');

SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r_private',
  'content', '@mia look at this')) ->> 'id' AS cp \gset
RESET ROLE;
-- (the app can't comment on a hidden round or a banned golfer's round: it can't see them)
INSERT INTO public.comments (round_id, user_id, content) VALUES (:'r_hidden', :'carl', '@mia look')
RETURNING id AS ch \gset
INSERT INTO public.comments (round_id, user_id, content) VALUES (:'r_banned_owner', :'carl', '@mia look')
RETURNING id AS cb \gset
INSERT INTO public.comments (round_id, user_id, content, is_deleted) VALUES (:'r', :'carl', '@mia hidden', true)
RETURNING id AS c_hidden \gset
INSERT INTO public.comments (round_id, user_id, content) VALUES (:'r', :'bad', '@mia hi from a banned golfer')
RETURNING id AS c_banned \gset

SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE type IN ('mention', 'reply')
     AND (comment_id IN (:'cp', :'ch', :'cb', :'c_hidden', :'c_banned')
          OR round_id IN (:'r_private', :'r_hidden', :'r_banned_owner'))), 0,
  'no mention or reply on a private round, a hidden round, a banned golfer''s round, '
  || 'for a hidden comment or from a banned commenter');


-- ----------------------------------------------------------------------------
-- 4. They disappear for their reader when what they point at is hidden
-- ----------------------------------------------------------------------------
UPDATE public.comments SET is_deleted = true WHERE id = :'c1';   -- a moderator hides the comment
SELECT tests.login_as(:'mia');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.notifications WHERE comment_id = %L', :'c1')), 0,
  'a hidden comment''s mention is gone (its text is in the message)');
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.notifications WHERE comment_id = %L', :'c3')), 1,
  'other mentions stay');
RESET ROLE;
UPDATE public.comments SET is_deleted = false WHERE id = :'c1';

SELECT count(*) AS olly_comment_notes FROM public.notifications
WHERE user_id = :'olly' AND type = 'comment' AND round_id = :'r' \gset
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_update('public.rounds', '{"is_private": true}', format('id = %L', :'r'));
SELECT tests.login_as(:'mia');
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE type = 'mention' AND round_id = %L$q$, :'r')), 0,
  'the round made private: its mentions are gone');
SELECT tests.login_as(:'olly');
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE type = 'comment' AND round_id = %L$q$, :'r')), :'olly_comment_notes'::bigint,
  'the owner still sees every one of the older kind ("carl commented on your round")');
SELECT tests.api_update('public.rounds', '{"is_private": false}', format('id = %L', :'r'));
SELECT tests.login_as(:'mia');
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE type = 'mention' AND round_id = %L$q$, :'r')), 3,
  'public again: back (c1, c3, c5)');
RESET ROLE;

UPDATE public.profiles SET is_banned = true WHERE id = :'carl';
SELECT tests.login_as(:'mia');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE actor_id = %L$q$, :'carl')), 0,
  'carl banned: his mentions are gone');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'carl';


-- ----------------------------------------------------------------------------
-- 5. A failing notification never blocks the comment
-- ----------------------------------------------------------------------------
CREATE FUNCTION public.test_break_comment_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.type IN ('mention', 'reply') THEN
    RAISE EXCEPTION 'notifications are broken today';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER test_break_comment_notifications BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.test_break_comment_notifications();
UPDATE public.notifications SET created_at = created_at - interval '7 hours' WHERE type IN ('reply', 'mention');

SELECT tests.login_as(:'early1');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'early1', 'round_id', :'r2',
  'content', '@mia boom')) ->> 'id' AS c_broken \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT content FROM public.comments WHERE id = :'c_broken'), '@mia boom', 'the comment is posted');
SELECT tests.assert_eq(
  (SELECT array_agg(type) FROM public.notifications WHERE comment_id = :'c_broken'), ARRAY['comment'],
  'the owner''s usual notification still arrives; the mention and replies are skipped');
DROP TRIGGER test_break_comment_notifications ON public.notifications;
DROP FUNCTION public.test_break_comment_notifications();


-- ----------------------------------------------------------------------------
-- 6. Internal
-- ----------------------------------------------------------------------------
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_comment_social()', 'EXECUTE'),
  'the trigger function is not callable by the app');
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_notify(uuid, text, uuid, text, uuid, uuid)', 'EXECUTE'),
  'nor is the notification writer');
SELECT tests.logout();
