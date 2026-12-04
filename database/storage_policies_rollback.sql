-- ============================================================================
-- Dogleg — Photo storage rules: ROLLBACK (2026-12, SECURITY-9)
-- ============================================================================
-- WHAT THIS DOES
--   Undoes storage_policies.sql. It puts back the exact storage rules
--   production had on 2026-12-04 (the same 8 names, roles and conditions)
--   and removes the 5 rules storage_policies.sql added.
--
--   WARNING: this REOPENS the holes. Anyone with the app's public key can
--   again delete or upload round photos and list every file name in both
--   buckets. Use it only if the app's photos break after the fix, and tell
--   the developer.
--
-- WHAT IT DOES NOT CHANGE
--   No file is deleted, moved or changed. The buckets' settings are not
--   touched (if you set the tighter upload limits, the end of
--   storage_policies.sql says how to undo them). Rules on storage.objects
--   with any other name are left alone.
--
-- HOW TO RUN
--   Supabase dashboard -> SQL Editor -> New query -> paste this ENTIRE file
--   -> Run. Supabase may first warn that the query is destructive (it
--   removes rules; no file is deleted): confirm to run it. One transaction:
--   ANY red error means NOTHING changed. Safe to re-run. It ends with a
--   small report whose last line is
--   "photo storage rules (rolled back) | ok". storage_policies_check.sql then
--   says FAIL (the old rules are back), which is expected.
--   To fix it again later, paste storage_policies.sql again.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_storage_rollback_report;
CREATE TEMP TABLE dogleg_storage_rollback_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

DO $prereq$
BEGIN
  IF to_regclass('storage.objects') IS NULL
     OR to_regprocedure('storage.foldername(text)') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'storage_policies_rollback.sql: nothing was changed. This database has no Supabase Storage; run it in the Dogleg project''s SQL editor.';
  END IF;
END $prereq$;

-- Changing a rule needs the photo table to itself for a moment. If it is
-- busy for more than 3 seconds, the whole file stops, changing nothing.
DO $lock$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  BEGIN
    LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    RAISE EXCEPTION 'storage_policies_rollback.sql: nothing was changed. Photo storage was busy; run this file again in a minute.';
  END;
  PERFORM set_config('lock_timeout', v_old_timeout, true);
END $lock$;

-- The rules storage_policies.sql added
INSERT INTO dogleg_storage_rollback_report (item, result)
SELECT 'rules from storage_policies.sql removed', count(*)::text
FROM pg_catalog.pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname IN ('dogleg_round_photos_insert_own', 'dogleg_round_photos_select_own',
                     'dogleg_round_photos_update_own', 'dogleg_round_photos_delete_own',
                     'dogleg_profile_pictures_select_own');

DROP POLICY IF EXISTS dogleg_round_photos_insert_own ON storage.objects;
DROP POLICY IF EXISTS dogleg_round_photos_select_own ON storage.objects;
DROP POLICY IF EXISTS dogleg_round_photos_update_own ON storage.objects;
DROP POLICY IF EXISTS dogleg_round_photos_delete_own ON storage.objects;
DROP POLICY IF EXISTS dogleg_profile_pictures_select_own ON storage.objects;

-- round-photos, as on 2026-12-04: open to everyone (role "public")
DROP POLICY IF EXISTS "Anyone can delete" ON storage.objects;
CREATE POLICY "Anyone can delete" ON storage.objects
  FOR DELETE TO public USING (bucket_id = 'round-photos');
DROP POLICY IF EXISTS "Anyone can upload" ON storage.objects;
CREATE POLICY "Anyone can upload" ON storage.objects
  FOR INSERT TO public WITH CHECK (bucket_id = 'round-photos');
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
CREATE POLICY "Public Access" ON storage.objects
  FOR SELECT TO public USING (bucket_id = 'round-photos');

-- profile-pictures, as on 2026-12-04 (the three change rules were never
-- touched by storage_policies.sql; they are re-made here identically so the
-- result is exactly the old set even if one went missing)
DROP POLICY IF EXISTS "Allow authenticated deletes 1skn4k9_0" ON storage.objects;
CREATE POLICY "Allow authenticated deletes 1skn4k9_0" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Allow authenticated updates 1skn4k9_0" ON storage.objects;
CREATE POLICY "Allow authenticated updates 1skn4k9_0" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Allow authenticated uploads 1skn4k9_0" ON storage.objects;
CREATE POLICY "Allow authenticated uploads 1skn4k9_0" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'profile-pictures' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Allow authenticated viewing 1skn4k9_0" ON storage.objects;
CREATE POLICY "Allow authenticated viewing 1skn4k9_0" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'profile-pictures');
DROP POLICY IF EXISTS "Allow public viewing 1skn4k9_0" ON storage.objects;
CREATE POLICY "Allow public viewing 1skn4k9_0" ON storage.objects
  FOR SELECT TO anon USING (bucket_id = 'profile-pictures');

DO $check$
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname IN ('Anyone can delete', 'Anyone can upload', 'Public Access',
                           'Allow authenticated deletes 1skn4k9_0', 'Allow authenticated updates 1skn4k9_0',
                           'Allow authenticated uploads 1skn4k9_0', 'Allow authenticated viewing 1skn4k9_0',
                           'Allow public viewing 1skn4k9_0')) <> 8 THEN
    RAISE EXCEPTION 'storage_policies_rollback.sql: nothing was changed. The old rules did not all come back.';
  END IF;
END $check$;

INSERT INTO dogleg_storage_rollback_report (item, result)
VALUES ('rules of 2026-12-04 put back', '8 (round photos are open to anyone again)'),
       ('photo storage rules (rolled back)', 'ok');

COMMIT;

SELECT item, result FROM dogleg_storage_rollback_report ORDER BY n;
