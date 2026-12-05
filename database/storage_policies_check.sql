-- ============================================================================
-- Dogleg — Photo storage rules: CHECK (2026-12, SECURITY-9). Read-only.
-- ============================================================================
-- Run it after storage_policies.sql (or any time): Supabase dashboard ->
-- SQL Editor -> New query -> paste this ENTIRE file -> Run. It changes
-- nothing and shows no golfer's data: only the access rules on the storage
-- tables, the two buckets' settings and how many files each bucket holds.
--
-- The first line says PASS or FAIL:
--   PASS  the rules are exactly the fixed ones (8 rules): signed-in golfers
--         can upload, see, replace and delete only in their own folder;
--         visitors have no rule; row-level security is on; both buckets
--         are public.
--   FAIL  each problem is listed under it, for example "still there:
--         anyone can delete round photos" (the fix isn't in, or was rolled
--         back), "missing: ..." or "a rule this fix does not know: ...".
-- Then one line per rule and one per bucket. A bucket line also says how
-- many files the bucket holds: run the check before and after trying the
-- app (database/README.md, "How to check it worked") to see that removing
-- a photo really removes the file.
-- ============================================================================

WITH own(bucket, cond) AS (
  VALUES
    ('round-photos',
     '((bucket_id = ''round-photos''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))'),
    ('profile-pictures',
     '((bucket_id = ''profile-pictures''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))')
),
rp AS (SELECT cond FROM own WHERE bucket = 'round-photos'),
pp AS (SELECT cond FROM own WHERE bucket = 'profile-pictures'),
expected(policyname, cmd, roles, qual, with_check, meaning) AS (
  SELECT 'dogleg_round_photos_insert_own', 'INSERT', '{authenticated}', NULL, rp.cond,
         'golfers can upload round photos to their own folder' FROM rp
  UNION ALL SELECT 'dogleg_round_photos_select_own', 'SELECT', '{authenticated}', rp.cond, NULL,
         'golfers can see (and so remove) their own round photos' FROM rp
  UNION ALL SELECT 'dogleg_round_photos_update_own', 'UPDATE', '{authenticated}', rp.cond, rp.cond,
         'golfers can replace their own round photos' FROM rp
  UNION ALL SELECT 'dogleg_round_photos_delete_own', 'DELETE', '{authenticated}', rp.cond, NULL,
         'golfers can delete their own round photos' FROM rp
  UNION ALL SELECT 'dogleg_profile_pictures_select_own', 'SELECT', '{authenticated}', pp.cond, NULL,
         'golfers can see (and so remove) their own profile pictures' FROM pp
  UNION ALL SELECT 'Allow authenticated deletes 1skn4k9_0', 'DELETE', '{authenticated}', pp.cond, NULL,
         'golfers can delete their own profile pictures' FROM pp
  UNION ALL SELECT 'Allow authenticated updates 1skn4k9_0', 'UPDATE', '{authenticated}', pp.cond, pp.cond,
         'golfers can replace their own profile pictures' FROM pp
  UNION ALL SELECT 'Allow authenticated uploads 1skn4k9_0', 'INSERT', '{authenticated}', NULL, pp.cond,
         'golfers can upload profile pictures to their own folder' FROM pp
),
raw AS (
  SELECT p.policyname::text AS policyname, p.permissive, p.cmd, p.roles::text AS roles,
         p.qual, p.with_check,
         regexp_replace(p.qual, '\s+', '', 'g') AS q,
         regexp_replace(p.with_check, '\s+', '', 'g') AS w,
         substring(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')
                   FROM 'bucket_id = ''([^'']+)''') AS bucket
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
),
-- What a rule allows, in words. "own folder only" and "whole bucket" only
-- when every condition of the rule is exactly that (as Postgres prints it);
-- anything else is "other condition", to be read by a developer.
actual AS (
  SELECT r.*,
         coalesce(r.bucket, 'no single bucket') AS bucket_label,
         CASE
           WHEN r.bucket IS NULL THEN 'other condition (read the rule)'
           WHEN coalesce(r.q, o.c) = o.c AND coalesce(r.w, o.c) = o.c THEN 'own folder only'
           WHEN coalesce(r.q, wb.c) = wb.c AND coalesce(r.w, wb.c) = wb.c THEN 'whole bucket'
           ELSE 'other condition (read the rule)'
         END AS scope
  FROM raw r
  CROSS JOIN LATERAL (
    SELECT regexp_replace(format('((bucket_id = %L::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))',
                                 r.bucket), '\s+', '', 'g') AS c) o
  CROSS JOIN LATERAL (
    SELECT regexp_replace(format('(bucket_id = %L::text)', r.bucket), '\s+', '', 'g') AS c) wb
),
problems(item, detail) AS (
  SELECT e.policyname, 'missing: ' || e.meaning
  FROM expected e
  WHERE NOT EXISTS (SELECT 1 FROM actual a WHERE a.policyname = e.policyname)
  UNION ALL
  SELECT e.policyname, 'not as expected: it should be "' || e.meaning || '"'
  FROM expected e JOIN actual a ON a.policyname = e.policyname
  WHERE a.permissive <> 'PERMISSIVE' OR a.cmd <> e.cmd OR a.roles <> e.roles
     OR a.q IS DISTINCT FROM regexp_replace(e.qual, '\s+', '', 'g')
     OR a.w IS DISTINCT FROM regexp_replace(e.with_check, '\s+', '', 'g')
  UNION ALL
  SELECT a.policyname,
         CASE a.policyname
           WHEN 'Anyone can delete' THEN 'still there: anyone can delete round photos'
           WHEN 'Anyone can upload' THEN 'still there: anyone can upload round photos'
           WHEN 'Public Access' THEN 'still there: anyone can list round photo names'
           WHEN 'Allow public viewing 1skn4k9_0' THEN 'still there: visitors can list profile picture names'
           WHEN 'Allow authenticated viewing 1skn4k9_0' THEN 'still there: any signed-in golfer can list profile picture names'
           ELSE 'a rule this fix does not know (' || a.cmd || ' for ' || a.roles || ', ' || a.bucket_label
                || ', ' || a.scope || '): check what it allows'
         END
  FROM actual a
  WHERE NOT EXISTS (SELECT 1 FROM expected e WHERE e.policyname = a.policyname)
  UNION ALL
  SELECT v.id, 'bucket missing or not public: pictures would not show'
  FROM (VALUES ('round-photos'), ('profile-pictures')) AS v(id)
  WHERE NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = v.id AND b.public IS TRUE)
  UNION ALL
  SELECT 'storage.' || c.relname,
         'row-level security is off: '
         || CASE c.relname WHEN 'objects' THEN 'no rule applies, so anyone can list, upload and delete files'
                           ELSE 'anyone could change the buckets'' settings' END
  FROM pg_catalog.pg_class c
  WHERE c.oid IN ('storage.objects'::regclass, 'storage.buckets'::regclass) AND NOT c.relrowsecurity
  UNION ALL
  SELECT p.policyname::text,
         'a rule on the buckets themselves (' || p.cmd || ' for ' || p.roles::text || '): check what it allows'
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage' AND p.tablename = 'buckets'
),
lines AS (
  SELECT 0::bigint AS n, 'RESULT' AS what,
         CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END AS item,
         CASE WHEN count(*) = 0
              THEN 'The photo storage rules are the fixed ones: signed-in golfers, own folder only (8 rules).'
              ELSE count(*) || ' problem(s), listed below.' END AS detail
  FROM problems
  UNION ALL
  SELECT 100 + row_number() OVER (ORDER BY item, detail), 'problem', item, detail
  FROM problems
  UNION ALL
  SELECT 1000 + row_number() OVER (ORDER BY a.bucket_label, a.cmd, a.policyname), 'rule', a.policyname,
         a.cmd || ' for ' || a.roles || ': ' || a.bucket_label || ', ' || a.scope
         || CASE WHEN a.permissive <> 'PERMISSIVE' THEN ' (restrictive)' ELSE '' END
  FROM actual a
  UNION ALL
  SELECT 2000 + row_number() OVER (ORDER BY b.id), 'bucket', b.id,
         CASE WHEN b.public THEN 'public' ELSE 'NOT public' END
         || ', ' || f.files || CASE WHEN f.files = 1 THEN ' file' ELSE ' files' END
         || ', size limit '
         || coalesce(trim_scale(round(b.file_size_limit / 1048576.0, 1))::text || ' MB', 'none')
         || ', types ' || coalesce(array_to_string(b.allowed_mime_types, ' '), 'any')
  FROM storage.buckets b
  CROSS JOIN LATERAL (SELECT count(*) AS files FROM storage.objects o WHERE o.bucket_id = b.id) f
  WHERE b.id IN ('round-photos', 'profile-pictures')
)
SELECT what, item, detail FROM lines ORDER BY n;
