-- ============================================================================
-- test_growth_81_year_wrap.sql — Year wrap v2: get_year_wrap(year, tz)
-- (database/year_wrap.sql)
-- ============================================================================
-- * The v1 keys are get_year_recap's, byte for byte; all new data is under
--   "wrap" (version 2).
-- * Errors: 42501 signed out, anon can't call it, 22023 for a bad year.
--   The time zone: only a real one is used (else America/New_York); it
--   decides "today" and the January default, nothing else.
-- * Whose rounds: only the caller's, never a hidden one, private ones
--   flagged; 31 December before and 1 January after are out.
-- * Hole slots: a nine-hole course played twice (pars and lengths repeat,
--   no stroke index), one nine on a nine-hole course, a course's card from
--   a full card before a nine, an 18-hole course with 9 pars (not a nine), the old
--   all-4s placeholder card, a legacy 9-slot score array, scores 0 and 25,
--   the real par (hole by hole, a nine typed as a total, a course's total
--   par, never v1's default 72), yards (metres converted, tee_data when
--   the tees row is missing, implausible lengths dropped).
-- * Clubs: a 27-hole club is one club, 0,0 and out-of-range coordinates
--   are null, a custom course has no coordinates, at most 40 clubs and 40
--   courses (the most played); a custom course's typed state and name
--   come from its public rounds when it has any (its course row's names
--   too).
-- * The handicap series: one point per rated date, each the stats
--   engine's index after that day, null points dropped, plus handicaps
--   kept (negative).
-- * Per-round fields, tenure, an empty year.
-- * The video switch: on by default, the kill switch, garbage, a missing
--   row, admins always on, a re-paste never turns it back on.
-- * Security: SECURITY DEFINER with a pinned search_path, still works after
--   security_hardening.sql is re-run; claim and partner rows change nothing;
--   no other golfer, caption, another golfer's photo or time of day in the
--   wrap. A round's own photo is in it (the film's "My year in photos"),
--   a private round's too; never a hidden round's; a blank one is null.
-- * The self-test: counts golfer-years, restores the sign-in settings,
--   stops with "nothing was changed" when something breaks, owner only.
-- * Missing or odd columns (dropped tee/course/club columns, odd tee_data,
--   junk stroke indexes): no error, just nulls.
-- The recap year is LAST year, so every date is in the past whenever this
-- runs. Rows are written with triggers off (session_replication_role =
-- replica) so the test controls every computed value.
-- ============================================================================

SELECT extract(year FROM current_date)::int AS cy \gset
SELECT :cy - 1 AS ry, :cy - 2 AS py \gset

SELECT tests.create_user('me@wrap.test')     AS me     \gset
SELECT tests.create_user('other@wrap.test')  AS other  \gset
SELECT tests.create_user('cards@wrap.test')  AS cards  \gset
SELECT tests.create_user('newbie@wrap.test') AS newbie \gset
SELECT tests.create_user('plus@wrap.test')   AS plus   \gset
SELECT tests.create_user('clubby@wrap.test') AS clubby \gset
SELECT tests.create_user('empty@wrap.test')  AS empty  \gset
SELECT tests.create_user('admin@wrap.test')  AS admin  \gset
SELECT tests.create_user('nines@wrap.test')  AS nines  \gset
SELECT tests.create_user('farmer@wrap.test') AS farmer \gset
SELECT tests.make_admin(:'admin');

-- Courses (tests.create_course: club "club-<id>", par 72 card 4 4 3 5 4 4 3 5 4
-- twice, stroke index 7 3 15 1 11 5 17 9 13 | 8 4 16 2 12 6 18 10 14, tee
-- "<id>-white" in yards with no hole lengths)
SELECT tests.create_course(c) FROM unnest(ARRAY['yw-a', 'yw-b', 'yw-c1', 'yw-c2', 'yw-m', 'yw-71',
                                                 'yw-zero', 'yw-oor']) AS c;
SELECT tests.create_course('yw-nine', 9);
-- A 27-hole club: two course ids, one club
UPDATE public.courses SET club_id = 'club-yw-c1' WHERE course_id = 'yw-c2';
UPDATE public.clubs SET latitude = 33.45139, longitude = -111.94861, state = 'AZ' WHERE club_id = 'club-yw-a';
UPDATE public.clubs SET latitude = 33.4791, longitude = -112.0871, state = 'Arizona' WHERE club_id = 'club-yw-b';
UPDATE public.clubs SET latitude = 33.5, longitude = -111.9 WHERE club_id = 'club-yw-c1';
UPDATE public.clubs SET latitude = 0, longitude = 0 WHERE club_id = 'club-yw-zero';
UPDATE public.clubs SET latitude = 95, longitude = -112 WHERE club_id = 'club-yw-oor';
UPDATE public.courses SET total_par = 71 WHERE course_id = 'yw-71';
-- A placeholder course row with the custom-course id '-1': custom courses
-- must never pick up its club, coordinates or par
INSERT INTO public.clubs (club_id, club_name, latitude, longitude, state) VALUES ('club-dummy', 'Placeholder Club', 40, -100, 'KS');
INSERT INTO public.courses (course_id, club_id, course_name, num_holes, total_par) VALUES ('-1', 'club-dummy', 'Custom', 18, 72);
UPDATE public.tees SET hole_lengths = ARRAY[412,388,176,540,401,377,165,529,415,402,391,188,551,377,420,171,566,433]
WHERE tee_id = 'yw-a-white';
UPDATE public.tees SET hole_lengths = ARRAY[310,145,520,380,290,170,410,505,330] WHERE tee_id = 'yw-nine-white';
UPDATE public.tees SET measure_unit = 'meters',
       hole_lengths = ARRAY[366,5,2000,350,320,150,480,500,400,360,330,140,470,340,390,160,450,410]
WHERE tee_id = 'yw-m-white';

-- One round, written as the owner with triggers off. p holds rounds
-- columns by name (jsonb_populate_record converts the arrays and tee_data
-- to whatever type the column has in this variant); "mins" orders rounds
-- posted on the same day.
CREATE FUNCTION pg_temp.add_round(p_who text, p_code text, p_day date, p jsonb) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.rounds (user_id, short_code, played_at, course_id, course_name, club_name, state,
                             tee_id, tee_data, total_score, front9, back9, par, holes_played,
                             differential, dogleg_score, strokes_vs_usual, is_private, is_deleted,
                             achievements, scores_by_hole, course_pars, caption, photo_url, created_at)
  SELECT tests.user_id(p_who || '@wrap.test'), p_code, p_day, pr.course_id, pr.course_name, pr.club_name, pr.state,
         pr.tee_id, pr.tee_data, pr.total_score, pr.front9, pr.back9, pr.par, coalesce(pr.holes_played, 18),
         pr.differential, pr.dogleg_score, pr.strokes_vs_usual, coalesce(pr.is_private, false),
         coalesce(pr.is_deleted, false), coalesce(pr.achievements, '[]'), pr.scores_by_hole, pr.course_pars,
         pr.caption, pr.photo_url,
         p_day + time '18:00' + make_interval(mins => coalesce((p ->> 'mins')::int, 0))
  FROM jsonb_populate_record(NULL::public.rounds, p) pr;
END;
$$;

-- The wrap as a signed-in golfer would get it
CREATE FUNCTION pg_temp.wrap_as(p_user uuid, p_year int, p_tz text DEFAULT 'America/Phoenix') RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM tests.login_as(p_user);
  SET LOCAL ROLE authenticated;
  v := public.get_year_wrap(p_year, p_tz);
  RESET ROLE;
  PERFORM tests.logout();
  RETURN v;
END;
$$;

-- One round of a wrap, by its short code
CREATE FUNCTION pg_temp.wround(p_wrap jsonb, p_code text) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT e FROM jsonb_array_elements(p_wrap -> 'wrap' -> 'rounds') AS e WHERE e ->> 'code' = p_code
$$;
-- One course / club of a wrap, by key
CREATE FUNCTION pg_temp.wcourse(p_wrap jsonb, p_key text) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT e FROM jsonb_array_elements(p_wrap -> 'wrap' -> 'courses') AS e WHERE e ->> 'course_key' = p_key
$$;
CREATE FUNCTION pg_temp.wclub(p_wrap jsonb, p_key text) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT e FROM jsonb_array_elements(p_wrap -> 'wrap' -> 'clubs') AS e WHERE e ->> 'club_key' = p_key
$$;

SET session_replication_role = replica;

UPDATE public.profiles SET created_at = make_date(:py, 5, 20) + time '12:00' WHERE id = :'me';

-- ---- me: the year before (the handicap on 1 January comes from these) ----
SELECT pg_temp.add_round('me', 'PY1', make_date(:py, 3, 1),  '{"course_id": "yw-a", "total_score": 95, "differential": 20.0}');
SELECT pg_temp.add_round('me', 'PY2', make_date(:py, 6, 1),  '{"course_id": "yw-a", "total_score": 96, "differential": 22.0}');
SELECT pg_temp.add_round('me', 'PY3', make_date(:py, 9, 1),  '{"course_id": "yw-b", "total_score": 97, "differential": 24.0}');
SELECT pg_temp.add_round('me', 'PY4', make_date(:py, 12, 31), '{"course_id": "yw-b", "total_score": 98, "differential": 26.0}');
SELECT pg_temp.add_round('me', 'PYH', make_date(:py, 7, 1),  '{"course_id": "yw-b", "total_score": 70, "differential": 1.0, "is_deleted": true}');

-- ---- me: the recap year ----
-- MA1: hole by hole (85 = 42 + 43) with the real card and a tee with lengths
SELECT pg_temp.add_round('me', 'MA1', make_date(:ry, 3, 10), jsonb_build_object(
  'course_id', 'yw-a', 'course_name', 'Test Course yw-a', 'club_name', 'Test Club yw-a', 'state', 'AZ',
  'tee_id', 'yw-a-white', 'total_score', 85, 'front9', 42, 'back9', 43, 'par', 72,
  'differential', 18.0, 'dogleg_score', 6.4, 'strokes_vs_usual', 1.0,
  'caption', 'my secret caption', 'photo_url', 'https://photos.example/secret.jpg',
  'achievements', '[{"type": "rounds_milestone", "label": "📅 Round #10"}, {"type": "first_round", "label": "🎉 First round"},
                    {"type": "rounds_milestone", "label": "again"}, {"label": "no type"}, {"type": "🏆 emoji"}, "a string"]'::jsonb,
  'scores_by_hole', '[5,5,3,6,4,5,3,6,5, 4,5,4,6,5,4,4,5,6]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb));
-- MA2: same day, a total with the card, no tee
SELECT pg_temp.add_round('me', 'MA2', make_date(:ry, 3, 10), jsonb_build_object(
  'course_id', 'yw-b', 'course_name', 'Test Course yw-b', 'club_name', 'Test Club yw-b', 'total_score', 90,
  'differential', 17.0, 'mins', 5, 'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb));
-- MA3: private, hole by hole (82), same tee, with a photo
SELECT pg_temp.add_round('me', 'MA3', make_date(:ry, 5, 1), jsonb_build_object(
  'course_id', 'yw-a', 'course_name', 'Test Course yw-a', 'club_name', 'Test Club yw-a', 'tee_id', 'yw-a-white',
  'total_score', 82, 'differential', 13.0, 'is_private', true, 'photo_url', 'https://photos.example/my-private.jpg',
  'scores_by_hole', '[4,5,3,5,4,5,3,5,4, 4,5,3,6,5,4,4,5,4]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb));
-- MHD: hidden by a moderator: never anywhere
SELECT pg_temp.add_round('me', 'MHD', make_date(:ry, 6, 1), '{"course_id": "yw-a", "total_score": 60, "differential": 2.0, "is_deleted": true, "photo_url": "https://photos.example/hidden.jpg"}');
-- MC1 / MC2: the 27-hole club's two courses (MC1 has no club name of its own)
SELECT pg_temp.add_round('me', 'MC1', make_date(:ry, 6, 15), '{"course_id": "yw-c1", "course_name": "Test Course yw-c1", "total_score": 95, "photo_url": "   "}');
SELECT pg_temp.add_round('me', 'MC2', make_date(:ry, 6, 20), '{"course_id": "yw-c2", "course_name": "Test Course yw-c2", "club_name": "Test Club yw-c1", "total_score": 96}');
-- MCU: a custom course (no course id, by name)
SELECT pg_temp.add_round('me', 'MCU', make_date(:ry, 7, 4), '{"course_id": "-1", "course_name": "Joe''s Farm", "state": "az", "total_score": 99}');
-- MZ: coordinates 0,0 (and private: a private-only club); MO: out of range
SELECT pg_temp.add_round('me', 'MZ', make_date(:ry, 7, 5), '{"course_id": "yw-zero", "total_score": 100, "is_private": true}');
SELECT pg_temp.add_round('me', 'MO', make_date(:ry, 7, 6), '{"course_id": "yw-oor", "total_score": 101}');
-- MN1-MN3: three rated rounds on one date (one handicap point)
SELECT pg_temp.add_round('me', 'MN1', make_date(:ry, 11, 1), '{"course_id": "yw-b", "total_score": 88, "differential": 15.0, "mins": 1}');
SELECT pg_temp.add_round('me', 'MN2', make_date(:ry, 11, 1), '{"course_id": "yw-b", "total_score": 89, "differential": 16.0, "mins": 2}');
SELECT pg_temp.add_round('me', 'MN3', make_date(:ry, 11, 1), '{"course_id": "yw-b", "total_score": 87, "differential": 14.0, "mins": 3}');
-- The first and the last day of the year are in
SELECT pg_temp.add_round('me', 'MJ1', make_date(:ry, 1, 1),  '{"course_id": "yw-a", "total_score": 92, "differential": 21.0}');
SELECT pg_temp.add_round('me', 'MD',  make_date(:ry, 12, 31), '{"course_id": "yw-a", "total_score": 93}');
-- ---- me: this year (not in last year's film; the self-test uses it) ----
SELECT pg_temp.add_round('me', 'CY1', make_date(:cy, 1, 1), '{"course_id": "yw-a", "total_score": 100, "differential": 30.0}');

-- ---- another golfer: never in my wrap ----
SELECT pg_temp.add_round('other', 'OT1', make_date(:ry, 3, 10), '{"course_id": "yw-a", "total_score": 75, "differential": 3.0, "caption": "not yours", "photo_url": "https://photos.example/theirs.jpg"}');
SELECT pg_temp.add_round('other', 'OT2', make_date(:cy, 1, 1), '{"course_id": "yw-b", "total_score": 77}');

-- ---- cards: the hole-slot rules ----
-- CN: the nine-hole course played twice (18 scores, its 9 pars, its tee's 9 lengths)
SELECT pg_temp.add_round('cards', 'CN', make_date(:ry, 8, 1), jsonb_build_object(
  'course_id', 'yw-nine', 'tee_id', 'yw-nine-white', 'total_score', 74,
  'scores_by_hole', '[4,3,5,4,4,3,4,5,4, 5,4,3,5,5,4,3,5,4]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, null,null,null,null,null,null,null,null,null]'::jsonb));
-- C18_9: a front nine on an 18-hole course whose round carries only 9 pars
SELECT pg_temp.add_round('cards', 'C18_9', make_date(:ry, 8, 2), jsonb_build_object(
  'course_id', 'yw-a', 'total_score', 44, 'holes_played', 9,
  'scores_by_hole', '[5,4,4,6,5,5,4,6,5, null,null,null,null,null,null,null,null,null]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, null,null,null,null,null,null,null,null,null]'::jsonb));
-- CF: the app's old all-4s placeholder card on a hole-by-hole round
SELECT pg_temp.add_round('cards', 'CF', make_date(:ry, 8, 3), jsonb_build_object(
  'course_id', 'yw-b', 'total_score', 90,
  'scores_by_hole', '[5,5,4,6,5,5,4,6,5, 5,5,4,6,5,5,4,6,5]'::jsonb,
  'course_pars', '[4,4,4,4,4,4,4,4,4, 4,4,4,4,4,4,4,4,4]'::jsonb));
-- CCU: a custom course with v1's default par 72 and no card
SELECT pg_temp.add_round('cards', 'CCU', make_date(:ry, 8, 4), '{"course_id": "-1", "course_name": "Muni", "total_score": 95, "par": 72}');
-- C71: a total on a course whose total par is 71
SELECT pg_temp.add_round('cards', 'C71', make_date(:ry, 8, 5), '{"course_id": "yw-71", "total_score": 85, "par": 72}');
-- CL9: a legacy 9-slot score array, saved with holes_played 18
SELECT pg_temp.add_round('cards', 'CL9', make_date(:ry, 9, 1), jsonb_build_object(
  'course_id', 'yw-a', 'total_score', 44, 'holes_played', 18,
  'scores_by_hole', '[5,4,4,6,5,5,4,6,5]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb));
-- C025: scores 0 and 25 are not scores
SELECT pg_temp.add_round('cards', 'C025', make_date(:ry, 9, 2), jsonb_build_object(
  'course_id', 'yw-a', 'total_score', 90,
  'scores_by_hole', '[0,4,3,25,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb));
-- CB9 / CF9: nines typed as totals (the back nine's par is 35, the front's 36)
SELECT pg_temp.add_round('cards', 'CB9', make_date(:ry, 9, 3), jsonb_build_object(
  'course_id', 'yw-a', 'total_score', 40, 'back9', 40, 'holes_played', 9,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,4,4]'::jsonb));
SELECT pg_temp.add_round('cards', 'CF9', make_date(:ry, 9, 4), jsonb_build_object(
  'course_id', 'yw-a', 'total_score', 42, 'front9', 42, 'holes_played', 9,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,4,4]'::jsonb));
-- CM: a tee measured in metres (with lengths 5 and 2000)
SELECT pg_temp.add_round('cards', 'CM', make_date(:ry, 10, 1), '{"course_id": "yw-m", "tee_id": "yw-m-white", "total_score": 88}');
-- CTD / CTDM: the tees row is gone; the round's own tee_data has the lengths
SELECT pg_temp.add_round('cards', 'CTD', make_date(:ry, 10, 2), jsonb_build_object(
  'course_id', 'yw-b', 'tee_id', 'gone-tee', 'total_score', 89,
  'tee_data', '{"tee_name": "Blue", "measure_unit": "yards",
                "hole_lengths": [400,410,150,520,380,390,160,510,420,405,415,155,525,385,395,165,515,425]}'::jsonb));
-- CTU: the tees row is there but has no unit and no lengths; tee_data has
-- both (in metres): its own unit wins, not the bare row's "no unit"
INSERT INTO public.tees (tee_id, course_id, tee_name) VALUES ('yw-b-bare', 'yw-b', 'Bare');
SELECT pg_temp.add_round('cards', 'CTU', make_date(:ry, 9, 30), jsonb_build_object(
  'course_id', 'yw-b', 'tee_id', 'yw-b-bare', 'total_score', 90,
  'tee_data', '{"measure_unit": "meters",
                "hole_lengths": [366,410,150,520,380,390,160,510,420,405,415,155,525,385,395,165,515,425]}'::jsonb));
SELECT pg_temp.add_round('cards', 'CTDM', make_date(:ry, 10, 3), jsonb_build_object(
  'course_id', 'yw-b', 'tee_id', 'gone-tee', 'total_score', 89,
  'tee_data', '{"measure_unit": "meters",
                "hole_lengths": [366,410,150,520,380,390,160,510,420,405,415,155,525,385,395,165,515,425]}'::jsonb));

-- ---- nines: a single nine on a nine-hole course; a course's card ----
-- N9: one nine on the nine-hole course (9 scores, its 9 pars)
SELECT pg_temp.add_round('nines', 'N9', make_date(:ry, 6, 1), jsonb_build_object(
  'course_id', 'yw-nine', 'tee_id', 'yw-nine-white', 'total_score', 38, 'holes_played', 9,
  'scores_by_hole', '[4,4,3,5,4,5,3,5,5]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4]'::jsonb));
-- NF1, NF2: two 18s hole by hole on a custom course (no catalog row, so no
-- hole count), whose back nine differs from its front; NF3: a later front
-- nine with only its 9 pars, which reads as a nine-hole course
SELECT pg_temp.add_round('nines', 'NF1', make_date(:ry, 4, 1), jsonb_build_object(
  'course_id', '-1', 'course_name', 'Farm', 'club_name', 'Joe', 'total_score', 80,
  'scores_by_hole', '[4,4,3,5,4,4,3,5,4, 5,4,3,4,4,5,3,5,5]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 5,4,3,4,4,5,3,4,4]'::jsonb,
  'tee_data', '{"measure_unit": "yards", "hole_lengths": [400,410,150,520,380,390,160,510,420,405,415,155,525,385,395,165,515,425]}'::jsonb));
SELECT pg_temp.add_round('nines', 'NF2', make_date(:ry, 5, 1), jsonb_build_object(
  'course_id', '-1', 'course_name', 'Farm', 'club_name', 'Joe', 'total_score', 79,
  'scores_by_hole', '[4,5,3,4,4,4,3,5,4, 5,4,3,4,4,5,3,4,5]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 5,4,3,4,4,5,3,4,4]'::jsonb));
SELECT pg_temp.add_round('nines', 'NF3', make_date(:ry, 6, 2), jsonb_build_object(
  'course_id', '-1', 'course_name', 'Farm', 'club_name', 'Joe', 'total_score', 38, 'holes_played', 9,
  'scores_by_hole', '[4,4,3,5,4,4,3,5,4]'::jsonb,
  'course_pars', '[4,4,3,5,4,4,3,5,4]'::jsonb,
  'tee_data', '{"measure_unit": "yards", "hole_lengths": [300,310,140,500,360,370,150,490,400]}'::jsonb));

-- ---- newbie: three rated rounds, the first two before an index exists ----
SELECT pg_temp.add_round('newbie', 'NB1', make_date(:ry, 4, 1), '{"course_id": "yw-a", "total_score": 99, "differential": 25.0}');
SELECT pg_temp.add_round('newbie', 'NB2', make_date(:ry, 4, 2), '{"course_id": "yw-a", "total_score": 101, "differential": 27.0}');
SELECT pg_temp.add_round('newbie', 'NB3', make_date(:ry, 4, 3), '{"course_id": "yw-a", "total_score": 100, "differential": 26.0}');

-- ---- plus: a plus handicap (stored negative) ----
SELECT pg_temp.add_round('plus', 'PL1', make_date(:ry, 5, 1), '{"course_id": "yw-a", "total_score": 70, "differential": -2.0}');
SELECT pg_temp.add_round('plus', 'PL2', make_date(:ry, 5, 2), '{"course_id": "yw-a", "total_score": 71, "differential": -1.0}');
SELECT pg_temp.add_round('plus', 'PL3', make_date(:ry, 5, 3), '{"course_id": "yw-a", "total_score": 72, "differential": 0.5}');
SELECT pg_temp.add_round('plus', 'PL4', make_date(:ry, 5, 4), '{"course_id": "yw-a", "total_score": 71, "differential": -0.5}');

-- ---- clubby: 41 clubs (club 1 played twice) ----
SELECT tests.create_course('yw-k' || i) FROM generate_series(1, 41) AS i;
SELECT pg_temp.add_round('clubby', 'K' || i, make_date(:ry, 3, 1) + i,
                         jsonb_build_object('course_id', 'yw-k' || i, 'total_score', 90))
FROM generate_series(1, 41) AS i;
SELECT pg_temp.add_round('clubby', 'K1B', make_date(:ry, 2, 1), '{"course_id": "yw-k1", "total_score": 91}');

-- ---- farmer: a custom course (no clubs row) typed in Arizona on public
-- rounds and, on a newer private round, in Wyoming and in capitals; and a
-- custom course played only in private rounds ----
SELECT pg_temp.add_round('farmer', 'FA1', make_date(:ry, 4, 1), '{"course_id": "-1", "course_name": "Farm 1", "club_name": "Farm Club", "state": "AZ", "total_score": 90}');
SELECT pg_temp.add_round('farmer', 'FA2', make_date(:ry, 5, 1), '{"course_id": "-1", "course_name": "Farm 1", "club_name": "Farm Club", "state": "az", "total_score": 91}');
SELECT pg_temp.add_round('farmer', 'FA3', make_date(:ry, 6, 1), '{"course_id": "-1", "course_name": "Farm 1", "club_name": "FARM CLUB", "state": "WY", "total_score": 92, "is_private": true}');
SELECT pg_temp.add_round('farmer', 'FB1', make_date(:ry, 7, 1), '{"course_id": "-1", "course_name": "Hidden Nine", "state": "NV", "total_score": 93, "is_private": true}');

-- ---- empty: nothing in the recap year, one round the year before ----
SELECT pg_temp.add_round('empty', 'EP1', make_date(:py, 6, 1), '{"course_id": "yw-a", "total_score": 90}');

CREATE TEMP TABLE code_ids AS SELECT short_code AS code, id FROM public.rounds;

RESET session_replication_role;


-- ----------------------------------------------------------------------------
-- 1. v1 is untouched: every v1 key, byte for byte, plus "wrap"
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_year_wrap(:ry, 'America/Phoenix') AS w \gset
SELECT public.get_year_recap(:ry) AS v1 \gset
RESET ROLE;

SELECT tests.assert_eq(:'w'::jsonb - 'wrap', :'v1'::jsonb, 'the v1 keys are get_year_recap''s, byte for byte');
SELECT tests.assert_eq((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'w'::jsonb) AS k),
                       (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'v1'::jsonb || '{"wrap": 0}') AS k),
                       'one new top-level key: wrap');
SELECT tests.assert_eq((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'w'::jsonb -> 'wrap') AS k),
  ARRAY['clubs', 'clubs_total', 'courses', 'courses_total', 'handicap_series', 'rounds', 'rounds_total',
        'settings', 'tenure', 'today', 'truncated', 'tz', 'version'],
  'the wrap keys');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' ->> 'version')::int, 2, 'version 2');

SELECT tests.login_as(:'empty');
SET ROLE authenticated;
SELECT public.get_year_wrap(:ry, 'America/Phoenix') AS ew \gset
SELECT public.get_year_recap(:ry) AS ev1 \gset
RESET ROLE;
SELECT tests.assert_eq(:'ew'::jsonb - 'wrap', :'ev1'::jsonb, 'an empty year: v1 byte for byte too');
SELECT tests.assert_eq(:'ew'::jsonb -> 'wrap',
  jsonb_build_object(
    'version', 2, 'today', :'ew'::jsonb -> 'wrap' -> 'today', 'tz', 'America/Phoenix',
    'settings', jsonb_build_object('video', true),
    'tenure', jsonb_build_object('joined_on', (SELECT created_at::date FROM public.profiles WHERE id = :'empty'),
                                 'rounds_before_year', 1),
    'rounds', '[]'::jsonb, 'rounds_total', 0, 'truncated', false,
    'courses', '[]'::jsonb, 'courses_total', 0, 'clubs', '[]'::jsonb, 'clubs_total', 0,
    'handicap_series', '[]'::jsonb),
  'an empty year: every key, empty lists, zero totals');

SELECT tests.login_as(:'cards');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_year_wrap(:ry, 'UTC') - 'wrap', public.get_year_recap(:ry),
                       'and for the card edge cases');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 2. Errors and the time zone
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.get_year_wrap(1999)', '22023');
SELECT tests.expect_error(format('SELECT public.get_year_wrap(%s, %L)', :cy + 1, 'America/Phoenix'), '22023');
RESET ROLE;

SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.get_year_wrap()', '42501', '%Sign in%');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.get_year_wrap()', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.logout();
SELECT tests.assert_false(has_function_privilege('anon', 'public.get_year_wrap(integer, text)', 'EXECUTE'),
  'signed-out visitors can''t call it');
SELECT tests.assert_false(has_function_privilege('public', 'public.get_year_wrap(integer, text)', 'EXECUTE'),
  'nor PUBLIC');
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.get_year_wrap(integer, text)', 'EXECUTE'),
  'signed-in golfers can');

-- Only a real time zone is used; anything else is America/New_York
SELECT tests.assert_eq(pg_temp.wrap_as(:'me', :ry, 'Mars/Base') -> 'wrap' ->> 'tz', 'America/New_York', 'an unknown zone');
SELECT tests.assert_eq(pg_temp.wrap_as(:'me', :ry, repeat('A', 70)) -> 'wrap' ->> 'tz', 'America/New_York', 'a 70-character zone');
SELECT tests.assert_eq(pg_temp.wrap_as(:'me', :ry, NULL) -> 'wrap' ->> 'tz', 'America/New_York', 'no zone');
SELECT tests.assert_eq(pg_temp.wrap_as(:'me', :ry, '+05') -> 'wrap' ->> 'tz', 'America/New_York', 'a POSIX offset is not a zone name');
SELECT tests.assert_eq(pg_temp.wrap_as(:'me', :ry, 'America/Phoenix') -> 'wrap' ->> 'tz', 'America/Phoenix', 'a real zone is echoed');
-- "today" is the golfer's date (computed after the zone check), and the
-- default year follows it (January is still last year's film)
SELECT tests.assert_eq((pg_temp.wrap_as(:'me', :ry, 'America/Phoenix') -> 'wrap' ->> 'today')::date,
                       (now() AT TIME ZONE 'America/Phoenix')::date, 'today in Phoenix');
SELECT tests.assert_eq((pg_temp.wrap_as(:'me', :ry, 'Pacific/Kiritimati') -> 'wrap' ->> 'today')::date,
                       (now() AT TIME ZONE 'Pacific/Kiritimati')::date, 'today at UTC+14');
SELECT tests.assert_eq((pg_temp.wrap_as(:'me', :ry, 'Pacific/Pago_Pago') -> 'wrap' ->> 'today')::date,
                       (now() AT TIME ZONE 'Pacific/Pago_Pago')::date, 'today at UTC-11');
SELECT tests.assert_eq((pg_temp.wrap_as(:'me', NULL, z) ->> 'year')::int,
                       CASE WHEN extract(month FROM (now() AT TIME ZONE z)::date) = 1
                            THEN extract(year FROM (now() AT TIME ZONE z)::date)::int - 1
                            ELSE extract(year FROM (now() AT TIME ZONE z)::date)::int END,
                       'the default year follows the golfer''s own date: ' || z)
FROM unnest(ARRAY['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Phoenix']) AS z;
-- The zone changes nothing else (the rounds of the year go by the date played)
SELECT tests.assert_eq((pg_temp.wrap_as(:'me', :ry, 'Pacific/Kiritimati') -> 'wrap') - 'today' - 'tz',
                       (pg_temp.wrap_as(:'me', :ry, 'Pacific/Pago_Pago') -> 'wrap') - 'today' - 'tz',
                       'two zones a day apart: the same wrap');


-- ----------------------------------------------------------------------------
-- 3. Whose rounds
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'code' ORDER BY o) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'rounds') WITH ORDINALITY AS x(e, o)),
  ARRAY['MJ1', 'MA1', 'MA2', 'MA3', 'MC1', 'MC2', 'MCU', 'MZ', 'MO', 'MN1', 'MN2', 'MN3', 'MD'],
  'my 13 rounds of the year, oldest first (same day: in the order posted); 1 January and 31 December are in');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' ->> 'rounds_total')::int, 13, 'rounds_total');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' ->> 'truncated')::boolean, false, 'not truncated');
SELECT tests.assert_eq(position((SELECT id::text FROM code_ids WHERE code = 'MHD') IN :'w'), 0, 'the hidden round is nowhere');
SELECT tests.assert_eq(position('MHD' IN :'w'), 0, '...not even its code');
SELECT tests.assert_eq(position((SELECT id::text FROM code_ids WHERE code = 'OT1') IN :'w'), 0, 'another golfer''s round is nowhere');
SELECT tests.assert_eq(position(:'other' IN (:'w'::jsonb -> 'wrap')::text), 0, '...nor their id');
SELECT tests.assert_eq(position('not yours' IN :'w'), 0, '...nor their caption');
SELECT tests.assert_eq(position('my secret caption' IN :'w'), 0, 'no caption, not even mine');
-- Photos (the film's "My year in photos"): my rounds' own, a private
-- round's too (the app keeps it out of anything shared); never another
-- golfer's or a hidden round's; a blank one or none is null
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MA1') ->> 'photo', 'https://photos.example/secret.jpg', 'my round''s photo is in');
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MA3') ->> 'photo', 'https://photos.example/my-private.jpg', '...a private round''s too');
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MC1') -> 'photo', 'null'::jsonb, 'a blank photo is null');
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MA2') -> 'photo', 'null'::jsonb, 'no photo is null');
SELECT tests.assert_true(pg_temp.wround(:'w'::jsonb, 'MA2') ? 'photo', '...and the key is there');
SELECT tests.assert_eq(position('theirs.jpg' IN :'w'), 0, 'never another golfer''s photo');
SELECT tests.assert_eq(position('hidden.jpg' IN :'w'), 0, 'never a hidden round''s photo');
SELECT tests.assert_eq(
  (SELECT count(*)::int FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'rounds') e WHERE e ->> 'photo' IS NOT NULL), 2,
  'two photos in all (MA1, MA3)');
SELECT tests.assert_false((:'w'::jsonb -> 'wrap')::text ~ '\d{2}:\d{2}', 'no time of day anywhere in the wrap');
SELECT tests.assert_eq(position('PY4' IN :'w'), 0, '31 December of the year before is out');
SELECT tests.assert_eq(position('CY1' IN :'w'), 0, '1 January of the year after is out');
SELECT tests.assert_true((pg_temp.wround(:'w'::jsonb, 'MA3') ->> 'private')::boolean, 'my private round is in, flagged');
SELECT tests.assert_false((pg_temp.wround(:'w'::jsonb, 'MA1') ->> 'private')::boolean, 'a public one is not');


-- ----------------------------------------------------------------------------
-- 4-8. Hole slots, the real par and yards
-- ----------------------------------------------------------------------------
SELECT pg_temp.wrap_as(:'cards', :ry) AS cw \gset

-- 4. A nine-hole course played twice
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'CN') -> 'pars',
  '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb, 'a nine played twice: holes 10-18 take holes 1-9''s pars');
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'CN') -> 'yards',
  '[310,145,520,380,290,170,410,505,330, 310,145,520,380,290,170,410,505,330]'::jsonb, '...and lengths');
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'CN') -> 'scores',
  '[4,3,5,4,4,3,4,5,4, 5,4,3,5,5,4,3,5,4]'::jsonb, '...its 18 scores as played');
SELECT tests.assert_true((pg_temp.wround(:'cw'::jsonb, 'CN') ->> 'nine_course')::boolean, '...flagged');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CN') ->> 'holes')::int, 18, '...18 holes');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CN') ->> 'par')::int, 72, '...par 72 (36 twice)');
SELECT tests.assert_eq(pg_temp.wcourse(:'cw'::jsonb, 'yw-nine') -> 'si', 'null'::jsonb, '...and no stroke index');
SELECT tests.assert_eq((pg_temp.wcourse(:'cw'::jsonb, 'yw-nine') ->> 'num_holes')::int, 9, 'the course has 9 holes');
-- The guard: an 18-hole course with only 9 pars on the round is not a nine
SELECT tests.assert_false((pg_temp.wround(:'cw'::jsonb, 'C18_9') ->> 'nine_course')::boolean,
  'an 18-hole course with 9 pars is not a nine');
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'C18_9') -> 'pars',
  '[4,4,3,5,4,4,3,5,4, null,null,null,null,null,null,null,null,null]'::jsonb, '...no back-nine pars are invented');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'C18_9') ->> 'holes')::int, 9, '...9 holes');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'C18_9') ->> 'par')::int, 36, '...par of the holes played');

-- 5. The old all-4s placeholder card is no card; no par without one
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'CF') -> 'pars', 'null'::jsonb, 'a fake all-4s card: no pars');
SELECT tests.assert_null(pg_temp.wround(:'cw'::jsonb, 'CF') ->> 'par', '...and no par');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CF') -> 'scores' ->> 0)::int, 5, '...the scores stay');
SELECT tests.assert_null(pg_temp.wround(:'cw'::jsonb, 'CCU') ->> 'par', 'no par data and v1''s default 72: par null');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'C71') ->> 'par')::int, 71, 'a total on a par-71 course: 71');
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'C71') -> 'scores', 'null'::jsonb, '...no hole scores');

-- 6. A legacy 9-slot score array; scores 0 and 25
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'CL9') -> 'scores',
  '[5,4,4,6,5,5,4,6,5, null,null,null,null,null,null,null,null,null]'::jsonb, 'a 9-slot array fills holes 1-9');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CL9') ->> 'holes')::int, 9,
  'holes_played 18 with 9 scored holes: 9 holes');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CL9') ->> 'par')::int, 36, '...par of the nine played');
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'C025') -> 'scores',
  '[null,4,3,null,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb, 'scores 0 and 25 are null');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'C025') ->> 'holes')::int, 16, '...16 scored holes');
SELECT tests.assert_null(pg_temp.wround(:'cw'::jsonb, 'C025') ->> 'par',
  '...no par: the hole scores don''t add up to the total');

-- 7. A nine typed as a total: the right nine's par
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CB9') ->> 'par')::int, 35, 'only back9 set: the back nine''s par');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CF9') ->> 'par')::int, 36, 'only front9 set: the front nine''s');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CB9') ->> 'b9')::int, 40, 'b9');
SELECT tests.assert_null(pg_temp.wround(:'cw'::jsonb, 'CB9') ->> 'f9', 'f9 null');

-- 8. Yards
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CM') -> 'yards' ->> 0)::int, 400, 'metres converted: 366 m = 400 yd');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CM') -> 'yards' ->> 3)::int, 383, '350 m = 383 yd');
SELECT tests.assert_null(pg_temp.wround(:'cw'::jsonb, 'CM') -> 'yards' ->> 1, 'a length of 5: null');
SELECT tests.assert_null(pg_temp.wround(:'cw'::jsonb, 'CM') -> 'yards' ->> 2, 'a length of 2000: null');
SELECT tests.assert_eq(pg_temp.wround(:'cw'::jsonb, 'CTD') -> 'yards',
  '[400,410,150,520,380,390,160,510,420,405,415,155,525,385,395,165,515,425]'::jsonb,
  'the tees row is gone: the round''s own tee_data');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CTDM') -> 'yards' ->> 0)::int, 400, '...in its own unit');
SELECT tests.assert_eq((pg_temp.wround(:'cw'::jsonb, 'CTU') -> 'yards' ->> 0)::int, 400,
  'a tees row with no unit and no lengths: the round''s tee_data unit (366 m = 400 yd)');
SELECT tests.assert_eq(pg_temp.wcourse(:'cw'::jsonb, 'yw-b') -> 'tee_yards',
  pg_temp.wround(:'cw'::jsonb, 'CTDM') -> 'yards', 'a course''s tee yards: the latest round there with yards');

-- 8b. One nine on a nine-hole course: holes 1-9 as played, the card's nine
-- in both halves (only scored slots count for anything)
SELECT pg_temp.wrap_as(:'nines', :ry) AS nw \gset
SELECT tests.assert_eq((pg_temp.wround(:'nw'::jsonb, 'N9') ->> 'holes')::int, 9, 'a single nine on a nine-hole course: 9 holes');
SELECT tests.assert_eq((pg_temp.wround(:'nw'::jsonb, 'N9') ->> 'par')::int, 36, '...par 36');
SELECT tests.assert_true((pg_temp.wround(:'nw'::jsonb, 'N9') ->> 'nine_course')::boolean, '...flagged as a nine-hole course');
SELECT tests.assert_eq(pg_temp.wround(:'nw'::jsonb, 'N9') -> 'scores',
  '[4,4,3,5,4,5,3,5,5, null,null,null,null,null,null,null,null,null]'::jsonb, '...9 scores in holes 1-9');
SELECT tests.assert_eq(pg_temp.wround(:'nw'::jsonb, 'N9') -> 'pars',
  '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb, '...18 pars, the nine repeated');
SELECT tests.assert_eq(pg_temp.wround(:'nw'::jsonb, 'N9') -> 'yards',
  '[310,145,520,380,290,170,410,505,330, 310,145,520,380,290,170,410,505,330]'::jsonb, '...and its lengths');
-- A course's card: a front nine read as a nine-hole course (its nine twice)
-- never beats a full card, even when it is newer
SELECT tests.assert_true((pg_temp.wround(:'nw'::jsonb, 'NF3') ->> 'nine_course')::boolean,
  'a front nine with 9 pars on a course of unknown length reads as a nine');
SELECT tests.assert_eq(pg_temp.wcourse(:'nw'::jsonb, 'name:joe|farm') -> 'pars',
  '[4,4,3,5,4,4,3,5,4, 5,4,3,4,4,5,3,4,4]'::jsonb, '...the course''s pars still come from a full card');
SELECT tests.assert_eq(pg_temp.wcourse(:'nw'::jsonb, 'name:joe|farm') -> 'tee_yards',
  '[400,410,150,520,380,390,160,510,420,405,415,155,525,385,395,165,515,425]'::jsonb, '...and its tee yards');


-- ----------------------------------------------------------------------------
-- 9. Courses and clubs
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' ->> 'courses_total')::int, 7, 'seven courses');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' ->> 'clubs_total')::int, 6, 'six clubs: the 27-hole club is one');
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'course_key' ORDER BY o) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'courses') WITH ORDINALITY AS x(e, o)),
  ARRAY['yw-a', 'yw-b', 'yw-oor', 'yw-zero', 'name:|joe''s farm', 'yw-c2', 'yw-c1'],
  'courses: most played first, then the latest played');
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'club_key' ORDER BY o) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'clubs') WITH ORDINALITY AS x(e, o)),
  ARRAY['club-yw-a', 'club-yw-b', 'club-yw-c1', 'club-yw-oor', 'club-yw-zero', 'course:name:|joe''s farm'],
  'clubs: most played first');

SELECT tests.assert_eq(pg_temp.wcourse(:'w'::jsonb, 'yw-a'),
  jsonb_build_object(
    'course_key', 'yw-a', 'club_key', 'club-yw-a', 'course', NULL, 'club', 'Test Club yw-a',
    'rounds', 4, 'public_rounds', 3, 'best', 82, 'num_holes', 18,
    'pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb,
    'si', '[7,3,15,1,11,5,17,9,13, 8,4,16,2,12,6,18,10,14]'::jsonb,
    'tee_yards', '[412,388,176,540,401,377,165,529,415,402,391,188,551,377,420,171,566,433]'::jsonb,
    'private_only', false, 'last_on', make_date(:ry, 12, 31)),
  'a course: the latest round''s names (MD has none of its own; the club comes from the club list), '
  || 'best of the counting rounds (my private 82 included: it is my own view), its card, stroke index and tee yards');

SELECT tests.assert_eq(pg_temp.wclub(:'w'::jsonb, 'club-yw-a'),
  jsonb_build_object(
    'club_key', 'club-yw-a', 'name', 'Test Club yw-a', 'lat', 33.4514, 'lng', -111.9486, 'state', 'AZ',
    'country', 'USA', 'rounds', 4, 'public_rounds', 3, 'first_on', make_date(:ry, 1, 1),
    'last_on', make_date(:ry, 12, 31), 'private_only', false),
  'a club: name, coordinates (4 decimals), state, country, rounds, first and last date');
SELECT tests.assert_eq(pg_temp.wclub(:'w'::jsonb, 'club-yw-b') ->> 'state', 'ARIZONA',
  'a state as raw upper text (the app turns names into codes)');
SELECT tests.assert_eq((pg_temp.wclub(:'w'::jsonb, 'club-yw-c1') ->> 'rounds')::int, 2,
  'the 27-hole club: both courses'' rounds');
SELECT tests.assert_eq(pg_temp.wcourse(:'w'::jsonb, 'yw-c2') ->> 'club_key', 'club-yw-c1', '...one club key for both courses');
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MC1') ->> 'club', 'Test Club yw-c1',
  'a round without a club name takes the club''s');
SELECT tests.assert_eq(pg_temp.wclub(:'w'::jsonb, 'club-yw-zero') -> 'lat', 'null'::jsonb, '0,0 is no place: lat null');
SELECT tests.assert_eq(pg_temp.wclub(:'w'::jsonb, 'club-yw-zero') -> 'lng', 'null'::jsonb, '...lng null');
SELECT tests.assert_true((pg_temp.wclub(:'w'::jsonb, 'club-yw-zero') ->> 'private_only')::boolean, 'a club with only private rounds says so');
SELECT tests.assert_eq((pg_temp.wclub(:'w'::jsonb, 'club-yw-zero') ->> 'public_rounds')::int, 0, '...no public rounds');
SELECT tests.assert_eq(pg_temp.wclub(:'w'::jsonb, 'club-yw-oor') -> 'lat', 'null'::jsonb, 'latitude 95: null');
SELECT tests.assert_eq(pg_temp.wclub(:'w'::jsonb, 'course:name:|joe''s farm'),
  jsonb_build_object(
    'club_key', 'course:name:|joe''s farm', 'name', 'Joe''s Farm', 'lat', NULL, 'lng', NULL, 'state', 'AZ',
    'country', NULL, 'rounds', 1, 'public_rounds', 1, 'first_on', make_date(:ry, 7, 4),
    'last_on', make_date(:ry, 7, 4), 'private_only', false),
  'a custom course: a club of its own by name, no coordinates, the round''s state');
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MCU') ->> 'course_key', 'name:|joe''s farm', 'its course key, as v1');
-- Final pass round 2: a public club's typed state and name come from its
-- public rounds (a private round in another state or spelling changed what
-- the shared film shows); a club of private rounds only keeps its own
SELECT pg_temp.wrap_as(:'farmer', :ry) AS fw \gset
SELECT tests.assert_eq(pg_temp.wclub(:'fw'::jsonb, 'course:name:farm club|farm 1') - 'first_on' - 'last_on',
  jsonb_build_object(
    'club_key', 'course:name:farm club|farm 1', 'name', 'Farm Club', 'lat', NULL, 'lng', NULL, 'state', 'AZ',
    'country', NULL, 'rounds', 3, 'public_rounds', 2, 'private_only', false),
  'a custom course with public rounds: the public rounds'' state and name, never the newer private round''s');
SELECT tests.assert_eq(pg_temp.wclub(:'fw'::jsonb, 'course:name:|hidden nine') ->> 'state', 'NV',
  '...a custom course played only in private rounds keeps its own state (the golfer''s own film)');
-- Final pass round 3: the same for the course row's names
SELECT tests.assert_eq(pg_temp.wcourse(:'fw'::jsonb, 'name:farm club|farm 1') ->> 'club', 'Farm Club',
  '...and its course row''s club name is the public rounds'' too, never the newer private round''s');
SELECT tests.assert_eq(position('Placeholder Club' IN :'w'), 0, 'a course row with the id ''-1'' is never used');

-- 40 of 41 clubs and courses: the most played
SELECT pg_temp.wrap_as(:'clubby', :ry) AS kw \gset
SELECT tests.assert_eq(jsonb_array_length(:'kw'::jsonb -> 'wrap' -> 'clubs'), 40, '41 clubs: 40 returned');
SELECT tests.assert_eq((:'kw'::jsonb -> 'wrap' ->> 'clubs_total')::int, 41, '...clubs_total 41');
SELECT tests.assert_eq(:'kw'::jsonb -> 'wrap' -> 'clubs' -> 0 ->> 'club_key', 'club-yw-k1', '...the one played twice first');
SELECT tests.assert_null(pg_temp.wclub(:'kw'::jsonb, 'club-yw-k2'), '...the least recent single one is left out');
SELECT tests.assert_eq(jsonb_array_length(:'kw'::jsonb -> 'wrap' -> 'courses'), 40, '41 courses: 40 returned');
SELECT tests.assert_eq((:'kw'::jsonb -> 'wrap' ->> 'courses_total')::int, 41, '...courses_total 41');


-- ----------------------------------------------------------------------------
-- 10. The handicap series: one point per rated date, by the stats engine
-- ----------------------------------------------------------------------------
-- 1 Jan: 20 22 24 26 + 21 -> 20.0; 10 Mar: + 18 17 -> (17+18)/2 = 17.5;
-- 1 May: + 13 -> (13+17)/2 = 15.0; 1 Nov (three rounds): + 15 16 14 ->
-- (13+14+15)/3 = 14.0. The hidden round's 2.0 never counts.
SELECT tests.assert_eq(:'w'::jsonb -> 'wrap' -> 'handicap_series',
  jsonb_build_array(
    jsonb_build_object('on', make_date(:ry, 1, 1), 'index', 20.0),
    jsonb_build_object('on', make_date(:ry, 3, 10), 'index', 17.5),
    jsonb_build_object('on', make_date(:ry, 5, 1), 'index', 15.0),
    jsonb_build_object('on', make_date(:ry, 11, 1), 'index', 14.0)),
  'one point per rated date (three rounds on 1 November: one point), by date');
SELECT tests.assert_eq(
  (SELECT count(*) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'handicap_series') AS e
   WHERE (e ->> 'index')::numeric IS DISTINCT FROM
         public.dogleg_index_as_of(:'me', ((e ->> 'on')::date + 1)::timestamptz, '-infinity'::timestamptz,
                                   '00000000-0000-0000-0000-000000000000')),
  0, 'each point is dogleg_index_as_of after that day');
SELECT tests.assert_eq((:'w'::jsonb -> 'handicap' ->> 'start')::numeric, 19.0, '(v1''s 1 January index, which the app prepends)');

SELECT pg_temp.wrap_as(:'newbie', :ry) AS nw \gset
SELECT tests.assert_eq(:'nw'::jsonb -> 'wrap' -> 'handicap_series',
  jsonb_build_array(jsonb_build_object('on', make_date(:ry, 4, 3), 'index', 23.0)),
  'dates before there was an index (fewer than 3 differentials) are dropped');

SELECT pg_temp.wrap_as(:'plus', :ry) AS pw \gset
SELECT tests.assert_eq(:'pw'::jsonb -> 'wrap' -> 'handicap_series',
  jsonb_build_array(jsonb_build_object('on', make_date(:ry, 5, 3), 'index', -4.0),
                    jsonb_build_object('on', make_date(:ry, 5, 4), 'index', -3.0)),
  'a plus handicap stays negative (+4.0, then +3.0)');
SELECT tests.assert_eq((:'pw'::jsonb -> 'handicap' ->> 'end')::numeric, -3.0, '...v1 agrees');


-- ----------------------------------------------------------------------------
-- 11. Per-round fields and tenure
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MA1'),
  jsonb_build_object(
    'id', (SELECT id FROM code_ids WHERE code = 'MA1'), 'code', 'MA1', 'on', make_date(:ry, 3, 10),
    'course_key', 'yw-a', 'club_key', 'club-yw-a', 'course', 'Test Course yw-a', 'club', 'Test Club yw-a',
    'holes', 18, 'score', 85, 'f9', 42, 'b9', 43, 'par', 72,
    'scores', '[5,5,3,6,4,5,3,6,5, 4,5,4,6,5,4,4,5,6]'::jsonb,
    'pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb,
    'yards', '[412,388,176,540,401,377,165,529,415,402,391,188,551,377,420,171,566,433]'::jsonb,
    'nine_course', false, 'private', false, 'counts', true, 'rated', true, 'dog', 6.4, 'better', 1.0,
    'badges', '["rounds_milestone", "first_round"]'::jsonb, 'same_day', 2,
    'photo', 'https://photos.example/secret.jpg'),
  'a hole-by-hole round, every field: badge types once each, never their emoji labels, its photo');
SELECT tests.assert_eq(pg_temp.wround(:'w'::jsonb, 'MA2') - 'id',
  jsonb_build_object(
    'code', 'MA2', 'on', make_date(:ry, 3, 10), 'course_key', 'yw-b', 'club_key', 'club-yw-b',
    'course', 'Test Course yw-b', 'club', 'Test Club yw-b', 'holes', 18, 'score', 90, 'f9', NULL, 'b9', NULL,
    'par', 72, 'scores', NULL, 'pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb, 'yards', NULL,
    'nine_course', false, 'private', false, 'counts', true, 'rated', true, 'dog', NULL, 'better', NULL,
    'badges', '[]'::jsonb, 'same_day', 2, 'photo', NULL),
  'a total with its card: the card''s par, no scores, no yards (no tee), no photo');
SELECT tests.assert_eq((pg_temp.wround(:'w'::jsonb, 'MN2') ->> 'same_day')::int, 3, 'three rounds on one day');
SELECT tests.assert_false((pg_temp.wround(:'w'::jsonb, 'MC1') ->> 'counts')::boolean, 'an unrated round doesn''t count for records');
SELECT tests.assert_false((pg_temp.wround(:'w'::jsonb, 'MC1') ->> 'rated')::boolean, '...and isn''t rated');
SELECT tests.assert_false((pg_temp.wround(:'cw'::jsonb, 'CF9') ->> 'counts')::boolean, 'a nine doesn''t count for records');
SELECT tests.assert_eq(:'w'::jsonb -> 'wrap' -> 'tenure',
  jsonb_build_object('joined_on', make_date(:py, 5, 20), 'rounds_before_year', 4),
  'tenure: the sign-up date, and the rounds before the year (not the hidden one)');


-- ----------------------------------------------------------------------------
-- 12. The video switch
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq((SELECT value FROM public.app_settings WHERE key = 'year_wrap'), '{"video": true}'::jsonb,
  'the paste (twice) wrote {"video": true}');
SELECT tests.assert_true((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, 'on for a golfer by default');
SELECT tests.assert_true((pg_temp.wrap_as(:'admin', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '...and an admin');

UPDATE public.app_settings SET value = jsonb_set(value, '{video}', 'false') WHERE key = 'year_wrap';
SELECT tests.assert_false((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, 'the kill switch: off for a golfer');
SELECT tests.assert_true((pg_temp.wrap_as(:'admin', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '...an admin keeps it');

UPDATE public.app_settings SET value = jsonb_set(value, '{video}', '"maybe"') WHERE key = 'year_wrap';
SELECT tests.assert_false((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, 'a garbage value is off');
SELECT tests.assert_true((pg_temp.wrap_as(:'admin', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '...not for an admin');
UPDATE public.app_settings SET value = jsonb_set(value, '{video}', '"Yes "') WHERE key = 'year_wrap';
SELECT tests.assert_true((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '"Yes " is a clear yes');

DELETE FROM public.app_settings WHERE key = 'year_wrap';
SELECT tests.assert_false((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, 'no row: off');
SELECT tests.assert_true((pg_temp.wrap_as(:'admin', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '...an admin still has it');

-- A switched-off video stays off when the whole file is pasted again
INSERT INTO public.app_settings (key, value) VALUES ('year_wrap', '{"video": false}');
\ir ../year_wrap.sql
SELECT tests.assert_eq((SELECT value FROM public.app_settings WHERE key = 'year_wrap'), '{"video": false}'::jsonb,
  're-pasting year_wrap.sql never turns the video back on');
SELECT tests.assert_false((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '...still off');
UPDATE public.app_settings SET value = jsonb_set(value, '{video}', 'true') WHERE key = 'year_wrap';
SELECT tests.assert_true((pg_temp.wrap_as(:'me', :ry) -> 'wrap' -> 'settings' ->> 'video')::boolean, '''true'' turns it back on');


-- ----------------------------------------------------------------------------
-- 13. Security
-- ----------------------------------------------------------------------------
SELECT tests.assert_true((SELECT prosecdef FROM pg_proc WHERE oid = 'public.get_year_wrap(integer, text)'::regprocedure),
  'runs as the owner (it needs the stats engine''s helpers)');
SELECT tests.assert_true(
  (SELECT 'search_path=public' = ANY (proconfig) FROM pg_proc WHERE oid = 'public.get_year_wrap(integer, text)'::regprocedure),
  'with a pinned search_path');
SELECT tests.assert_eq((SELECT provolatile FROM pg_proc WHERE oid = 'public.get_year_wrap(integer, text)'::regprocedure),
  's', 'STABLE: it can''t write anything');

-- security_hardening.sql locks every dogleg_* helper again when it is
-- re-run; the wrap must keep working
\ir ../security_hardening.sql
SELECT tests.assert_false(has_function_privilege('authenticated',
  'public.dogleg_index_as_of(uuid, timestamp with time zone, timestamp with time zone, uuid)', 'EXECUTE'),
  'the helpers are locked');
SELECT tests.assert_eq((pg_temp.wrap_as(:'me', :ry) -> 'wrap') - 'settings', (:'w'::jsonb -> 'wrap') - 'settings',
  'and the wrap still works, unchanged');


-- ----------------------------------------------------------------------------
-- 14. Playing partners and claim links change nothing
-- ----------------------------------------------------------------------------
SELECT pg_temp.wrap_as(:'me', :ry) -> 'wrap' AS before_claims \gset
SET session_replication_role = replica;
INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_name, claim_token, claimed_at, claimed_name)
VALUES ((SELECT id FROM code_ids WHERE code = 'MA1'), :'me', NULL, 'Jake', 'abcdefghjkmn', NULL, NULL),
       ((SELECT id FROM code_ids WHERE code = 'MA2'), :'me', :'other', NULL, 'bcdefghjkmnp', now(), 'Dave'),
       ((SELECT id FROM code_ids WHERE code = 'OT1'), :'other', :'me', NULL, NULL, NULL, NULL);
INSERT INTO public.round_claim_links (round_id, token)
VALUES ((SELECT id FROM code_ids WHERE code = 'MA1'), 'cdefghjkmnpq');
RESET session_replication_role;
SELECT pg_temp.wrap_as(:'me', :ry) -> 'wrap' AS after_claims \gset
SELECT tests.assert_eq(:'after_claims'::jsonb, :'before_claims'::jsonb, 'partner tags and claim links change no wrap value');
SELECT tests.assert_eq(position('Jake' IN :'after_claims'), 0, 'no partner name');
SELECT tests.assert_eq(position('Dave' IN :'after_claims'), 0, 'no claimed name');
SELECT tests.assert_eq(position('abcdefghjkmn' IN :'after_claims'), 0, 'no claim link');


-- ----------------------------------------------------------------------------
-- 16. The self-test
-- ----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.selftest_then_settings() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  n int;
BEGIN
  n := public.dogleg_year_wrap_selftest();
  RETURN n || '|' || coalesce(current_setting('request.jwt.claims', true), '')
           || '|' || coalesce(current_setting('request.jwt.claim.sub', true), '');
END;
$$;

SELECT tests.logout();
SELECT pg_temp.selftest_then_settings() AS st \gset
SELECT tests.assert_true(split_part(:'st', '|', 1)::int >= 2,
  'it ran for every golfer-year with rounds (me and other this year, at least): ' || split_part(:'st', '|', 1));
SELECT tests.assert_eq(split_part(:'st', '|', 2), '', 'and left no golfer signed in');
SELECT tests.assert_eq(split_part(:'st', '|', 3), '', '...in either setting');

SELECT tests.login_as(:'empty');
SELECT pg_temp.selftest_then_settings() AS st2 \gset
SELECT tests.assert_eq((split_part(:'st2', '|', 2)::jsonb ->> 'sub')::uuid, :'empty'::uuid,
  'a signed-in session gets its own settings back');
SELECT tests.logout();

-- A broken helper: the paste would stop with "nothing was changed"
CREATE TEMP TABLE saved_defs AS
SELECT pg_get_functiondef('public.dogleg_nums(jsonb)'::regprocedure) AS def;
CREATE OR REPLACE FUNCTION public.dogleg_nums(j jsonb) RETURNS numeric[]
LANGUAGE plpgsql IMMUTABLE AS $$ BEGIN RAISE EXCEPTION 'broken on purpose'; END $$;
SELECT tests.expect_error('SELECT public.dogleg_year_wrap_selftest()', 'P0001',
  'year_wrap.sql: nothing was changed. The self-test failed (P0001 broken on purpose). Send this message to the developer.');
DO $$ BEGIN EXECUTE (SELECT def FROM saved_defs); END $$;
SELECT tests.assert_true(public.dogleg_year_wrap_selftest() >= 2, 'restored: the self-test passes again');

SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_year_wrap_selftest()', 'EXECUTE'),
  'golfers can''t run the self-test');
SELECT tests.assert_false(has_function_privilege('anon', 'public.dogleg_year_wrap_selftest()', 'EXECUTE'),
  'nor visitors');
SELECT tests.assert_false(has_function_privilege('public', 'public.dogleg_year_wrap_selftest()', 'EXECUTE'),
  'nor PUBLIC');
-- Supabase's default privileges (and the shim's) give service_role EXECUTE
-- on every new function: the file takes it back, so only the database
-- owner can run it
SELECT tests.assert_false(has_function_privilege('service_role', 'public.dogleg_year_wrap_selftest()', 'EXECUTE'),
  'nor the server key (service_role)');


-- ----------------------------------------------------------------------------
-- 15. Missing or odd columns: no error, just nulls
-- ----------------------------------------------------------------------------
-- achievements and tee_data as json (json has no "=" operator): the same answer
SELECT pg_temp.wrap_as(:'me', :ry) -> 'wrap' AS json_before \gset
SELECT pg_temp.wrap_as(:'cards', :ry) -> 'wrap' AS json_before_c \gset
ALTER TABLE public.rounds
  ALTER COLUMN achievements TYPE json USING to_json(achievements),
  ALTER COLUMN tee_data     TYPE json USING to_json(tee_data);
SELECT tests.assert_eq(pg_temp.wrap_as(:'me', :ry) -> 'wrap', :'json_before'::jsonb,
  'achievements and tee_data as json: the same wrap');
SELECT tests.assert_eq(pg_temp.wrap_as(:'cards', :ry) -> 'wrap', :'json_before_c'::jsonb, '...for the card cases too');

-- tee_data in every shape the app has sent, or junk
SET session_replication_role = replica;
UPDATE public.rounds r SET tee_data = pr.tee_data
FROM jsonb_populate_record(NULL::public.rounds, '{"tee_data": {"id": 1, "name": "White", "colour": "#fff"}}') pr
WHERE r.short_code = 'CTD';
UPDATE public.rounds r SET tee_data = pr.tee_data
FROM jsonb_populate_record(NULL::public.rounds, '{"tee_data": "White"}') pr
WHERE r.short_code = 'CTDM';
UPDATE public.rounds r SET tee_data = pr.tee_data
FROM jsonb_populate_record(NULL::public.rounds, '{"tee_data": [1, 2]}') pr
WHERE r.short_code = 'CF';
UPDATE public.rounds SET tee_data = NULL WHERE short_code = 'C71';
RESET session_replication_role;
SELECT pg_temp.wrap_as(:'cards', :ry) AS cw2 \gset
SELECT tests.assert_eq(pg_temp.wround(:'cw2'::jsonb, 'CTD') -> 'yards', 'null'::jsonb, 'tee_data {id, name, colour}: no yards');
SELECT tests.assert_eq(pg_temp.wround(:'cw2'::jsonb, 'CTDM') -> 'yards', 'null'::jsonb, 'tee_data a string: no yards');
SELECT tests.assert_eq(pg_temp.wround(:'cw2'::jsonb, 'CF') -> 'yards', 'null'::jsonb, 'tee_data an array: no yards');
SELECT tests.assert_eq(pg_temp.wround(:'cw2'::jsonb, 'C71') -> 'yards', 'null'::jsonb, 'tee_data null: no yards');

-- Junk stroke indexes (text[] courses.handicaps)
UPDATE public.courses SET handicaps = ARRAY['x','7','15','1','11','5','17','9','13','8','4','16','2','12','6','18','10','99']
WHERE course_id = 'yw-a';
SELECT tests.assert_eq(pg_temp.wcourse(pg_temp.wrap_as(:'me', :ry), 'yw-a') -> 'si',
  '[null,7,15,1,11,5,17,9,13, 8,4,16,2,12,6,18,10,null]'::jsonb, 'junk and out-of-range stroke indexes are null');

-- Columns production may not have
ALTER TABLE public.courses DROP COLUMN measure_meters;
ALTER TABLE public.tees DROP COLUMN hole_lengths, DROP COLUMN measure_unit;
SELECT pg_temp.wrap_as(:'cards', :ry) AS cw3 \gset
SELECT tests.assert_eq(pg_temp.wround(:'cw3'::jsonb, 'CM') -> 'yards', 'null'::jsonb,
  'tees.hole_lengths and measure_unit gone: no yards from the tee (and no error)');
SELECT tests.assert_eq(pg_temp.wround(:'cw3'::jsonb, 'CN') -> 'pars',
  '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb, '...the rest is unchanged');
SET session_replication_role = replica;
UPDATE public.rounds r SET tee_data = pr.tee_data
FROM jsonb_populate_record(NULL::public.rounds, '{"tee_data": {"hole_lengths": [300,300,300,300,300,300,300,300,300,300,300,300,300,300,300,300,300,300]}}') pr
WHERE r.short_code = 'CM';
RESET session_replication_role;
SELECT tests.assert_eq((pg_temp.wround(pg_temp.wrap_as(:'cards', :ry), 'CM') -> 'yards' ->> 0)::int, 300,
  '...the round''s tee_data still gives yards');

ALTER TABLE public.clubs DROP COLUMN latitude;
SELECT pg_temp.wrap_as(:'me', :ry) AS w4 \gset
SELECT tests.assert_eq(
  (SELECT count(*) FROM jsonb_array_elements(:'w4'::jsonb -> 'wrap' -> 'clubs') AS e
   WHERE e -> 'lat' <> 'null'::jsonb OR e -> 'lng' <> 'null'::jsonb), 0,
  'clubs.latitude gone: every lat and lng null, no error');
SELECT tests.assert_eq(jsonb_array_length(:'w4'::jsonb -> 'wrap' -> 'rounds'), 13, '...the rounds are all there');
