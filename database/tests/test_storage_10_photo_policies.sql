-- ============================================================================
-- test_storage_10_photo_policies.sql — who can do what with pictures in
-- Storage (storage_policies.sql, its rollback and its check; SECURITY-9)
-- ============================================================================
-- Each app call is imitated with the SQL the Storage server itself runs as
-- the caller (role anon or authenticated, with the caller's login details):
--   upload, upsert off   INSERT                                  -> INSERT rule
--   upload, upsert on    INSERT ... ON CONFLICT DO UPDATE RETURNING
--                                                                -> INSERT, SELECT, UPDATE
--   remove               DELETE ... RETURNING name                -> DELETE, SELECT
--                        (Storage turns on storage.allow_delete_query first)
--   list                 SELECT                                  -> SELECT
--   move                 UPDATE of name                          -> UPDATE
-- A public file's web address needs no rule, so it isn't tested here.
--
-- 1. run.sh has applied storage_policies.sql twice: the check file says
--    PASS, and there are exactly the 8 fixed rules.
-- 2. storage_policies_rollback.sql puts back production's rules of
--    2026-12-04 exactly (the text of mock_schema.sql section 9), holes
--    included (VULNERABLE TODAY): a visitor lists, uploads anywhere,
--    overwrites and deletes round photos; anyone lists profile pictures.
--    The check file then says FAIL and names each hole.
-- 3. After storage_policies.sql again:
--    - a visitor can't list, upload, replace, move or delete anything in
--      either bucket;
--    - a signed-in golfer uploads, uploads again over the same name (the
--      app's retry), sees and removes files in their own folder, old-style
--      names ("<id>/<ms>.jpeg") included;
--    - but can't list, upload into, overwrite, change, move into or out of,
--      or delete in another golfer's folder or outside any folder;
--    - "already exists" for a golfer's own file is still a unique
--      violation (Storage answers 409 and the app retries with upsert),
--      while another golfer's name is refused by the rules (403);
--    - profile pictures: upload, replace and delete work as before (own
--      folder only), the old picture can still be removed, nobody lists.
-- 4. Pasting it again changes no file and keeps the same 8 rules. The
--    check file's file counts show the founder's app check working: after
--    posting, replacing and deleting a photo the count is back where it
--    was, and with a broken viewing rule it is one higher.
-- 5. It stops, changing nothing, when a bucket isn't public, when a rule it
--    removes by name means something else, when any rule it doesn't know is
--    there (even one about another bucket or about no bucket in
--    particular), when one of the 3 profile-picture rules it keeps was
--    changed (even by "OR true"), and when row-level security is off. The
--    check file says FAIL for each, also for a rule on storage.buckets or
--    row-level security off on storage.buckets.
-- 6. ...and when the photo table is busy for 3 seconds (needs dblink;
--    skipped with a WARNING where it can't be used).
-- ============================================================================

SELECT tests.create_user('alice@storage.test') AS alice \gset
SELECT tests.create_user('bob@storage.test')   AS bob   \gset

-- The SQL the Storage server runs for each call. These only build the text;
-- tests.exec_count / expect_error / query_count run it as the current role.
-- The owner is the caller, as Storage sets it.
CREATE FUNCTION pg_temp.upload(p_bucket text, p_name text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata)
                 VALUES (%L, %L, auth.uid(), auth.uid()::text, ''{"size": 1}'')', p_bucket, p_name)
$$;
CREATE FUNCTION pg_temp.upsert(p_bucket text, p_name text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata, is_versioned)
                 VALUES (%L, %L, auth.uid(), auth.uid()::text, ''{"size": 2}'', true)
                 ON CONFLICT (bucket_id, name COLLATE "C") WHERE archived_at IS NULL
                 DO UPDATE SET owner = EXCLUDED.owner, owner_id = EXCLUDED.owner_id, metadata = EXCLUDED.metadata
                 RETURNING bucket_id, name, version', p_bucket, p_name)
$$;
CREATE FUNCTION pg_temp.remove(p_bucket text, p_name text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('DELETE FROM storage.objects
                 WHERE bucket_id = %L AND name COLLATE "C" = ANY (ARRAY[%L]) AND archived_at IS NULL
                 RETURNING name', p_bucket, p_name)
$$;
CREATE FUNCTION pg_temp.list(p_bucket text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('SELECT name FROM storage.objects WHERE bucket_id = %L', p_bucket)
$$;
CREATE FUNCTION pg_temp.change(p_bucket text, p_name text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('UPDATE storage.objects SET metadata = ''{"size": 3}'' WHERE bucket_id = %L AND name = %L',
                p_bucket, p_name)
$$;
CREATE FUNCTION pg_temp.move(p_bucket text, p_from text, p_to text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('UPDATE storage.objects SET name = %L WHERE bucket_id = %L AND name = %L', p_to, p_bucket, p_from)
$$;

-- The rules as text, and everything a paste could change (rules with their
-- oids, buckets, every file), to prove what changed and what didn't
CREATE FUNCTION pg_temp.rules() RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_array(policyname, permissive, cmd, roles::text, qual, with_check)
                            ORDER BY policyname), '[]')
  FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
$$;
CREATE FUNCTION pg_temp.state() RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'rules', (SELECT jsonb_agg(jsonb_build_array(p.polname, p.oid) ORDER BY p.polname)
              FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass),
    'buckets', (SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM storage.buckets b),
    'files', (SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.bucket_id, o.name), '[]')
              FROM storage.objects o))
$$;

-- Production's own text for the rules of 2026-12-04 and the fixed ones
-- (what pg_policies printed in production for the old ones)
\set rp_all '(bucket_id = ''round-photos''::text)'
\set pp_all '(bucket_id = ''profile-pictures''::text)'
\set rp_own '((bucket_id = ''round-photos''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))'
\set pp_own '((bucket_id = ''profile-pictures''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))'
SELECT jsonb_build_array(
  jsonb_build_array('Allow authenticated deletes 1skn4k9_0', 'PERMISSIVE', 'DELETE', '{authenticated}', :'pp_own', NULL),
  jsonb_build_array('Allow authenticated updates 1skn4k9_0', 'PERMISSIVE', 'UPDATE', '{authenticated}', :'pp_own', :'pp_own'),
  jsonb_build_array('Allow authenticated uploads 1skn4k9_0', 'PERMISSIVE', 'INSERT', '{authenticated}', NULL, :'pp_own'),
  jsonb_build_array('Allow authenticated viewing 1skn4k9_0', 'PERMISSIVE', 'SELECT', '{authenticated}', :'pp_all', NULL),
  jsonb_build_array('Allow public viewing 1skn4k9_0', 'PERMISSIVE', 'SELECT', '{anon}', :'pp_all', NULL),
  jsonb_build_array('Anyone can delete', 'PERMISSIVE', 'DELETE', '{public}', :'rp_all', NULL),
  jsonb_build_array('Anyone can upload', 'PERMISSIVE', 'INSERT', '{public}', NULL, :'rp_all'),
  jsonb_build_array('Public Access', 'PERMISSIVE', 'SELECT', '{public}', :'rp_all', NULL)) AS rules_today \gset
SELECT jsonb_build_array(
  jsonb_build_array('Allow authenticated deletes 1skn4k9_0', 'PERMISSIVE', 'DELETE', '{authenticated}', :'pp_own', NULL),
  jsonb_build_array('Allow authenticated updates 1skn4k9_0', 'PERMISSIVE', 'UPDATE', '{authenticated}', :'pp_own', :'pp_own'),
  jsonb_build_array('Allow authenticated uploads 1skn4k9_0', 'PERMISSIVE', 'INSERT', '{authenticated}', NULL, :'pp_own'),
  jsonb_build_array('dogleg_profile_pictures_select_own', 'PERMISSIVE', 'SELECT', '{authenticated}', :'pp_own', NULL),
  jsonb_build_array('dogleg_round_photos_delete_own', 'PERMISSIVE', 'DELETE', '{authenticated}', :'rp_own', NULL),
  jsonb_build_array('dogleg_round_photos_insert_own', 'PERMISSIVE', 'INSERT', '{authenticated}', NULL, :'rp_own'),
  jsonb_build_array('dogleg_round_photos_select_own', 'PERMISSIVE', 'SELECT', '{authenticated}', :'rp_own', NULL),
  jsonb_build_array('dogleg_round_photos_update_own', 'PERMISSIVE', 'UPDATE', '{authenticated}', :'rp_own', :'rp_own'))
  AS rules_fixed \gset

-- storage_policies_check.sql is run exactly as pasted, with its rows sent
-- to a temporary file on this computer (\o :check_out) and read back into
-- check_text, one "what<TAB>item<TAB>detail" line each. check_lines picks
-- the "item: detail" of the lines of one kind (RESULT, problem, rule, bucket).
CREATE FUNCTION pg_temp.check_lines(p_text text, p_what text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_agg(split_part(l, E'\t', 2) || ': ' || split_part(l, E'\t', 3) ORDER BY n), '{}')
  FROM regexp_split_to_table(p_text, E'\n') WITH ORDINALITY AS t(l, n)
  WHERE split_part(l, E'\t', 1) = p_what
$$;
-- The number of files a bucket line of the check file shows
CREATE FUNCTION pg_temp.check_files(p_text text, p_bucket text) RETURNS int
LANGUAGE sql IMMUTABLE AS $$
  SELECT (regexp_match(l, '^[^,]*, (\d+) files?,'))[1]::int
  FROM unnest(pg_temp.check_lines(p_text, 'bucket')) AS l
  WHERE l LIKE p_bucket || ': %'
$$;


-- ----------------------------------------------------------------------------
-- 0. Files already in Storage (written as the owner, like production's)
-- ----------------------------------------------------------------------------
INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES
  ('round-photos', :'alice' || '/1700000000000.jpeg', :'alice', :'alice'),     -- the old app's name
  ('round-photos', :'bob' || '/round-1.jpg', :'bob', :'bob'),
  ('round-photos', 'legacy-top-level.jpg', NULL, NULL),                       -- outside any folder
  ('profile-pictures', :'alice' || '/avatar-old.jpg', :'alice', :'alice'),
  ('profile-pictures', :'bob' || '/avatar.jpg', :'bob', :'bob');

-- Storage's own guard: a plain SQL DELETE is refused, whatever the rules
SELECT tests.login_as(:'alice');
SET ROLE authenticated;
SELECT tests.expect_error(pg_temp.remove('round-photos', :'alice' || '/1700000000000.jpeg'), '42501',
  'Direct deletion from storage tables is not allowed%');
RESET ROLE;
-- From here on, act like the Storage server, which turns it on for its deletes
SELECT set_config('storage.allow_delete_query', 'true', false);


-- ----------------------------------------------------------------------------
-- 1. The fixed rules (run.sh applied storage_policies.sql twice)
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb,
  'after storage_policies.sql (twice): exactly the 8 fixed rules');

\set check_out `mktemp`
\pset format unaligned
\pset tuples_only on
\pset fieldsep '\t'
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'RESULT'),
  ARRAY['PASS: The photo storage rules are the fixed ones: signed-in golfers, own folder only (8 rules).'],
  'the check file says PASS');
SELECT tests.assert_eq(cardinality(pg_temp.check_lines(:'check_text', 'rule')), 8, '...and lists 8 rules');
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'), '{}'::text[], '...and no problem');


-- ----------------------------------------------------------------------------
-- 2. The rollback: production's rules of 2026-12-04, with their holes
-- ----------------------------------------------------------------------------
\ir ../storage_policies_rollback.sql
SELECT tests.assert_eq((SELECT array_agg(item || ' | ' || result ORDER BY n) FROM dogleg_storage_rollback_report),
  ARRAY['rules from storage_policies.sql removed | 5',
        'rules of 2026-12-04 put back | 8 (round photos are open to anyone again)',
        'photo storage rules (rolled back) | ok'],
  'the rollback removes the 5 new rules and puts back the 8 old ones');
\ir ../storage_policies_rollback.sql
SELECT tests.assert_eq((SELECT result FROM dogleg_storage_rollback_report WHERE item = 'rules from storage_policies.sql removed'),
  '0', 'pasted again: nothing left to remove');
SELECT tests.assert_eq(pg_temp.rules(), :'rules_today'::jsonb,
  'the rollback (pasted twice) puts back exactly the rules of 2026-12-04');

\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'RESULT'),
  ARRAY['FAIL: 10 problem(s), listed below.'], 'with the old rules the check file says FAIL');
SELECT tests.assert_true(pg_temp.check_lines(:'check_text', 'problem') @> ARRAY[
    'Anyone can delete: still there: anyone can delete round photos',
    'Anyone can upload: still there: anyone can upload round photos',
    'Public Access: still there: anyone can list round photo names',
    'Allow public viewing 1skn4k9_0: still there: visitors can list profile picture names',
    'Allow authenticated viewing 1skn4k9_0: still there: any signed-in golfer can list profile picture names',
    'dogleg_round_photos_insert_own: missing: golfers can upload round photos to their own folder'],
  '...and names each hole');

-- A visitor with the public key alone
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(tests.query_count(pg_temp.list('round-photos')), 3,
  'VULNERABLE TODAY: a visitor lists every round photo name');
SELECT tests.assert_eq(tests.query_count(pg_temp.list('profile-pictures')), 2,
  'VULNERABLE TODAY: a visitor lists every profile picture name');
SELECT tests.assert_eq(tests.exec_count(pg_temp.upload('round-photos', :'bob' || '/planted.jpg')), 1,
  'VULNERABLE TODAY: a visitor uploads into a golfer''s folder');
SELECT tests.assert_eq(tests.exec_count(pg_temp.upload('round-photos', 'anything.html')), 1,
  'VULNERABLE TODAY: a visitor uploads anything at the top of the bucket');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'bob' || '/round-1.jpg')), 1,
  'VULNERABLE TODAY: a visitor deletes a golfer''s round photo...');
SELECT tests.assert_eq(tests.exec_count(pg_temp.upload('round-photos', :'bob' || '/round-1.jpg')), 1,
  'VULNERABLE TODAY: ...and puts another picture under the same name');
RESET ROLE;
-- A signed-in golfer
SELECT tests.login_as(:'alice');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(pg_temp.list('profile-pictures')), 2,
  'VULNERABLE TODAY: any signed-in golfer lists every profile picture name');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'bob' || '/planted.jpg')), 1,
  'VULNERABLE TODAY: a golfer deletes another golfer''s round photo');
SELECT tests.expect_error(pg_temp.upsert('round-photos', :'alice' || '/1700000000000.jpeg'), '42501');  -- no UPDATE rule today
-- Profile pictures were already safe for changes
SELECT tests.expect_error(pg_temp.upload('profile-pictures', :'bob' || '/x.jpg'), '42501');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('profile-pictures', :'bob' || '/avatar.jpg')), 0,
  'today: a golfer cannot delete another golfer''s profile picture');
RESET ROLE;

-- Put the files back the way they were (as the owner)
DELETE FROM storage.objects WHERE bucket_id = 'round-photos' AND name IN ('anything.html', :'bob' || '/round-1.jpg');
INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
VALUES ('round-photos', :'bob' || '/round-1.jpg', :'bob', :'bob');
SELECT tests.assert_eq((SELECT count(*) FROM storage.objects), 5, 'the five files from section 0, as before');
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 3. storage_policies.sql again: the fix
-- ----------------------------------------------------------------------------
SELECT pg_temp.state() -> 'files' AS files_before \gset
\ir ../storage_policies.sql
SELECT tests.assert_eq((SELECT result FROM dogleg_storage_report ORDER BY n DESC LIMIT 1), 'ok',
  'its report ends with "photo storage rules | ok"');
SELECT tests.assert_eq((SELECT result FROM dogleg_storage_report WHERE item = 'round photos: open rules removed'),
  'removed 3', 'it removed the three open round-photos rules');
SELECT tests.assert_eq((SELECT result FROM dogleg_storage_report WHERE item = 'profile pictures: listing rules removed'),
  'removed 2', 'and the two profile-pictures listing rules');
SELECT tests.assert_true((SELECT result LIKE 'ok (22 checks%' FROM dogleg_storage_report WHERE item = 'self-test'),
  'its self-test ran 22 checks');
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb, 'exactly the 8 fixed rules again');
SELECT tests.assert_eq(pg_temp.state() -> 'files', :'files_before'::jsonb,
  'no file was added, changed or deleted (the self-test''s files were undone)');
SELECT tests.assert_eq(current_user::text, session_user::text,
  'the paste leaves the session''s role as it was (the self-test switched back)');
SELECT tests.assert_null(nullif(current_setting('request.jwt.claims', true), ''),
  '...and no login details behind (they were the self-test''s own)');

-- 3a. A signed-out visitor: nothing, in either bucket ----------------------
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(tests.query_count(pg_temp.list('round-photos')), 0, 'a visitor lists no round photo');
SELECT tests.assert_eq(tests.query_count(pg_temp.list('profile-pictures')), 0, 'a visitor lists no profile picture');
SELECT tests.expect_error(pg_temp.upload('round-photos', :'bob' || '/planted.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('round-photos', 'anything.html'), '42501');
SELECT tests.expect_error(pg_temp.upsert('round-photos', :'bob' || '/round-1.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('profile-pictures', :'bob' || '/x.jpg'), '42501');
SELECT tests.assert_eq(tests.exec_count(pg_temp.change('round-photos', :'bob' || '/round-1.jpg')), 0,
  'a visitor can''t change a round photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.move('round-photos', :'bob' || '/round-1.jpg', 'x.jpg')), 0,
  'a visitor can''t move a round photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'bob' || '/round-1.jpg')), 0,
  'a visitor can''t delete a round photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', 'legacy-top-level.jpg')), 0,
  'a visitor can''t delete a photo outside any folder');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('profile-pictures', :'bob' || '/avatar.jpg')), 0,
  'a visitor can''t delete a profile picture');
SELECT tests.assert_eq(tests.exec_count(pg_temp.change('profile-pictures', :'bob' || '/avatar.jpg')), 0,
  'a visitor can''t change a profile picture');
RESET ROLE;
-- The role "public" means everyone, so check the bare grantee too
SELECT tests.assert_eq((SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                          AND (roles && ARRAY['public', 'anon']::name[])), 0,
  'no storage rule is for visitors or for everyone');

-- 3b. Alice, signed in, in her own folder (everything the app does) ---------
SELECT tests.login_as(:'alice');
SET ROLE authenticated;
-- posting a round with a photo: "<id>/<round id>.jpg", upsert off
SELECT tests.assert_eq(tests.exec_count(pg_temp.upload('round-photos', :'alice' || '/round-7.jpg')), 1,
  'Alice uploads a round photo to her folder');
-- a retry of the same save: Storage reports "already exists" (409) ...
SELECT tests.expect_error(pg_temp.upload('round-photos', :'alice' || '/round-7.jpg'), '23505');
-- ... and the app uploads again with upsert on, which now works
SELECT tests.assert_eq(tests.exec_count(pg_temp.upsert('round-photos', :'alice' || '/round-7.jpg')), 1,
  'Alice uploads again over her own photo (the app''s retry)');
-- a photo added later: "<id>/<round id>-<tag>.jpg"
SELECT tests.assert_eq(tests.exec_count(pg_temp.upload('round-photos', :'alice' || '/round-7-l2k3abcd.jpg')), 1,
  'Alice adds a photo later under a fresh name');
SELECT tests.assert_eq(tests.exec_count(pg_temp.change('round-photos', :'alice' || '/round-7.jpg')), 1,
  'Alice can change her own file''s details');
SELECT tests.assert_eq(tests.query_count(pg_temp.list('round-photos')), 3,
  'Alice lists only her own 3 round photos');
SELECT tests.assert_eq(tests.query_count(pg_temp.list('round-photos') || format(' AND name NOT LIKE %L', :'alice' || '/%')), 0,
  '...none of anyone else''s');
-- changing the photo removes the old one; deleting a round removes its photo
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/round-7.jpg')), 1,
  'Alice removes her replaced photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/1700000000000.jpeg')), 1,
  'Alice removes an old-style photo ("<id>/<ms>.jpeg") when she deletes that round');
-- her profile picture: upload a new one, then remove the old one
SELECT tests.assert_eq(tests.exec_count(pg_temp.upload('profile-pictures', :'alice' || '/avatar-new.jpg')), 1,
  'Alice uploads a new profile picture');
SELECT tests.assert_eq(tests.query_count(pg_temp.list('profile-pictures')), 2,
  'Alice lists only her own 2 profile pictures');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('profile-pictures', :'alice' || '/avatar-old.jpg')), 1,
  'Alice removes her old profile picture (needs the own-folder viewing rule)');
SELECT tests.assert_eq(tests.exec_count(pg_temp.change('profile-pictures', :'alice' || '/avatar-new.jpg')), 1,
  'Alice can still replace her own profile picture''s details');

-- 3c. Alice and other golfers' files, or files outside any folder ----------
SELECT tests.expect_error(pg_temp.upload('round-photos', :'bob' || '/planted.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('round-photos', :'bob' || '/round-1.jpg'), '42501');  -- 403, not 409
SELECT tests.expect_error(pg_temp.upsert('round-photos', :'bob' || '/round-1.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('round-photos', 'anything.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('round-photos', 'legacy-top-level.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('round-photos', 'x/' || :'alice' || '/y.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('round-photos', upper(:'alice') || '/y.jpg'), '42501');
SELECT tests.assert_eq(tests.exec_count(pg_temp.change('round-photos', :'bob' || '/round-1.jpg')), 0,
  'Alice can''t change Bob''s round photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.move('round-photos', :'bob' || '/round-1.jpg', :'alice' || '/stolen.jpg')), 0,
  'Alice can''t move Bob''s photo into her folder');
SELECT tests.expect_error(pg_temp.move('round-photos', :'alice' || '/round-7-l2k3abcd.jpg', :'bob' || '/planted.jpg'), '42501');
SELECT tests.expect_error(pg_temp.move('round-photos', :'alice' || '/round-7-l2k3abcd.jpg', 'top.jpg'), '42501');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'bob' || '/round-1.jpg')), 0,
  'Alice can''t delete Bob''s round photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', 'legacy-top-level.jpg')), 0,
  'Alice can''t delete a photo outside any folder');
SELECT tests.expect_error(pg_temp.upload('profile-pictures', :'bob' || '/x.jpg'), '42501');
SELECT tests.expect_error(pg_temp.upload('profile-pictures', 'top.jpg'), '42501');
SELECT tests.assert_eq(tests.exec_count(pg_temp.change('profile-pictures', :'bob' || '/avatar.jpg')), 0,
  'Alice can''t change Bob''s profile picture');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('profile-pictures', :'bob' || '/avatar.jpg')), 0,
  'Alice can''t delete Bob''s profile picture');
-- the same rules in other words: everything to do with Bob is invisible
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM storage.objects WHERE name LIKE %L', :'bob' || '/%')), 0,
  'Alice sees none of Bob''s files in either bucket');
RESET ROLE;

-- 3d. Bob sees his own and nothing of Alice's -------------------------------
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(pg_temp.list('round-photos')), 1, 'Bob lists only his own round photo');
SELECT tests.assert_eq(tests.query_count(pg_temp.list('profile-pictures')), 1, 'Bob lists only his own profile picture');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/round-7-l2k3abcd.jpg')), 0,
  'Bob can''t delete Alice''s photo');
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'bob' || '/round-1.jpg')), 1,
  'Bob deletes his own round photo');
RESET ROLE;
SELECT tests.logout();

-- The true state, as the owner
SELECT tests.assert_eq(
  (SELECT array_agg(f ORDER BY f)
   FROM (SELECT bucket_id || ':' || replace(replace(name, :'alice', 'alice'), :'bob', 'bob') AS f
         FROM storage.objects) q),
  ARRAY['profile-pictures:alice/avatar-new.jpg', 'profile-pictures:bob/avatar.jpg',
        'round-photos:alice/round-7-l2k3abcd.jpg', 'round-photos:legacy-top-level.jpg'],
  'only the files their owners removed are gone; nothing anyone else tried got through');
SELECT tests.assert_eq((SELECT metadata FROM storage.objects WHERE name = :'bob' || '/avatar.jpg'), NULL::jsonb,
  'Bob''s profile picture was never changed');


-- ----------------------------------------------------------------------------
-- 4. Pasting it again
-- ----------------------------------------------------------------------------
SELECT pg_temp.state() -> 'files' AS files_before \gset
-- (with leftover login details in the session, as the SQL editor's "run as
-- a role" might leave: the self-test sets its own, then puts these back)
SELECT set_config('request.jwt.claim.sub', :'bob', false);
SELECT tests.login_as(:'bob');
\ir ../storage_policies.sql
SELECT tests.assert_eq(current_setting('request.jwt.claim.sub'), :'bob', 'the session''s own login details are back');
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT tests.logout();
SELECT tests.assert_eq((SELECT array_agg(item || ' | ' || result ORDER BY n) FROM dogleg_storage_report),
  ARRAY['round photos: open rules removed | ok (already gone)',
        'round photos: own-folder rules | upload, see, replace, delete (signed-in golfers only)',
        'profile pictures: listing rules removed | ok (already gone)',
        'profile pictures: own-folder viewing | ok',
        'self-test | ok (22 checks, made-up files, all undone)',
        'photo storage rules | ok'],
  'pasted again: the same report, nothing left to remove');
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb, 'still exactly the 8 fixed rules');
SELECT tests.assert_eq(pg_temp.state() -> 'files', :'files_before'::jsonb, 'and every file as it was');

\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'RESULT'),
  ARRAY['PASS: The photo storage rules are the fixed ones: signed-in golfers, own folder only (8 rules).'],
  'the check file says PASS again');
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'bucket'),
  ARRAY['profile-pictures: public, 2 files, size limit 5 MB, types image/png image/jpeg image/jpg image/gif image/webp',
        'round-photos: public, 2 files, size limit 10 MB, types image/jpeg image/jpg image/png image/webp image/heic'],
  '...and shows both buckets unchanged, with their file counts, sizes in MB');

-- The founder's app check, as the check file shows it: note the file
-- counts, post a round with a photo, change its photo, delete the round,
-- change the profile picture twice; the counts must come back.
SELECT pg_temp.check_files(:'check_text', 'round-photos') AS rp_files_before,
       pg_temp.check_files(:'check_text', 'profile-pictures') AS pp_files_before \gset
SELECT tests.assert_eq(:rp_files_before, (SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'round-photos'),
  'the check file''s round-photos count is the real number of files');
SELECT tests.login_as(:'alice');
SET ROLE authenticated;
SELECT tests.exec_count(pg_temp.upload('round-photos', :'alice' || '/round-9.jpg'));            -- post with a photo
SELECT tests.exec_count(pg_temp.upload('round-photos', :'alice' || '/round-9-abc123.jpg'));     -- change its photo...
SELECT tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/round-9.jpg'));            -- ...the old one goes
SELECT tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/round-9-abc123.jpg'));     -- delete the round
SELECT tests.exec_count(pg_temp.upload('profile-pictures', :'alice' || '/avatar-3.jpg'));       -- new profile picture...
SELECT tests.exec_count(pg_temp.remove('profile-pictures', :'alice' || '/avatar-new.jpg'));     -- ...the old one goes
RESET ROLE;
SELECT tests.logout();
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_files(:'check_text', 'round-photos'), :rp_files_before,
  'founder check: after posting, changing and deleting a photo, round-photos shows the same count');
SELECT tests.assert_eq(pg_temp.check_files(:'check_text', 'profile-pictures'), :pp_files_before,
  'founder check: after changing the profile picture, profile-pictures shows the same count');


-- ----------------------------------------------------------------------------
-- 5. It stops, changing nothing
-- ----------------------------------------------------------------------------
-- 5a. A bucket that isn't public (its pictures wouldn't show anyway)
UPDATE storage.buckets SET public = false WHERE id = 'profile-pictures';
-- (Each stop below prints "storage_policies.sql: nothing was changed. ..."
-- with the reason; run with VERBOSE=1 to read them.)
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb, 'a private bucket: it stops, nothing changed');
UPDATE storage.buckets SET public = true WHERE id = 'profile-pictures';

-- 5b. A rule it removes by name, but about something else
\ir ../storage_policies_rollback.sql
ALTER POLICY "Public Access" ON storage.objects USING (bucket_id = 'profile-pictures');
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'a rule named "Public Access" that is about another bucket: it stops and changes nothing');
ALTER POLICY "Public Access" ON storage.objects USING (bucket_id = 'round-photos');
\ir ../storage_policies.sql
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb, 'once it is the expected rule again, it runs');

-- 5c. Any rule it doesn't know (any name, any bucket or none) stops it.
--     The check file says FAIL and names each one.
CREATE POLICY "Give visitors access" ON storage.objects
  FOR SELECT TO anon USING (bucket_id = 'round-photos');
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'an extra rule that lets visitors list round photos: it stops, nothing changed');
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'),
  ARRAY['Give visitors access: a rule this fix does not know (SELECT for {anon}, round-photos, whole bucket): check what it allows'],
  'the check file names the extra rule');
DROP POLICY "Give visitors access" ON storage.objects;

CREATE POLICY "Any golfer may look" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id IN ('round-photos', 'profile-pictures'));
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'an extra rule that lets any golfer list both buckets: it stops, nothing changed');
DROP POLICY "Any golfer may look" ON storage.objects;

-- Extra rules that trying alone wouldn't show: a DELETE rule for everyone
-- (Storage's delete also needs a SELECT rule, which visitors don't have,
-- but one more rule later would open it), one that names no bucket, and
-- one that looks like the own-folder rule but ORs it away
CREATE POLICY "Visitors may delete" ON storage.objects
  FOR DELETE TO public USING (bucket_id = 'round-photos');
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'an extra DELETE rule for everyone: it stops, nothing changed');
DROP POLICY "Visitors may delete" ON storage.objects;

CREATE POLICY "planted delete" ON storage.objects
  FOR DELETE TO public USING (bucket_id <> 'club-logos');
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'a DELETE rule for everyone that names no bucket ("bucket_id <> ..."): it stops, nothing changed');
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'),
  ARRAY['planted delete: a rule this fix does not know (DELETE for {public}, no single bucket, other condition (read the rule)): check what it allows'],
  'the check file names it, as "other condition"');
DROP POLICY "planted delete" ON storage.objects;

CREATE POLICY "planted or-true" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'round-photos' AND ((storage.foldername(name))[1] = auth.uid()::text OR true));
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'an own-folder-OR-true DELETE rule: it stops, nothing changed');
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'),
  ARRAY['planted or-true: a rule this fix does not know (DELETE for {authenticated}, round-photos, other condition (read the rule)): check what it allows'],
  'the check file doesn''t call it "own folder only"');
DROP POLICY "planted or-true" ON storage.objects;

-- A rule about another bucket stops it too: the file only vouches for the
-- rules it knows (production has no other bucket)
CREATE POLICY "Club logos are public" ON storage.objects
  FOR SELECT TO public USING (bucket_id = 'club-logos');
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'a rule for another bucket: it stops, nothing changed');
DROP POLICY "Club logos are public" ON storage.objects;

-- 5d. One of the 3 profile-picture rules it keeps, changed: the self-test
--     compares every rule's text, so it stops (trying alone tests uploads
--     and removes in round-photos, not every profile-picture case)
ALTER POLICY "Allow authenticated uploads 1skn4k9_0" ON storage.objects
  WITH CHECK (bucket_id = 'profile-pictures');
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'a kept profile-picture upload rule widened to the whole bucket: it stops, nothing changed');
ALTER POLICY "Allow authenticated uploads 1skn4k9_0" ON storage.objects
  WITH CHECK (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text);
ALTER POLICY "Allow authenticated deletes 1skn4k9_0" ON storage.objects
  USING (bucket_id = 'profile-pictures' AND ((storage.foldername(name))[1] = auth.uid()::text OR true));
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'a kept profile-picture delete rule changed to own-folder-OR-true: it stops, nothing changed');
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'),
  ARRAY['Allow authenticated deletes 1skn4k9_0: not as expected: it should be "golfers can delete their own profile pictures"'],
  'the check file says that rule is not as expected');
SELECT tests.assert_true(pg_temp.check_lines(:'check_text', 'rule') @> ARRAY[
    'Allow authenticated deletes 1skn4k9_0: DELETE for {authenticated}: profile-pictures, other condition (read the rule)'],
  '...and doesn''t call it "own folder only"');
ALTER POLICY "Allow authenticated deletes 1skn4k9_0" ON storage.objects
  USING (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text);
\ir ../storage_policies.sql
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb, 'with every rule as expected again, it runs');

-- 5e. Row-level security off: the rules don't apply at all
--     (production's SQL editor role can't do this; only the table owner can)
ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY;
SELECT pg_temp.state() AS state_before \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'row-level security off on storage.objects: it stops, nothing changed');
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'),
  ARRAY['storage.objects: row-level security is off: no rule applies, so anyone can list, upload and delete files'],
  'the check file says FAIL: row-level security is off on storage.objects');
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- ...and on storage.buckets, or a rule there: anyone could change a bucket
-- (the file itself doesn't touch storage.buckets; the check file says FAIL)
ALTER TABLE storage.buckets DISABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone may edit buckets" ON storage.buckets FOR UPDATE TO public USING (true);
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_lines(:'check_text', 'problem'),
  ARRAY['Anyone may edit buckets: a rule on the buckets themselves (UPDATE for {public}): check what it allows',
        'storage.buckets: row-level security is off: anyone could change the buckets'' settings'],
  'the check file says FAIL for storage.buckets too');
DROP POLICY "Anyone may edit buckets" ON storage.buckets;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;

-- Why the fix has the own-folder viewing rule: without it, removing a
-- photo silently does nothing (Storage answers 200 with an empty list).
-- Pasting the file again repairs a rule someone changed.
-- The founder's check (file counts before and after) is what shows it.
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT pg_temp.check_files(:'check_text', 'round-photos') AS rp_files_before \gset
ALTER POLICY dogleg_round_photos_select_own ON storage.objects
  USING (bucket_id = 'round-photos' AND false);
SELECT tests.login_as(:'alice');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/round-7-l2k3abcd.jpg')), 0,
  'without the own-folder viewing rule a remove silently does nothing (why the fix has it)');
SELECT tests.exec_count(pg_temp.upload('round-photos', :'alice' || '/round-10.jpg'));   -- post with a photo
SELECT tests.exec_count(pg_temp.remove('round-photos', :'alice' || '/round-10.jpg'));   -- delete the round
RESET ROLE;
SELECT tests.logout();
\pset format unaligned
\pset tuples_only on
\o :check_out
\ir ../storage_policies_check.sql
\o
\pset format aligned
\pset tuples_only off
\set check_text `cat :'check_out'`
SELECT tests.assert_eq(pg_temp.check_files(:'check_text', 'round-photos'), :rp_files_before + 1,
  '...and the founder''s check shows it: after posting and deleting a photo, round-photos shows one file more');
DELETE FROM storage.objects WHERE bucket_id = 'round-photos' AND name = :'alice' || '/round-10.jpg';
\ir ../storage_policies.sql
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb, 'pasting the file again repairs a changed rule');


-- ----------------------------------------------------------------------------
-- 6. A busy photo table: it stops after 3 seconds, changing nothing
--    (needs dblink)
-- ----------------------------------------------------------------------------
SELECT set_config('storage_test.connstr',
  format('host=localhost port=%s dbname=%s user=%s', current_setting('port'), current_database(), current_user), false);
DO $probe$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS dblink;
    PERFORM dblink_connect('probe', current_setting('storage_test.connstr'));
    PERFORM dblink_disconnect('probe');
    PERFORM set_config('storage_test.dblink', 'on', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'test_storage_10: dblink can''t be used here (%), so the busy-table case was NOT tested', SQLERRM;
    PERFORM set_config('storage_test.dblink', 'off', false);
  END;
END $probe$;
SELECT current_setting('storage_test.dblink') AS have_dblink \gset

\if :have_dblink
\ir ../storage_policies_rollback.sql
SELECT pg_temp.state() AS state_busy \gset
-- another session is uploading (it holds the lock an insert takes)
SELECT dblink_connect('busy', current_setting('storage_test.connstr'));
SELECT dblink_exec('busy', 'BEGIN');
SELECT dblink_exec('busy', 'LOCK TABLE storage.objects IN ROW EXCLUSIVE MODE');
SELECT clock_timestamp() AS busy_start \gset
\set ON_ERROR_STOP 0
\ir ../storage_policies.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_true(clock_timestamp() - :'busy_start'::timestamptz BETWEEN interval '2.5 seconds' AND interval '30 seconds',
  'it waited about 3 seconds');
SELECT tests.assert_eq(pg_temp.state(), :'state_busy'::jsonb,
  'the photo table busy for 3 seconds: the file stops and changes nothing');
SELECT dblink_exec('busy', 'ROLLBACK');
SELECT dblink_disconnect('busy');
\ir ../storage_policies.sql
SELECT tests.assert_eq(pg_temp.rules(), :'rules_fixed'::jsonb, 'run again once it isn''t busy: the fix is in');

-- the rollback stops the same way
SELECT pg_temp.state() AS state_busy \gset
SELECT dblink_connect('busy', current_setting('storage_test.connstr'));
SELECT dblink_exec('busy', 'BEGIN');
SELECT dblink_exec('busy', 'LOCK TABLE storage.objects IN ROW EXCLUSIVE MODE');
\set ON_ERROR_STOP 0
\ir ../storage_policies_rollback.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_busy'::jsonb, 'the rollback also stops on a busy table, changing nothing');
SELECT dblink_exec('busy', 'ROLLBACK');
SELECT dblink_disconnect('busy');
\endif

\set check_cleanup `rm -f :'check_out'`
