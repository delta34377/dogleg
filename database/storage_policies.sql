-- ============================================================================
-- Dogleg — Photo storage rules (2026-12, SECURITY-9)
-- ============================================================================
-- WHAT THIS FIXES
--   Golfers' pictures live in Supabase Storage, in two public "buckets":
--   round-photos (the photo on a round) and profile-pictures. Until now
--   round-photos let ANYONE who has the app's public key (it ships inside
--   the web app, so anyone at all), signed in or not:
--     * delete any golfer's round photo,
--     * upload any picture into it, even under another golfer's name, and
--     * list every file name in it. The names hold golfers' account ids and
--       upload times, and a private round's photo would be on that list too.
--   profile-pictures was already safe for changes (only the owner can
--   upload, replace or delete), but anyone could list its file names too.
--
-- WHAT THIS CHANGES (the access rules on storage.objects)
--   round-photos: the three open rules ("Anyone can delete", "Anyone can
--     upload", "Public Access") are removed. Four new rules let a SIGNED-IN
--     golfer upload, see, replace and delete files in THEIR OWN folder
--     (<their account id>/...), and in no one else's. (Every account has
--     its own folder; that is how the app works.) Signed-out visitors get
--     no rule at all.
--   profile-pictures: the two "viewing" rules (any visitor, and any
--     signed-in golfer, could list the whole bucket) are replaced by one
--     that lets a signed-in golfer see only their own folder. Removing an
--     old profile picture needs that, and nothing needs more. Its upload,
--     replace and delete rules are not touched.
--
-- WHAT DOES NOT CHANGE
--   * Pictures stay public by web address, so the feed, round pages,
--     profile pictures, link previews and the share picture keep working.
--     (A public bucket serves a file by its address without any rule.)
--     So a picture is still visible to anyone who has its exact address:
--     the fix stops people FINDING addresses by listing, and addresses
--     someone listed before the fix still work.
--   * The app. It only ever uploads to and removes from the signed-in
--     golfer's own folder, so golfers notice nothing. No app change.
--   * No file is deleted, moved or changed, and the buckets' settings
--     (public, size and type limits) stay as they are. Tighter limits are
--     set in the dashboard (see the end of this file).
--   * A few old photos sit at the top of round-photos, outside any folder.
--     They stay public by address; from now on only the Storage dashboard
--     can delete them.
--
-- HOW TO RUN (details, checks and rollback: database/README.md, section
-- "Photo storage rules (December 2026)")
--   Supabase dashboard -> SQL Editor -> New query -> paste this ENTIRE file
--   -> Run. Any time, in any order with the other files. Supabase may first
--   warn that the query is destructive: that is the old rules being removed
--   and the self-test's made-up files. Confirm and run it; no real photo is
--   deleted. One transaction: ANY red error means NOTHING changed. Safe to
--   re-run. Before it commits, it tries the new rules with two made-up
--   golfers and made-up files (all undone; no real file is touched). It ends
--   with a small report whose last line is "photo storage rules | ok". Then
--   paste storage_policies_check.sql (read-only): its first line must say
--   PASS. You do NOT need to re-run security_hardening.sql afterwards: no
--   table or column of the app changes.
--
-- ROLLBACK: paste database/storage_policies_rollback.sql. It puts back the
-- exact rules production had on 2026-12-04, holes included.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_storage_report;
CREATE TEMP TABLE dogleg_storage_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);


-- ============================================================================
-- PREFLIGHT — stop, changing nothing, if this isn't the database we expect
-- ============================================================================
DO $prereq$
DECLARE
  r         record;
  v_unknown text;
BEGIN
  IF to_regclass('storage.objects') IS NULL
     OR to_regclass('storage.buckets') IS NULL
     OR to_regprocedure('storage.foldername(text)') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. This database has no Supabase Storage; run it in the Dogleg project''s SQL editor.';
  END IF;

  -- Pictures are shown by their public address, so both buckets must be public
  IF (SELECT count(*) FROM storage.buckets
      WHERE id IN ('round-photos', 'profile-pictures') AND public IS TRUE) <> 2 THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. The round-photos and profile-pictures buckets must both exist and be public (Storage -> the bucket -> Edit bucket). Check them, then run this file again.';
  END IF;

  -- The folder rule relies on storage.foldername keeping the folder part only
  IF (storage.foldername('a/b.jpg'))[1] IS DISTINCT FROM 'a'
     OR (storage.foldername('b.jpg'))[1] IS NOT NULL THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. storage.foldername() does not work as expected. Send the developer the result of storage_policies_check.sql.';
  END IF;

  -- The rules this file removes by name must be the ones it means to remove
  FOR r IN
    SELECT policyname::text AS name,
           coalesce(qual, '') || ' ' || coalesce(with_check, '') AS cond,
           CASE WHEN policyname IN ('Anyone can delete', 'Anyone can upload', 'Public Access')
                THEN 'round-photos' ELSE 'profile-pictures' END AS bucket
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('Anyone can delete', 'Anyone can upload', 'Public Access',
                         'Allow authenticated viewing 1skn4k9_0', 'Allow public viewing 1skn4k9_0')
  LOOP
    IF position('''' || r.bucket || '''' IN r.cond) = 0
       OR position('''' || CASE r.bucket WHEN 'round-photos' THEN 'profile-pictures' ELSE 'round-photos' END || '''' IN r.cond) > 0 THEN
      RAISE EXCEPTION 'storage_policies.sql: nothing was changed. The storage rule "%" is not the one this file expects to replace. Send the developer the result of storage_policies_check.sql.', r.name;
    END IF;
  END LOOP;

  -- Every rule on storage.objects must be one this file knows: the 8 of
  -- 2026-12-04 or the 5 it adds. Any other rule could open the photos again
  -- (even one that names another bucket, or no bucket), so it stops.
  SELECT string_agg('"' || policyname || '"', ', ' ORDER BY policyname) INTO v_unknown
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname NOT IN ('Anyone can delete', 'Anyone can upload', 'Public Access',
                           'Allow authenticated deletes 1skn4k9_0', 'Allow authenticated updates 1skn4k9_0',
                           'Allow authenticated uploads 1skn4k9_0', 'Allow authenticated viewing 1skn4k9_0',
                           'Allow public viewing 1skn4k9_0',
                           'dogleg_round_photos_insert_own', 'dogleg_round_photos_select_own',
                           'dogleg_round_photos_update_own', 'dogleg_round_photos_delete_own',
                           'dogleg_profile_pictures_select_own');
  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. There is a storage rule this file does not know: %. Send the developer this message and the result of storage_policies_check.sql.', v_unknown;
  END IF;
END $prereq$;


-- ============================================================================
-- BUSY CHECK
--   Changing a rule needs the photo table to itself for a moment, so
--   uploads and photo views wait for this file (well under a second). If
--   the table is busy for more than 3 seconds, the whole file stops,
--   changing nothing.
-- ============================================================================
DO $lock$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  BEGIN
    -- The lock CREATE/DROP POLICY takes; kept until the file commits
    LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. Photo storage was busy; run this file again in a minute.';
  END;
  PERFORM set_config('lock_timeout', v_old_timeout, true);
END $lock$;


-- ============================================================================
-- PART 1 — round-photos: signed-in golfers, their own folder only
--   The app uploads to "<account id>/<round id>.jpg" (or
--   "<account id>/<round id>-<tag>.jpg" for a photo added later); older
--   photos are "<account id>/<number>.jpeg". The Storage server checks:
--     upload            -> INSERT
--     upload again over the same name (the app's retry) -> INSERT, SELECT, UPDATE
--     remove            -> DELETE and SELECT (without SELECT a remove is
--                          silently skipped)
--     list              -> SELECT
--   Showing a photo by its address needs no rule (the bucket is public).
--   (storage.foldername(name))[1] is the first folder of the file name, and
--   NULL for a file outside any folder, so such a file matches no rule.
-- ============================================================================
INSERT INTO dogleg_storage_report (item, result)
SELECT 'round photos: open rules removed',
       CASE WHEN count(*) = 0 THEN 'ok (already gone)' ELSE 'removed ' || count(*) END
FROM pg_catalog.pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname IN ('Anyone can delete', 'Anyone can upload', 'Public Access');

DROP POLICY IF EXISTS "Anyone can delete" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can upload" ON storage.objects;
DROP POLICY IF EXISTS "Public Access" ON storage.objects;

DROP POLICY IF EXISTS dogleg_round_photos_insert_own ON storage.objects;
CREATE POLICY dogleg_round_photos_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'round-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS dogleg_round_photos_select_own ON storage.objects;
CREATE POLICY dogleg_round_photos_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'round-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS dogleg_round_photos_update_own ON storage.objects;
CREATE POLICY dogleg_round_photos_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'round-photos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'round-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS dogleg_round_photos_delete_own ON storage.objects;
CREATE POLICY dogleg_round_photos_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'round-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

INSERT INTO dogleg_storage_report (item, result)
VALUES ('round photos: own-folder rules', 'upload, see, replace, delete (signed-in golfers only)');


-- ============================================================================
-- PART 2 — profile-pictures: nobody can list other golfers' files
--   Before: any visitor and any signed-in golfer could list the whole
--   bucket. The app never lists; it only removes an old picture from the
--   golfer's own folder, which needs SELECT on that folder. Upload, replace
--   and delete ("Allow authenticated uploads/updates/deletes 1skn4k9_0")
--   are already own-folder only and are not touched.
-- ============================================================================
INSERT INTO dogleg_storage_report (item, result)
SELECT 'profile pictures: listing rules removed',
       CASE WHEN count(*) = 0 THEN 'ok (already gone)' ELSE 'removed ' || count(*) END
FROM pg_catalog.pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname IN ('Allow authenticated viewing 1skn4k9_0', 'Allow public viewing 1skn4k9_0');

DROP POLICY IF EXISTS "Allow authenticated viewing 1skn4k9_0" ON storage.objects;
DROP POLICY IF EXISTS "Allow public viewing 1skn4k9_0" ON storage.objects;

DROP POLICY IF EXISTS dogleg_profile_pictures_select_own ON storage.objects;
CREATE POLICY dogleg_profile_pictures_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text);

INSERT INTO dogleg_storage_report (item, result)
VALUES ('profile pictures: own-folder viewing', 'ok');


-- ============================================================================
-- PART 3 — Self-test, before anything is committed
--   Acts as the Storage server does for each request (switching to the
--   visitor or signed-in role, with that golfer's login details), on
--   made-up files of two made-up golfers, and checks every rule above. All
--   of it is undone at the end, whatever happens (the files never reach
--   Storage, and no real golfer's file is changed or deleted). Any failure
--   stops the whole file, changing nothing.
-- ============================================================================
DO $selftest$
DECLARE
  v_me     text := current_user;
  v_golfer uuid := gen_random_uuid();   -- a made-up golfer (no account)
  v_other  uuid := gen_random_uuid();   -- a second made-up golfer
  v_stem   text := 'dogleg-selftest-' || replace(gen_random_uuid()::text, '-', '');
  v_photo  text;
  v_root   text;
  v_name   text;
  v_odd    text;
  v_checks int := 0;
  v_failed text[] := ARRAY[]::text[];
  n        bigint;
BEGIN
  v_photo := v_golfer::text || '/' || v_stem || '.jpg';   -- in the golfer's folder
  v_root  := v_stem || '.jpg';                            -- outside any folder

  -- 0a. The rules on storage.objects are exactly the 8 this file means:
  --     same names, kinds, roles and conditions (as Postgres prints them;
  --     the same text storage_policies_check.sql compares against). Trying
  --     alone can't see every open rule, for example a DELETE rule without
  --     a matching SELECT rule, or a condition that is only true sometimes.
  v_checks := v_checks + 1;
  WITH own(bucket, cond) AS (
    SELECT b, format('((bucket_id = %L::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))', b)
    FROM unnest(ARRAY['round-photos', 'profile-pictures']) AS b
  ),
  expected(policyname, cmd, qual, with_check) AS (
    SELECT 'dogleg_round_photos_insert_own', 'INSERT', NULL, cond FROM own WHERE bucket = 'round-photos'
    UNION ALL SELECT 'dogleg_round_photos_select_own', 'SELECT', cond, NULL FROM own WHERE bucket = 'round-photos'
    UNION ALL SELECT 'dogleg_round_photos_update_own', 'UPDATE', cond, cond FROM own WHERE bucket = 'round-photos'
    UNION ALL SELECT 'dogleg_round_photos_delete_own', 'DELETE', cond, NULL FROM own WHERE bucket = 'round-photos'
    UNION ALL SELECT 'dogleg_profile_pictures_select_own', 'SELECT', cond, NULL FROM own WHERE bucket = 'profile-pictures'
    UNION ALL SELECT 'Allow authenticated deletes 1skn4k9_0', 'DELETE', cond, NULL FROM own WHERE bucket = 'profile-pictures'
    UNION ALL SELECT 'Allow authenticated updates 1skn4k9_0', 'UPDATE', cond, cond FROM own WHERE bucket = 'profile-pictures'
    UNION ALL SELECT 'Allow authenticated uploads 1skn4k9_0', 'INSERT', NULL, cond FROM own WHERE bucket = 'profile-pictures'
  ),
  actual AS (
    SELECT p.policyname::text AS policyname, p.permissive, p.cmd, p.roles,
           regexp_replace(p.qual, '\s+', '', 'g') AS qual,
           regexp_replace(p.with_check, '\s+', '', 'g') AS with_check
    FROM pg_catalog.pg_policies p
    WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
  ),
  matched AS (
    SELECT a.policyname
    FROM actual a JOIN expected e
      ON e.policyname = a.policyname AND a.permissive = 'PERMISSIVE' AND a.cmd = e.cmd
     AND a.roles = ARRAY['authenticated']::name[]
     AND a.qual IS NOT DISTINCT FROM regexp_replace(e.qual, '\s+', '', 'g')
     AND a.with_check IS NOT DISTINCT FROM regexp_replace(e.with_check, '\s+', '', 'g')
  )
  SELECT string_agg(item, ', ' ORDER BY item) INTO v_odd
  FROM (
    SELECT '"' || a.policyname || '"'
           || CASE WHEN a.policyname IN (SELECT policyname FROM expected) THEN ' (changed)' ELSE ' (unknown)' END AS item
    FROM actual a
    WHERE a.policyname NOT IN (SELECT policyname FROM matched)
    UNION ALL
    SELECT '"' || e.policyname || '" (missing)'
    FROM expected e
    WHERE e.policyname NOT IN (SELECT policyname FROM actual)
  ) odd;
  IF v_odd IS NOT NULL THEN
    v_failed := v_failed || ('these storage rules are not the 8 this file means: ' || v_odd
                             || ' (see storage_policies_check.sql)');
  END IF;

  -- 0b. Row-level security is on for storage.objects (without it no rule
  --     applies at all)
  v_checks := v_checks + 1;
  IF NOT coalesce((SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = 'storage.objects'::regclass), false) THEN
    v_failed := v_failed || 'row-level security is off on storage.objects, so no rule applies'::text;
  END IF;

  BEGIN  -- everything in this block is undone at its end
    -- Made-up files, written as the table's owner (the rules don't apply to it)
    INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES
      ('round-photos', v_photo, v_golfer, v_golfer::text),
      ('round-photos', v_root, NULL, NULL),
      ('profile-pictures', v_photo, v_golfer, v_golfer::text);
    -- Storage refuses a plain SQL DELETE unless this is set (the Storage
    -- server sets it for its own deletes); without it the delete checks
    -- below would pass for the wrong reason
    PERFORM set_config('storage.allow_delete_query', 'true', true);

    -- 1. A signed-out visitor (the public key alone) -----------------------
    -- (auth.uid() reads the older request.jwt.claim.sub first, so set both)
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claim.role', 'anon', true);
    SET LOCAL ROLE anon;

    v_checks := v_checks + 1;
    SELECT count(*) INTO n FROM storage.objects WHERE bucket_id IN ('round-photos', 'profile-pictures');
    IF n <> 0 THEN v_failed := v_failed || 'a visitor can list files'::text; END IF;

    v_checks := v_checks + 1;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('round-photos', v_golfer::text || '/' || v_stem || '-v.jpg');
      v_failed := v_failed || 'a visitor can upload a round photo'::text;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    v_checks := v_checks + 1;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('round-photos', v_stem || '-v.jpg');
      v_failed := v_failed || 'a visitor can upload outside any folder'::text;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    v_checks := v_checks + 1;
    UPDATE storage.objects SET metadata = '{}'::jsonb
    WHERE bucket_id IN ('round-photos', 'profile-pictures') AND name IN (v_photo, v_root);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN v_failed := v_failed || 'a visitor can replace a file'::text; END IF;

    v_checks := v_checks + 1;
    DELETE FROM storage.objects
    WHERE bucket_id IN ('round-photos', 'profile-pictures') AND name IN (v_photo, v_root);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN v_failed := v_failed || 'a visitor can delete a file'::text; END IF;

    -- 2. Another signed-in golfer -------------------------------------------
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_other::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    SET LOCAL ROLE authenticated;

    v_checks := v_checks + 1;
    SELECT count(*) INTO n FROM storage.objects WHERE bucket_id IN ('round-photos', 'profile-pictures');
    IF n <> 0 THEN v_failed := v_failed || 'a golfer can list other golfers'' files'::text; END IF;

    v_checks := v_checks + 1;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
      VALUES ('round-photos', v_golfer::text || '/' || v_stem || '-o.jpg', v_other, v_other::text);
      v_failed := v_failed || 'a golfer can upload into another golfer''s folder'::text;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    v_checks := v_checks + 1;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
      VALUES ('round-photos', v_stem || '-o.jpg', v_other, v_other::text);
      v_failed := v_failed || 'a golfer can upload outside their folder'::text;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    v_checks := v_checks + 1;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata, is_versioned)
      VALUES ('round-photos', v_photo, v_other, v_other::text, '{}'::jsonb, true)
      ON CONFLICT (bucket_id, name COLLATE "C") WHERE archived_at IS NULL
      DO UPDATE SET owner = EXCLUDED.owner, owner_id = EXCLUDED.owner_id, metadata = EXCLUDED.metadata
      RETURNING name INTO v_name;
      v_failed := v_failed || 'a golfer can overwrite another golfer''s photo'::text;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    v_checks := v_checks + 1;
    UPDATE storage.objects SET metadata = '{}'::jsonb
    WHERE bucket_id IN ('round-photos', 'profile-pictures') AND name IN (v_photo, v_root);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN v_failed := v_failed || 'a golfer can change another golfer''s file'::text; END IF;

    v_checks := v_checks + 1;
    DELETE FROM storage.objects
    WHERE bucket_id IN ('round-photos', 'profile-pictures') AND name IN (v_photo, v_root);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN v_failed := v_failed || 'a golfer can delete another golfer''s file'::text; END IF;

    -- moving one of their own files into another golfer's folder
    v_checks := v_checks + 1;
    INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
    VALUES ('round-photos', v_other::text || '/' || v_stem || '.jpg', v_other, v_other::text);
    BEGIN
      UPDATE storage.objects SET name = v_golfer::text || '/' || v_stem || '-m.jpg'
      WHERE bucket_id = 'round-photos' AND name = v_other::text || '/' || v_stem || '.jpg';
      GET DIAGNOSTICS n = ROW_COUNT;
      IF n <> 0 THEN
        v_failed := v_failed || 'a golfer can move a file into another golfer''s folder'::text;
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- 3. The golfer, in their own folder (what the app does) -----------------
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_golfer, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_golfer::text, true);

    v_checks := v_checks + 1;
    SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'round-photos';
    IF n <> 1 THEN v_failed := v_failed || 'a golfer sees more or less than their own round photos'::text; END IF;

    v_checks := v_checks + 1;
    SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'profile-pictures';
    IF n <> 1 THEN v_failed := v_failed || 'a golfer sees more or less than their own profile pictures'::text; END IF;

    v_checks := v_checks + 1;   -- posting a round with a photo (upload, upsert off)
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
      VALUES ('round-photos', v_golfer::text || '/' || v_stem || '-2.jpg', v_golfer, v_golfer::text);
    EXCEPTION WHEN insufficient_privilege THEN
      v_failed := v_failed || 'a golfer can''t upload a round photo'::text;
    END;

    v_checks := v_checks + 1;   -- the app's retry over the same name (upsert on)
    v_name := NULL;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata, is_versioned)
      VALUES ('round-photos', v_photo, v_golfer, v_golfer::text, '{}'::jsonb, true)
      ON CONFLICT (bucket_id, name COLLATE "C") WHERE archived_at IS NULL
      DO UPDATE SET owner = EXCLUDED.owner, owner_id = EXCLUDED.owner_id, metadata = EXCLUDED.metadata
      RETURNING name INTO v_name;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    IF v_name IS DISTINCT FROM v_photo THEN
      v_failed := v_failed || 'a golfer can''t upload again over their own photo'::text;
    END IF;

    v_checks := v_checks + 1;   -- deleting a round, or changing its photo (remove)
    DELETE FROM storage.objects
    WHERE bucket_id = 'round-photos' AND name COLLATE "C" = ANY (ARRAY[v_photo]) AND archived_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN v_failed := v_failed || 'a golfer can''t remove their own round photo'::text; END IF;

    v_checks := v_checks + 1;   -- a file outside any folder stays put
    DELETE FROM storage.objects WHERE bucket_id = 'round-photos' AND name = v_root;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN v_failed := v_failed || 'a golfer can delete a file outside their folder'::text; END IF;

    v_checks := v_checks + 1;   -- a new profile picture
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
      VALUES ('profile-pictures', v_golfer::text || '/' || v_stem || '-2.jpg', v_golfer, v_golfer::text);
    EXCEPTION WHEN insufficient_privilege THEN
      v_failed := v_failed || 'a golfer can''t upload a profile picture'::text;
    END;

    v_checks := v_checks + 1;   -- ...then removing the old one
    DELETE FROM storage.objects
    WHERE bucket_id = 'profile-pictures' AND name COLLATE "C" = ANY (ARRAY[v_photo]) AND archived_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN v_failed := v_failed || 'a golfer can''t remove their old profile picture'::text; END IF;

    RAISE EXCEPTION 'dogleg_storage_selftest_undo';   -- undo everything above
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'dogleg_storage_selftest_undo' THEN
      v_failed := v_failed || ('it stopped with ' || SQLSTATE || ' ' || SQLERRM);
    END IF;
  END;

  -- The undo also put back the role and settings this block changed
  IF current_user <> v_me THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. The self-test could not switch back to %.', v_me;
  END IF;
  IF cardinality(v_failed) > 0 THEN
    RAISE EXCEPTION 'storage_policies.sql: nothing was changed. The self-test failed: %. Send the developer this message and the result of storage_policies_check.sql.',
      array_to_string(v_failed, '; ');
  END IF;

  INSERT INTO dogleg_storage_report (item, result)
  VALUES ('self-test', format('ok (%s checks, made-up files, all undone)', v_checks));
END $selftest$;

INSERT INTO dogleg_storage_report (item, result) VALUES ('photo storage rules', 'ok');

COMMIT;

SELECT item, result FROM dogleg_storage_report ORDER BY n;


-- ============================================================================
-- TIGHTER UPLOAD LIMITS — set them in the DASHBOARD, the same day (nothing
-- below runs: every line starts with --)
--   Any signed-in account may upload pictures into its own folder (that is
--   how the app works). These limits keep those uploads to small pictures.
--   The app only ever uploads JPEG pictures: round photos are re-encoded to
--   about 1 MB, profile pictures to a small 500-pixel JPEG. The limits make
--   Storage refuse anything else on NEW uploads; files already there are
--   not touched.
--   Founder: Storage -> round-photos -> Edit bucket -> restrict file size to
--   5 MB, allowed MIME types "image/jpeg, image/png, image/webp" -> Save.
--   Then the same for profile-pictures with 1 MB. To undo, put back the
--   values on the last two lines below.
--   Developer (the same, in SQL; Supabase prefers the dashboard or the
--   Storage API for bucket settings):
--
-- update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] where id = 'round-photos';
-- update storage.buckets set file_size_limit = 1048576, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] where id = 'profile-pictures';
--
--   To undo them (the values on 2026-12-04):
-- update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic'] where id = 'round-photos';
-- update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'] where id = 'profile-pictures';
-- ============================================================================
