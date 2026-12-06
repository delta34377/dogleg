-- ============================================================================
-- test_handicap_30_search.sql — the course search finds what a golfer types
-- (handicap_page.sql: search_courses_public, used by /handicap and by "Add
-- your recent rounds")
-- ============================================================================
-- * Every word typed must be found in the course's club name, course name,
--   city or state, in any order: "torrey pines south", "bethpage black",
--   "papago phoenix". One word that matches nothing: no results.
-- * A word of three letters or more is found anywhere in the text, so a
--   half-typed word ("torr") and a split one ("saw grass") work. A word of
--   one or two letters must start a word ("we ko pa" does not find Weber
--   Park in Skokie) or be the state.
-- * States: the two-letter code or the full name, whichever the club's row
--   holds ("papago az", "papago arizona"). The exact code comes first
--   ("jackson mi": Michigan before Minnesota and Mississippi).
-- * Little words (golf, course, club, gc, the, and, no, ...) never rule a
--   course out: "papago golf course" finds Papago Golf Club. Nor does the
--   last word while it is the start of one ("bethpage black c", "... co").
-- * Punctuation: commas, dots and # count as spaces, apostrophes (straight
--   or curly) are ignored, & is the word "and"; % _ \ are taken literally.
--   A name with an accent is found as it is written.
-- * The order: the eight rules written above dogleg_hcp_course_search, one
--   section each (section 5), and typing a search letter by letter never
--   loses the course on the way (section 6).
-- * Bounds: 2 to 60 characters once cleaned, at most 8 words that have to
--   be found, at most 25 results; no input text of any shape raises an
--   error; a huge text costs no more than a short one; a search of 22,500
--   courses stays quick.
-- The fixtures are rows as production has them (club, courses, city,
-- state), plus a few made-up ones, marked "Fixture", to cover one case each.
-- No assertion depends on how the database sorts capitals or punctuation:
-- the search orders by its own cleaned-up, lower-case text.
-- (Limits on the number of results, privileges and "nothing is written" are
-- in test_handicap_20_bounds.sql.)
-- ============================================================================

-- a club and its courses (ids: <club id>-1, -2, ... in the order given)
CREATE FUNCTION pg_temp.add_club(p_id text, p_club text, p_city text, p_state text, VARIADIC p_courses text[])
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.clubs (club_id, club_name, city, state, country) VALUES (p_id, p_club, p_city, p_state, 'USA');
  INSERT INTO public.courses (course_id, club_id, course_name, num_holes, total_par)
  SELECT p_id || '-' || n, p_id, name, 18, 72 FROM unnest(p_courses) WITH ORDINALITY AS u(name, n);
$$;
-- what a search returns, in order: {"Club / Course", ...}
CREATE FUNCTION pg_temp.found(p_query text, p_limit integer DEFAULT 20) RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg((e ->> 'club_name') || ' / ' || (e ->> 'course_name') ORDER BY n), '{}')
  FROM jsonb_array_elements(public.search_courses_public(p_query, p_limit)) WITH ORDINALITY AS t(e, n)
$$;
-- the same with the city and state, for clubs that share a name
CREATE FUNCTION pg_temp.found_in(p_query text, p_limit integer DEFAULT 20) RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg((e ->> 'club_name') || ' / ' || (e ->> 'course_name') || ' (' || (e ->> 'city') || ', '
                            || (e ->> 'state') || ')' ORDER BY n), '{}')
  FROM jsonb_array_elements(public.search_courses_public(p_query, p_limit)) WITH ORDINALITY AS t(e, n)
$$;

-- as in production
SELECT pg_temp.add_club('sf-torrey', 'Torrey Pines Golf Course', 'San Diego', 'CA', 'North', 'South');
SELECT pg_temp.add_club('sf-bethpage', 'Bethpage NY State Park', 'Farmingdale', 'NY', 'Black', 'Blue', 'Green', 'Red', 'Yellow');
SELECT pg_temp.add_club('sf-papago', 'Papago Golf Club', 'Phoenix', 'AZ', 'Papago');
-- (production holds #10 in a second row for the same club)
SELECT pg_temp.add_club('sf-pinehurst', 'Pinehurst Country Club', 'Pinehurst', 'NC',
                        '#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8', '#9', 'Cradle');
SELECT pg_temp.add_club('sf-pinehurst-b', 'Pinehurst Country Club', 'Pinehurst', 'NC', '#10');
SELECT pg_temp.add_club('sf-a-denver', 'Pinehurst Country Club', 'Denver', 'CO', 'Eighteen Hole', 'Nine Hole');
SELECT pg_temp.add_club('sf-pebble', 'Pebble Beach Golf Links', 'Pebble Beach', 'CA', 'Pebble Beach', 'The Hay');
SELECT pg_temp.add_club('sf-spyglass', 'Spyglass Hill Golf Course', 'Pebble Beach', 'CA', 'Spyglass Hill');
SELECT pg_temp.add_club('sf-blackmtn', 'Black Mountain Golf & Country Club', 'Henderson', 'NV',
                        'Desert + Founders', 'Founders + Horizon', 'Horizon + Desert');
SELECT pg_temp.add_club('sf-standrews-il', 'St. Andrews Golf & Country Club', 'West Chicago', 'IL', 'Lakewood', 'St Andrews #1');
SELECT pg_temp.add_club('sf-standrews-ks', 'St Andrews Golf Club', 'Overland Park', 'KS', 'Unknown Course');
SELECT pg_temp.add_club('sf-standrews-fl', 'Boca Pointe Country Club', 'Boca Raton', 'FL', 'St.Andrews');
SELECT pg_temp.add_club('sf-tpc', 'TPC Scottsdale', 'Scottsdale', 'AZ', 'Champions', 'Stadium');
-- (production writes this course with a curly apostrophe)
SELECT pg_temp.add_club('sf-sawgrass', 'TPC Sawgrass', 'Ponte Vedra Beach', 'FL', 'Dye’s Valley', 'Stadium');
SELECT pg_temp.add_club('sf-bayhill', 'Arnold Palmer''s Bay Hill Club & Lodge', 'Orlando', 'FL', 'Championship', 'Charger');
SELECT pg_temp.add_club('sf-bayhills', 'Bay Hills Golf Club', 'Arnold', 'MD', 'Bay Hills');
SELECT pg_temp.add_club('sf-bayberry', 'Bayberry Hills Golf Club', 'West Yarmouth', 'MA', 'Blue + Red');
SELECT pg_temp.add_club('sf-cda', 'Coeur d''Alene Resort Golf Course', 'Coeur d''Alene', 'ID', 'Unknown Course');
SELECT pg_temp.add_club('sf-wekopa', 'We Ko Pa Golf Club', 'Fort McDowell', 'AZ', 'Cholla', 'Saguaro');
SELECT pg_temp.add_club('sf-weber', 'Weber Park Golf Course', 'Skokie', 'IL', 'Weber Park');
SELECT pg_temp.add_club('sf-rancho', 'Rancho Park Golf Course', 'Los Angeles', 'CA', 'Par 3', 'Rancho Park');
SELECT pg_temp.add_club('sf-wolf', 'Wolf Creek Golf Course', 'Mesquite', 'NV', 'Unknown Course', 'Wolf Creek');
SELECT pg_temp.add_club('sf-straits', 'Whistling Straits Golf Course', 'Sheboygan', 'WI', 'Irish', 'Straits');
SELECT pg_temp.add_club('sf-encanto', 'Encanto Park Golf Course', 'Phoenix', 'AZ', 'Encanto 18', 'Encanto 9');
-- two-letter words that are also state codes, in a name and in a state
SELECT pg_temp.add_club('sf-lajolla', 'La Jolla Country Club', 'La Jolla', 'CA', 'La Jolla');
SELECT pg_temp.add_club('sf-laquinta', 'La Quinta Country Club', 'La Quinta', 'CA', 'Unknown Course');
SELECT pg_temp.add_club('sf-a-quinta', 'Bayou Quinta Fixture Club', 'Baton Rouge', 'LA', 'Unknown Course');
SELECT pg_temp.add_club('sf-desoto', 'De Soto Golf Club', 'Hot Springs Village', 'AR', 'De Soto');
SELECT pg_temp.add_club('sf-a-desoto', 'DeSoto Country Club', 'Fort Payne', 'AL', 'DeSoto');
SELECT pg_temp.add_club('sf-edgewood', 'Edgewood in the Pines', 'Drums', 'PA', 'Edgewood in the Pines');
SELECT pg_temp.add_club('sf-a-whisper', 'Whispering Pines Golf Course', 'Walkerton', 'IN', 'Whispering Pines');
-- rows that hold the state's full name, or its code in other capitals, as
-- about 170 of production's do
SELECT pg_temp.add_club('sf-full-az', 'Papago Hills Golf Club', 'Tempe', 'Arizona', 'Unknown Course');
SELECT pg_temp.add_club('sf-full-ny', 'Bethpage Village Golf Club', 'Bethpage', 'New York', 'Unknown Course');
SELECT pg_temp.add_club('sf-full-on', 'Glen Abbey Golf Club', 'Oakville', 'Ontario', 'Glen Abbey');
SELECT pg_temp.add_club('sf-kiawah', 'Kiawah Island Golf Resort', 'Kiawah Island', 'sc', 'Ocean', 'Osprey Point');
-- no city and no state (16 and 35 of production's clubs)
SELECT pg_temp.add_club('sf-nowhere', 'Nowhere Links', NULL, '', 'Unknown Course');
SELECT pg_temp.add_club('sf-nostate', 'Nostate Links', 'Lost Springs', NULL, 'Unknown Course');


-- ----------------------------------------------------------------------------
-- 1. Every word must be found, in any order
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(pg_temp.found('torrey pines'),
  ARRAY['Torrey Pines Golf Course / North', 'Torrey Pines Golf Course / South'], 'torrey pines: both courses');
SELECT tests.assert_eq(public.search_courses_public('torrey pines south'),
  '[{"city": "San Diego", "state": "CA", "club_name": "Torrey Pines Golf Course", "course_id": "sf-torrey-2",
     "num_holes": 18, "total_par": 72, "course_name": "South"}]'::jsonb,
  'torrey pines south: the South course, with the same seven fields as before');
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Torrey Pines Golf Course / South'], q)
FROM unnest(ARRAY['south torrey pines', 'torrey south', 'TORREY PINES SOUTH', 'Torrey Pines South',
                  '  torrey   pines  south ', E'torrey\tpines\nsouth', 'torrey pines golf course south',
                  'south pines torrey course golf']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Bethpage NY State Park / Black'], q)
FROM unnest(ARRAY['bethpage black', 'black bethpage', 'bethpage state park black', 'bethpage ny black']) AS q;
SELECT tests.assert_eq(public.search_courses_public('torrey pines zzzz'), '[]'::jsonb, 'one word that matches nothing: no results');
SELECT tests.assert_eq(pg_temp.found('torrey torrey pines south south'), ARRAY['Torrey Pines Golf Course / South'],
  'a word typed twice counts once');
SELECT tests.assert_eq(public.search_courses_public('torrey pines blue'), '[]'::jsonb,
  'words from two different clubs: no results');

-- while the golfer is typing: the last word is half there
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Torrey Pines Golf Course / North', 'Torrey Pines Golf Course / South'], q)
FROM unnest(ARRAY['to', 'tor', 'torr', 'torre', 'torrey', 'torrey p', 'torrey pi', 'torrey pin', 'torrey pines g']) AS q;
SELECT tests.assert_eq(pg_temp.found('torrey pines so'), ARRAY['Torrey Pines Golf Course / South'], 'torrey pines so');
SELECT tests.assert_eq(pg_temp.found('bethpage bl'),
  ARRAY['Bethpage NY State Park / Black', 'Bethpage NY State Park / Blue'], 'bethpage bl: Black and Blue');
-- a word of three letters or more is found inside a longer one too
SELECT tests.assert_eq(pg_temp.found('saw grass'), ARRAY['TPC Sawgrass / Dye’s Valley', 'TPC Sawgrass / Stadium'],
  'saw grass finds Sawgrass');
SELECT tests.assert_eq(pg_temp.found('pine hurst cradle'), ARRAY['Pinehurst Country Club / Cradle'], 'pine hurst finds Pinehurst');


-- ----------------------------------------------------------------------------
-- 2. Short words, city and state
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Papago Golf Club / Papago'], q)
FROM unnest(ARRAY['papago phoenix', 'phoenix papago', 'papago, phoenix, az', 'papago phoenix arizona',
                  'papago golf club phoenix az']) AS q;
-- the code or the full name, whichever the row holds ('AZ' or 'Arizona')
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Papago Golf Club / Papago', 'Papago Hills Golf Club / Unknown Course'], q)
FROM unnest(ARRAY['papago az', 'papago arizona', 'papago AZ', 'Papago, Arizona', 'papago ariz']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Papago Hills Golf Club / Unknown Course'], q)
FROM unnest(ARRAY['papago hills az', 'papago hills arizona', 'papago tempe az']) AS q;
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Bethpage NY State Park / Black', 'Bethpage NY State Park / Blue', 'Bethpage NY State Park / Green',
        'Bethpage NY State Park / Red', 'Bethpage NY State Park / Yellow', 'Bethpage Village Golf Club / Unknown Course'], q)
FROM unnest(ARRAY['bethpage new york', 'bethpage ny', 'new york bethpage']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Glen Abbey Golf Club / Glen Abbey'], q)
FROM unnest(ARRAY['glen abbey on', 'glen abbey ontario', 'glen abbey oakville ontario']) AS q;
-- a code stored in small letters is still that state
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Kiawah Island Golf Resort / Ocean'], q)
FROM unnest(ARRAY['kiawah ocean sc', 'kiawah ocean south carolina', 'kiawah island ocean']) AS q;
SELECT tests.assert_eq(public.search_courses_public('papago california'), '[]'::jsonb, 'the wrong state: no results');
SELECT tests.assert_eq(public.search_courses_public('glen abbey quebec'), '[]'::jsonb, 'the wrong province: no results');

-- a word of one or two letters must start a word. "we", "ko" and "pa" are
-- all inside "Weber Park Golf Course, Skokie", but "ko" starts no word there
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['We Ko Pa Golf Club / Cholla', 'We Ko Pa Golf Club / Saguaro'], q)
FROM unnest(ARRAY['we ko pa', 'we-ko-pa', 'We-Ko-Pa', 'we ko pa az']) AS q;
SELECT tests.assert_eq(pg_temp.found('weber pa'), ARRAY['Weber Park Golf Course / Weber Park'], 'weber pa: "pa" starts "Park"');
SELECT tests.assert_eq(public.search_courses_public('weber ko'), '[]'::jsonb, 'weber ko: "ko" is only inside "Skokie"');
SELECT tests.assert_eq(public.search_courses_public('torrey ne'), '[]'::jsonb, 'torrey ne: "ne" is only inside "Pines"');

-- two-letter words that are also state codes but belong to the name: the
-- courses with the word in their own name come first, then that state's
SELECT tests.assert_eq(pg_temp.found('la jolla'), ARRAY['La Jolla Country Club / La Jolla'], 'la jolla (not Louisiana)');
SELECT tests.assert_eq(pg_temp.found('la quinta'),
  ARRAY['La Quinta Country Club / Unknown Course', 'Bayou Quinta Fixture Club / Unknown Course'],
  'la quinta: La Quinta first, then a Quinta in Louisiana');
SELECT tests.assert_eq(pg_temp.found('in the pines'),
  ARRAY['Edgewood in the Pines / Edgewood in the Pines', 'Whispering Pines Golf Course / Whispering Pines'],
  'in the pines: the club called that first, then a Pines in Indiana');
SELECT tests.assert_eq(pg_temp.found('de soto'), ARRAY['De Soto Golf Club / De Soto', 'DeSoto Country Club / DeSoto'],
  'de soto (not Delaware): written in two words first, then in one');
SELECT tests.assert_eq(pg_temp.found('la jolla ca'), ARRAY['La Jolla Country Club / La Jolla'], '...and with the state added');

-- a state typed as its code: only that state, unless another state's name
-- starts with the same letters; then the exact code comes first
SELECT pg_temp.add_club('sf-por-1', 'Portland Golf Club', 'Portland', 'OR', 'Unknown Course');
SELECT pg_temp.add_club('sf-por-2', 'Heron Lakes Golf Club', 'Portland', 'OR', 'Unknown Course');
SELECT pg_temp.add_club('sf-pme-1', 'Portland Country Club', 'Falmouth', 'ME', 'Unknown Course');
SELECT pg_temp.add_club('sf-pme-2', 'North Shore Fixture Links', 'Portland', 'ME', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Portland Golf Club / Unknown Course', 'Heron Lakes Golf Club / Unknown Course'], q)
FROM unnest(ARRAY['portland or', 'portland oregon', 'portland, OR']) AS q;
SELECT tests.assert_eq(pg_temp.found('portland me'),
  ARRAY['Portland Country Club / Unknown Course', 'North Shore Fixture Links / Unknown Course'],
  'portland me: Maine''s two (the "or" inside "Portland" and "North Shore" finds nothing for "portland or")');
SELECT tests.assert_eq(array_length(pg_temp.found('portland'), 1), 4, 'portland: all four');
SELECT pg_temp.add_club('sf-jmn-1', 'Jackson Golf Club', 'Jackson', 'MN', 'Unknown Course');
SELECT pg_temp.add_club('sf-jms-1', 'Annandale Golf Club', 'Jackson', 'MS', 'Unknown Course');
SELECT pg_temp.add_club('sf-jmi-1', 'Jackson Country Club', 'Jackson', 'MI', 'Unknown Course');
SELECT pg_temp.add_club('sf-jmi-2', 'Cascades Golf Course', 'Jackson', 'MI', 'Unknown Course');
SELECT pg_temp.add_club('sf-jwy-1', 'Snake River Sporting Club', 'Jackson', 'WY', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found_in('jackson mi'),
  ARRAY['Jackson Country Club / Unknown Course (Jackson, MI)', 'Cascades Golf Course / Unknown Course (Jackson, MI)',
        'Jackson Golf Club / Unknown Course (Jackson, MN)', 'Annandale Golf Club / Unknown Course (Jackson, MS)'],
  'jackson mi: Michigan''s two first, then Minnesota''s and Mississippi''s; Wyoming''s not at all');
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Jackson Country Club / Unknown Course', 'Cascades Golf Course / Unknown Course'], q)
FROM unnest(ARRAY['jackson michigan', 'jackson mich']) AS q;
SELECT tests.assert_eq(array_length(pg_temp.found('jackson'), 1), 5, 'jackson: all five');

-- a club with no city or no state is still found by its name
SELECT tests.assert_eq(pg_temp.found('nowhere links'), ARRAY['Nowhere Links / Unknown Course'], 'no city, no state');
SELECT tests.assert_eq(pg_temp.found('nostate lost springs'), ARRAY['Nostate Links / Unknown Course'], 'no state');


-- ----------------------------------------------------------------------------
-- 3. Punctuation
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Pinehurst Country Club / #2'], q)
FROM unnest(ARRAY['pinehurst 2', 'pinehurst #2', 'pinehurst no 2', 'pinehurst no. 2', 'Pinehurst No.2',
                  'pinehurst # 2', '2 pinehurst', 'pinehurst nc #2', 'pinehurst (2)']) AS q;
SELECT tests.assert_eq(pg_temp.found('pinehurst 1'), ARRAY['Pinehurst Country Club / #1', 'Pinehurst Country Club / #10'],
  'pinehurst 1: #1 and #10');
SELECT tests.assert_eq(public.search_courses_public('pinehurst 0'), '[]'::jsonb, 'pinehurst 0: the 0 of #10 starts no word');

-- "St." with and without the dot, typed and stored: each finds all four
-- (A to Z, "Golf & Country Club" reads "golf and country club", so it
-- comes before "Golf Club")
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['St. Andrews Golf & Country Club / St Andrews #1', 'St. Andrews Golf & Country Club / Lakewood',
        'St Andrews Golf Club / Unknown Course', 'Boca Pointe Country Club / St.Andrews'], q)
FROM unnest(ARRAY['st andrews', 'st. andrews', 'St. Andrews', 'st.andrews', 'ST ANDREWS']) AS q;
SELECT tests.assert_eq(array_length(pg_temp.found('andrews st'), 1), 4, 'andrews st: the same four');
SELECT tests.assert_eq(pg_temp.found('st. andrews golf & country club lakewood'),
  ARRAY['St. Andrews Golf & Country Club / Lakewood'], 'the name exactly as it is written');

-- & and the word "and" are the same, typed or in the name; + is a space
SELECT tests.assert_eq(pg_temp.found('black mountain founders'),
  ARRAY['Black Mountain Golf & Country Club / Desert + Founders', 'Black Mountain Golf & Country Club / Founders + Horizon'],
  'black mountain founders: the two combinations with Founders');
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Black Mountain Golf & Country Club / Desert + Founders'], q)
FROM unnest(ARRAY['black mountain desert + founders', 'black mountain desert founders', 'black mountain founders/desert',
                  'black mountain golf & country club desert + founders',
                  'black mountain golf and country club desert and founders',
                  'black mountain golf&country club desert&founders']) AS q;
-- the club written with & comes first when it is typed with "and" (before,
-- "Aberdeen Country Club" and "Aberdeen Golf Club" came first: they are
-- earlier A to Z and the name with & did not have the word "and")
SELECT pg_temp.add_club('sf-aberdeen-1', 'Aberdeen Country Club', 'Longs', 'SC', 'Highlands', 'Meadows');
SELECT pg_temp.add_club('sf-aberdeen-2', 'Aberdeen Golf Club', 'Eureka', 'MO', 'Aberdeen');
SELECT pg_temp.add_club('sf-aberdeen-3', 'Aberdeen Golf & Country Club', 'Boynton Beach', 'FL', 'Aberdeen');
SELECT tests.assert_eq((pg_temp.found_in(q))[1], 'Aberdeen Golf & Country Club / Aberdeen (Boynton Beach, FL)', q)
FROM unnest(ARRAY['aberdeen golf and country club', 'aberdeen golf & country club', 'Aberdeen Golf And Country Club',
                  'aberdeen golf &country club']) AS q;
SELECT tests.assert_eq(array_length(pg_temp.found('aberdeen golf and country club'), 1), 4,
  '...and the other Aberdeens follow: "golf", "and", "country", "club" rule no course out');
-- typed alone, "and" is searched like any other little word, and finds the &
SELECT tests.assert_eq(pg_temp.found('golf and country club aberdeen'),
  pg_temp.found('aberdeen golf & country club'), 'the same list whichever way it is typed');
SELECT tests.assert_true(pg_temp.found('golf & country') @> ARRAY['Aberdeen Golf & Country Club / Aberdeen'],
  'golf & country, with nothing else typed: the clubs that have all three words');

-- apostrophes: typed or not, straight or curly
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Arnold Palmer''s Bay Hill Club & Lodge / Championship', 'Arnold Palmer''s Bay Hill Club & Lodge / Charger'], q)
FROM unnest(ARRAY['palmers', 'palmer''s', 'palmer’s', 'arnold palmers bay hill', 'Arnold Palmer''s Bay Hill Club & Lodge']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Coeur d''Alene Resort Golf Course / Unknown Course'], q)
FROM unnest(ARRAY['coeur d''alene', 'coeur dalene', 'coeur d’alene', 'coeur d alene', 'coeur d''alene id']) AS q;
-- ...and in the name: Dye’s Valley is stored with a curly apostrophe
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['TPC Sawgrass / Dye’s Valley'], q)
FROM unnest(ARRAY['sawgrass dyes valley', 'dye’s valley', 'dye''s valley', 'dyes valley', 'tpc sawgrass dye’s valley',
                  'TPC Sawgrass Dye''s Valley']) AS q;
SELECT pg_temp.add_club('sf-brights', 'Huron Oaks Golf Course', 'Bright’s Grove', 'ON', 'Huron Oaks');
SELECT pg_temp.add_club('sf-usshers', 'Legends on the Niagara Golf Club', 'Niagara Falls', 'ON', 'ussher`s creek');
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Huron Oaks Golf Course / Huron Oaks'], q)
FROM unnest(ARRAY['bright’s grove', 'brights grove', 'huron oaks bright''s grove']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Legends on the Niagara Golf Club / ussher`s creek'], q)
FROM unnest(ARRAY['usshers creek', 'ussher''s creek', 'ussher`s creek']) AS q;

-- a name with accents is found as it is written, in capitals or not, and a
-- capital with an accent is lower-cased like the rest (before, "Île" kept
-- its capital and was never found). Checked where the database takes é for
-- a letter, as production does; a test database that only knows A to Z
-- takes it for a sign, and then there is nothing to check.
SELECT pg_temp.add_club('sf-ile', 'Golf Club de l''Île de Montréal', 'Montréal', 'QC', 'Irlande');
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Golf Club de l''Île de Montréal / Irlande'], q)
FROM unnest(ARRAY['Golf Club de l''Île de Montréal', 'Île de Montréal', 'île de montréal', 'ÎLE DE MONTRÉAL',
                  'golf club de l’île', 'montréal irlande']) AS q
WHERE 'é' ~ '^[[:alpha:]]$';
SELECT tests.assert_eq(pg_temp.found('golf club irlande'), ARRAY['Golf Club de l''Île de Montréal / Irlande'],
  'its plain words find it in any database');
SELECT tests.assert_eq(public.search_courses_public('ile de montreal'), '[]'::jsonb,
  'without the accents it is another word (not done: see "What it does not do")');

-- the signs in the names themselves count as spaces: # - . / ( ) , &
-- (a number typed alone must start a word, so each of these needs its sign
-- read as a space; "north" is a whole word only without its brackets)
SELECT pg_temp.add_club('sf-signs', 'Sign Fixture Club', 'Lost Springs', 'WY',
                        'Blue-7', 'Front.8', 'West/5', 'Green,6', 'Northside', 'Onyx (North)');
SELECT tests.assert_eq(pg_temp.found('sign fixture ' || right(c, 1)), ARRAY['Sign Fixture Club / ' || c], c)
FROM unnest(ARRAY['Blue-7', 'Front.8', 'West/5', 'Green,6']) AS c;
SELECT tests.assert_eq(pg_temp.found('sign fixture north'),
  ARRAY['Sign Fixture Club / Onyx (North)', 'Sign Fixture Club / Northside'], '(North) is the whole word, Northside is not');
-- "Mt." and "Mt" read the same, so both names start with what was typed
-- and they are listed A to Z
SELECT pg_temp.add_club('sf-mt-1', 'Mt Hood Golf Club', 'Welches', 'OR', 'Unknown Course');
SELECT pg_temp.add_club('sf-mt-2', 'Mt. Hood Fixture Club', 'Welches', 'OR', 'Unknown Course');
SELECT pg_temp.add_club('sf-mt-3', 'Mt Angel Hood Fixture Club', 'Welches', 'OR', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Mt. Hood Fixture Club / Unknown Course', 'Mt Hood Golf Club / Unknown Course',
        'Mt Angel Hood Fixture Club / Unknown Course'], q)
FROM unnest(ARRAY['mt hood', 'mt. hood', 'Mt.Hood']) AS q;

-- % _ \ are taken literally, never as wildcards
SELECT pg_temp.add_club('sf-odd', 'Odd 100% Fixture Club', 'Arbor Hill', 'IA', 'A_B', 'Back\Slash');
SELECT tests.assert_eq(pg_temp.found('100%'), ARRAY['Odd 100% Fixture Club / A_B', 'Odd 100% Fixture Club / Back\Slash'],
  '100%: the name that has it');
SELECT tests.assert_eq(pg_temp.found('a_b'), ARRAY['Odd 100% Fixture Club / A_B'],
  'a_b: the course named A_B only (as a wildcard it would find "Arbor Hill" too)');
SELECT tests.assert_eq(pg_temp.found('back\slash'), ARRAY['Odd 100% Fixture Club / Back\Slash'], 'a backslash');
SELECT tests.assert_eq(public.search_courses_public(q), '[]'::jsonb, q)
FROM unnest(ARRAY['%%', '__', '\\', 'torrey%pines', 'torrey_pines', 't%', '_orrey', '%orrey', 'torrey\', 'odd 100_', 'pines %']) AS q;


-- ----------------------------------------------------------------------------
-- 4. Little words never rule a course out
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq((pg_temp.found('papago golf course'))[1], 'Papago Golf Club / Papago',
  'papago golf course: Papago Golf Club, though "course" is nowhere in its name');
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Torrey Pines Golf Course / North', 'Torrey Pines Golf Course / South'], q)
FROM unnest(ARRAY['torrey pines gc', 'torrey pines golf club', 'the torrey pines resort', 'torrey pines cc']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Bethpage NY State Park / Black'], q)
FROM unnest(ARRAY['bethpage state park black course', 'the black course at bethpage', 'bethpage black golf links']) AS q;
SELECT tests.assert_eq(array_length(pg_temp.found('black mountain golf and country club'), 1), 3,
  'black mountain golf and country club: its three courses');
-- ...but a missing little word never beats a better match on the other
-- words: the club called Pebble Beach comes before a "Golf Course" that is
-- only in the city of Pebble Beach
SELECT tests.assert_eq(pg_temp.found('pebble beach golf course'),
  ARRAY['Pebble Beach Golf Links / Pebble Beach', 'Pebble Beach Golf Links / The Hay', 'Spyglass Hill Golf Course / Spyglass Hill'],
  'pebble beach golf course: the Golf Links first');
-- typed on their own, little words are searched like any other word
SELECT tests.assert_eq(pg_temp.found('resort golf course'), ARRAY['Coeur d''Alene Resort Golf Course / Unknown Course'],
  'resort golf course: the one club with all three words');
SELECT tests.assert_eq(pg_temp.found('the'),
  ARRAY['Edgewood in the Pines / Edgewood in the Pines', 'Legends on the Niagara Golf Club / ussher`s creek',
        'Pebble Beach Golf Links / The Hay'], 'the, alone');
-- the last word typed, while it is the start of a little word, never
-- empties the list on the way to "course": with three letters or more it
-- is taken for a little word; with one or two ("c", "co") it is left out
-- when no course has it
SELECT tests.assert_eq((pg_temp.found(q))[1], 'Papago Golf Club / Papago', q)
FROM unnest(ARRAY['papago golf c', 'papago golf co', 'papago golf cou', 'papago golf cour', 'papago golf cours',
                  'papago golf course', 'papago c', 'papago co', 'papago cou', 'papago gol', 'papago res', 'papago th']) AS q;
SELECT tests.assert_eq(pg_temp.found(q), ARRAY['Bethpage NY State Park / Black'], q)
FROM unnest(ARRAY['bethpage black c', 'bethpage black co', 'bethpage black cou', 'bethpage black course', 'bethpage black g',
                  'bethpage black li', 'bethpage ny state park black farmingdale new york co']) AS q;
-- ...only the last word, only the start of a little word, and never a
-- longer word that is no little word
SELECT tests.assert_eq(public.search_courses_public(q), '[]'::jsonb, q)
FROM unnest(ARRAY['co papago', 'cou papago', 'papago cou phoenix', 'papago coux', 'papago co phoenix', 'bethpage black z',
                  'bethpage black zz', 'papago cox']) AS q;
-- ...and when a course does have those letters they are a word like any
-- other: "denver co" is Denver in Colorado, not the Denver in North Carolina
SELECT pg_temp.add_club('sf-denver-nc', 'Westport Fixture Links', 'Denver', 'NC', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found_in(q),
  ARRAY['Pinehurst Country Club / Eighteen Hole (Denver, CO)', 'Pinehurst Country Club / Nine Hole (Denver, CO)'], q)
FROM unnest(ARRAY['denver co', 'denver, CO']) AS q;
SELECT tests.assert_eq(array_length(pg_temp.found('denver'), 1), 3, 'denver: all three');
SELECT tests.assert_eq(pg_temp.found('westport denver co'), ARRAY['Westport Fixture Links / Unknown Course'],
  'westport denver co: no Westport in Colorado, so "co" is left out');
-- "Unknown Course" is what the course list calls a course without a name:
-- it is not searched
SELECT tests.assert_eq(public.search_courses_public(q), '[]'::jsonb, q)
FROM unnest(ARRAY['unknown', 'unknown course', 'papago hills unknown']) AS q;


-- ----------------------------------------------------------------------------
-- 5. The order, rule by rule (the page shows the first 8)
-- ----------------------------------------------------------------------------
-- Rule 1: several words typed, and a course has them in one piece in its
-- club name, course name or city: it comes first. (These are the courses
-- the search found before it took several words.)
-- A club called "The ...", typed without "The": A to Z, and "starts with
-- the first word typed", would put the other Littles first
SELECT pg_temp.add_club('sf-little-1', 'The Little Club', 'Delray Beach', 'FL', 'The Little');
SELECT pg_temp.add_club('sf-little-2', 'Little Apple Golf Club', 'Bellville', 'OH', 'Little Apple');
SELECT pg_temp.add_club('sf-little-3', 'Little Bear Country Club', 'Wyoming', 'IA', 'Little Bear');
SELECT tests.assert_eq(pg_temp.found('little club'),
  ARRAY['The Little Club / The Little', 'Little Apple Golf Club / Little Apple', 'Little Bear Country Club / Little Bear'],
  'little club: The Little Club first');
-- a city typed in full: the club named after it and the clubs in it, before
-- a club that only has the two words apart ("Dodge City", in Kansas)
SELECT pg_temp.add_club('sf-kc-1', 'Kansas City Country Club', 'Mission Hills', 'KS', 'Kansas City');
SELECT pg_temp.add_club('sf-kc-2', 'Hillcrest Country Club', 'Kansas City', 'KS', 'Hillcrest');
SELECT pg_temp.add_club('sf-kc-3', 'Blue Hills Country Club', 'Kansas City', 'MO', 'Blue Hills');
SELECT pg_temp.add_club('sf-kc-4', 'Dodge City Country Club', 'Dodge City', 'KS', 'Dodge City');
SELECT pg_temp.add_club('sf-kc-5', 'Arkansas City Country Club', 'Arkansas City', 'KS', 'Arkansas City');
SELECT tests.assert_eq(pg_temp.found_in('kansas city'),
  ARRAY['Kansas City Country Club / Kansas City (Mission Hills, KS)', 'Blue Hills Country Club / Blue Hills (Kansas City, MO)',
        'Hillcrest Country Club / Hillcrest (Kansas City, KS)', 'Arkansas City Country Club / Arkansas City (Arkansas City, KS)',
        'Dodge City Country Club / Dodge City (Dodge City, KS)'],
  'kansas city: the club named Kansas City, the clubs in Kansas City, then the names with both words, then Dodge City in Kansas');
-- ...also while the city is being typed
SELECT pg_temp.add_club('sf-wl-1', 'The Oregon Golf Club', 'West Linn', 'OR', 'The Oregon');
SELECT pg_temp.add_club('sf-wl-2', 'Avalon Fixture Links', 'Burlington', 'WA', 'North + West', 'West + South');
SELECT tests.assert_eq((pg_temp.found(q))[1], 'The Oregon Golf Club / The Oregon', q)
FROM unnest(ARRAY['west l', 'west li', 'west lin', 'west linn']) AS q;
-- ...and the dots and commas of a name don't break the piece
SELECT tests.assert_eq((pg_temp.found(q))[1:2],
  ARRAY['St. Andrews Golf & Country Club / St Andrews #1', 'St. Andrews Golf & Country Club / Lakewood'], q)
FROM unnest(ARRAY['andrews golf and country', 'st andrews golf & country club']) AS q;

-- Rule 2: every word in the club or course name, before courses that are
-- only in a city of that name
SELECT tests.assert_eq(pg_temp.found('pebble beach'),
  ARRAY['Pebble Beach Golf Links / Pebble Beach', 'Pebble Beach Golf Links / The Hay', 'Spyglass Hill Golf Course / Spyglass Hill'],
  'pebble beach: the Golf Links first, then the other club in the city of Pebble Beach');
-- ...and the state's code counts as part of the name: a city with many
-- courses, the clubs named after the city first, with or without "az"
SELECT pg_temp.add_club('sf-silverado', 'Scottsdale Silverado Golf Club', 'Scottsdale', 'AZ', 'Unknown Course');
SELECT pg_temp.add_club('sf-grayhawk', 'Grayhawk Golf Club', 'Scottsdale', 'AZ', 'Raptor', 'Talon');
SELECT pg_temp.add_club('sf-troon', 'Troon North Golf Club', 'Scottsdale', 'AZ', 'Monument', 'Pinnacle');
SELECT pg_temp.add_club('sf-desert-' || lpad(i::text, 2, '0'), 'Desert Fixture Club ' || lpad(i::text, 2, '0'),
                        'Scottsdale', 'AZ', 'Unknown Course')
FROM generate_series(1, 30) i;
SELECT tests.assert_eq(array_length(pg_temp.found('scottsdale'), 1), 20, 'scottsdale: 37 courses, 20 returned');
SELECT tests.assert_eq((pg_temp.found(q))[1:6],
  ARRAY['Scottsdale Silverado Golf Club / Unknown Course', 'TPC Scottsdale / Champions', 'TPC Scottsdale / Stadium',
        'Desert Fixture Club 01 / Unknown Course', 'Desert Fixture Club 02 / Unknown Course',
        'Desert Fixture Club 03 / Unknown Course'], q || ': the clubs named Scottsdale, then the city''s other clubs from A')
FROM unnest(ARRAY['scottsdale', 'scottsdale az', 'scottsdale, AZ']) AS q;
SELECT tests.assert_eq((pg_temp.found('scottsdale', 25))[25], 'Desert Fixture Club 22 / Unknown Course', '...25 at most');
SELECT tests.assert_eq(array_length(pg_temp.found('scottsdale arizona', 25), 1), 25, 'scottsdale arizona');
SELECT tests.assert_eq(pg_temp.found('pebble beach ca'),
  ARRAY['Pebble Beach Golf Links / Pebble Beach', 'Pebble Beach Golf Links / The Hay', 'Spyglass Hill Golf Course / Spyglass Hill'],
  'pebble beach ca: the same order as without the state');
SELECT tests.assert_eq(pg_temp.found('scottsdale az gray'),
  ARRAY['Grayhawk Golf Club / Raptor', 'Grayhawk Golf Club / Talon'], 'a few more letters narrow it down');
SELECT tests.assert_eq(pg_temp.found('tpc scottsdale stadium'), ARRAY['TPC Scottsdale / Stadium'], 'tpc scottsdale stadium');
SELECT tests.assert_eq(pg_temp.found('tpc stadium'), ARRAY['TPC Sawgrass / Stadium', 'TPC Scottsdale / Stadium'], 'tpc stadium: both');
-- rule 2 wins over rule 5
SELECT pg_temp.add_club('sf-stadium', 'Stadium Fixture Golf Club', 'Scottsdale', 'AZ', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found('stadium scottsdale'),
  ARRAY['TPC Scottsdale / Stadium', 'Stadium Fixture Golf Club / Unknown Course'],
  'both words in the name beats "starts with the first word"');
-- ...and the courses that needed their state's full name come last: the
-- club named Nevada, the club in the town of Nevada, Missouri, then the
-- clubs of the state (A to Z, Black Mountain would come before Frank)
SELECT pg_temp.add_club('sf-nev-1', 'Nevada County Country Club', 'Grass Valley', 'CA', 'Nevada County');
SELECT pg_temp.add_club('sf-nev-2', 'Frank E Peters Municipal Golf Club', 'Nevada', 'MO', 'Frank E Peters Municipal');
SELECT tests.assert_eq((pg_temp.found_in('nevada'))[1:4],
  ARRAY['Nevada County Country Club / Nevada County (Grass Valley, CA)',
        'Frank E Peters Municipal Golf Club / Frank E Peters Municipal (Nevada, MO)',
        'Black Mountain Golf & Country Club / Desert + Founders (Henderson, NV)',
        'Black Mountain Golf & Country Club / Founders + Horizon (Henderson, NV)'],
  'nevada: the name, the town, then the state');
SELECT tests.assert_eq(array_length(pg_temp.found('nevada'), 1), 7, 'nevada: seven in all');
-- the same with the state added: the club in California City before a
-- club in Cathedral City, California (A to Z, Cimarron would come first)
SELECT pg_temp.add_club('sf-cc-1', 'Tierra del Sol Golf Club', 'California City', 'CA', 'Tierra del Sol');
SELECT pg_temp.add_club('sf-cc-2', 'Cimarron Golf Resort', 'Cathedral City', 'CA', 'Boulder Course');
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Tierra del Sol Golf Club / Tierra del Sol', 'Cimarron Golf Resort / Boulder Course'], q)
FROM unnest(ARRAY['california city', 'california city ca', 'california city, CA', 'city california ca']) AS q;

-- Rule 3: the state typed as its code: the club in Columbus, Indiana before
-- a club in Columbus, Ohio whose name has a word that starts with "in"
-- (A to Z, Indian Springs would come first)
SELECT pg_temp.add_club('sf-col-1', 'Otter Creek Golf Course', 'Columbus', 'IN', 'Otter Creek');
SELECT pg_temp.add_club('sf-col-2', 'Indian Springs Fixture Club', 'Columbus', 'OH', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found_in(q),
  ARRAY['Otter Creek Golf Course / Otter Creek (Columbus, IN)', 'Indian Springs Fixture Club / Unknown Course (Columbus, OH)'], q)
FROM unnest(ARRAY['columbus in', 'in columbus']) AS q;
-- ...but not among the courses that have every word in their own name:
-- there the two letters are a word of the name. "ca" starts Carlos as
-- much as Canyon, so California's San Dimas Canyon is not put before San
-- Carlos in Florida (A to Z decides); "de" is a word of "Club de Golf",
-- so Deerfield in Delaware is not put before it
SELECT pg_temp.add_club('sf-san-1', 'San Carlos Golf Course', 'Fort Myers', 'FL', 'San Carlos');
SELECT pg_temp.add_club('sf-san-2', 'San Dimas Canyon Golf Course', 'San Dimas', 'CA', 'San Dimas Canyon');
SELECT tests.assert_eq((pg_temp.found(q))[1:2],
  ARRAY['San Carlos Golf Course / San Carlos', 'San Dimas Canyon Golf Course / San Dimas Canyon'], q)
FROM unnest(ARRAY['san ca', 'ca san', 'San Ca']) AS q;
SELECT pg_temp.add_club('sf-de-1', 'Club de Golf Atlantide', 'Notre-Dame-de-l''Ile-Perrot', 'QC', 'Atlantide', 'Don Quichotte');
SELECT pg_temp.add_club('sf-de-2', 'Deerfield Golf & Tennis Club', 'Newark', 'DE', 'Unknown Course');
SELECT tests.assert_eq((pg_temp.found(q))[1:2],
  ARRAY['Club de Golf Atlantide / Atlantide', 'Club de Golf Atlantide / Don Quichotte'], q)
FROM unnest(ARRAY['club de golf', 'club de', 'Club de Golf A']) AS q;
SELECT tests.assert_true(
  array_position(pg_temp.found('golf de', 25), 'Club de Golf Atlantide / Atlantide')
    < array_position(pg_temp.found('golf de', 25), 'Deerfield Golf & Tennis Club / Unknown Course'),
  'golf de: A to Z, so Club de Golf before Deerfield');

-- Rule 4: whole words before parts of longer words
SELECT tests.assert_eq(pg_temp.found('bay hill'),
  ARRAY['Arnold Palmer''s Bay Hill Club & Lodge / Championship', 'Arnold Palmer''s Bay Hill Club & Lodge / Charger',
        'Bay Hills Golf Club / Bay Hills', 'Bayberry Hills Golf Club / Blue + Red'],
  'bay hill: Bay Hill, then Bay Hills, then Bayberry Hills');
SELECT tests.assert_eq(pg_temp.found('bay hills'),
  ARRAY['Bay Hills Golf Club / Bay Hills', 'Bayberry Hills Golf Club / Blue + Red'], 'bay hills');
-- ...in the city too: the clubs in Jackson before a club in Jacksonville
SELECT pg_temp.add_club('sf-a-jville', 'Hyde Park Fixture Club', 'Jacksonville', 'FL', 'Unknown Course');
SELECT tests.assert_eq((pg_temp.found('jackson'))[4:6],
  ARRAY['Cascades Golf Course / Unknown Course', 'Snake River Sporting Club / Unknown Course',
        'Hyde Park Fixture Club / Unknown Course'],
  'jackson: after the clubs named Jackson, the clubs in Jackson from A, then the one in Jacksonville');

-- Rule 5: the club whose name starts with everything typed, then the clubs
-- whose name starts with the first word
SELECT pg_temp.add_club('sf-ocean-1', 'Ocean City Golf Course', 'Ocean City', 'NJ', 'Ocean City');
SELECT pg_temp.add_club('sf-ocean-2', 'Ocean City Golf Club', 'Berlin', 'MD', 'Unknown Course');
SELECT pg_temp.add_club('sf-ocean-3', 'Ocean Course', 'Hilton Head Island', 'SC', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found('ocean course'),
  ARRAY['Ocean Course / Unknown Course', 'Ocean City Golf Course / Ocean City', 'Ocean City Golf Club / Unknown Course',
        'Kiawah Island Golf Resort / Ocean'],
  'ocean course: the club called Ocean Course, then the names that start with Ocean, then a course called Ocean');
SELECT pg_temp.add_club('sf-naples-1', 'Country Club of Naples', 'Naples', 'FL', 'Unknown Course');
SELECT pg_temp.add_club('sf-naples-2', 'Naples Beach Hotel and Golf Club', 'Naples', 'FL', 'Unknown Course');
SELECT pg_temp.add_club('sf-naples-3', 'Audubon Country Club', 'Naples', 'FL', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Naples Beach Hotel and Golf Club / Unknown Course', 'Country Club of Naples / Unknown Course',
        'Audubon Country Club / Unknown Course'], q || ': the name that starts with Naples, the other name, then the city')
FROM unnest(ARRAY['naples', 'naples fl']) AS q;
-- (with the state's full name typed only the start of the name lifts a
-- club: "florida" is in no club's name, and only the code counts as part
-- of it in rule 2)
SELECT tests.assert_eq(pg_temp.found('naples florida'),
  ARRAY['Naples Beach Hotel and Golf Club / Unknown Course', 'Audubon Country Club / Unknown Course',
        'Country Club of Naples / Unknown Course'], 'naples florida: the name that starts with Naples, then A to Z');

-- Rule 6: with everything else level, the course that has the little
-- words typed comes first (A to Z would put "Golf Club" first)
SELECT tests.assert_eq(pg_temp.found('golf course ocean city'),
  ARRAY['Ocean City Golf Course / Ocean City', 'Ocean City Golf Club / Unknown Course'],
  'golf course ocean city: the Golf Course before the Golf Club');

-- Rules 7 and 8: A to Z by club. Clubs with the same name: the one in a
-- place that was typed first. Inside a club: numbers in number order.
SELECT pg_temp.add_club('sf-oldpine', 'Old Pinehurst Fixture Club', 'Aberdeen', 'NC', 'Unknown Course');
SELECT pg_temp.add_club('sf-sandhills', 'Fixture Sandhills Golf Club', 'Pinehurst', 'NC', 'Unknown Course');
SELECT tests.assert_eq(pg_temp.found_in('pinehurst'),
  ARRAY['Pinehurst Country Club / #1 (Pinehurst, NC)', 'Pinehurst Country Club / #2 (Pinehurst, NC)',
        'Pinehurst Country Club / #3 (Pinehurst, NC)', 'Pinehurst Country Club / #4 (Pinehurst, NC)',
        'Pinehurst Country Club / #5 (Pinehurst, NC)', 'Pinehurst Country Club / #6 (Pinehurst, NC)',
        'Pinehurst Country Club / #7 (Pinehurst, NC)', 'Pinehurst Country Club / #8 (Pinehurst, NC)',
        'Pinehurst Country Club / #9 (Pinehurst, NC)', 'Pinehurst Country Club / #10 (Pinehurst, NC)',
        'Pinehurst Country Club / Cradle (Pinehurst, NC)',
        'Pinehurst Country Club / Eighteen Hole (Denver, CO)', 'Pinehurst Country Club / Nine Hole (Denver, CO)',
        'Old Pinehurst Fixture Club / Unknown Course (Aberdeen, NC)',
        'Fixture Sandhills Golf Club / Unknown Course (Pinehurst, NC)'],
  'pinehurst: the club in Pinehurst with #1 to #10 in number order, the one in Denver, a name that has it, a club in the city');
SELECT tests.assert_eq(pg_temp.found('encanto'),
  ARRAY['Encanto Park Golf Course / Encanto 9', 'Encanto Park Golf Course / Encanto 18'], 'encanto: 9 before 18');
-- clubs with the same name, no place typed: A to Z by city
SELECT pg_temp.add_club('sf-wc-1', 'Willow Creek Country Club', 'Sandy', 'UT', 'Willow Creek');
SELECT pg_temp.add_club('sf-wc-2', 'Willow Creek Country Club', 'Heppner', 'OR', 'Willow Creek');
SELECT tests.assert_eq(pg_temp.found_in('willow creek'),
  ARRAY['Willow Creek Country Club / Willow Creek (Heppner, OR)', 'Willow Creek Country Club / Willow Creek (Sandy, UT)'],
  'willow creek: Heppner before Sandy');
SELECT tests.assert_eq((pg_temp.found_in('willow creek sandy'))[1], 'Willow Creek Country Club / Willow Creek (Sandy, UT)',
  'willow creek sandy');

-- Rule 8: inside a club, the course whose own name has a typed word first
-- (A to Z would put "Par 3", "Irish" and the nameless course first)
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Rancho Park Golf Course / Rancho Park', 'Rancho Park Golf Course / Par 3'], q)
FROM unnest(ARRAY['rancho park', 'rancho park los angeles', 'rancho']) AS q;
SELECT tests.assert_eq(pg_temp.found(q),
  ARRAY['Wolf Creek Golf Course / Wolf Creek', 'Wolf Creek Golf Course / Unknown Course'], q)
FROM unnest(ARRAY['wolf creek mesquite', 'wolf creek']) AS q;
SELECT tests.assert_eq(pg_temp.found('whistling straits'),
  ARRAY['Whistling Straits Golf Course / Straits', 'Whistling Straits Golf Course / Irish'], 'whistling straits');
SELECT tests.assert_eq(pg_temp.found('torrey pines s'),
  ARRAY['Torrey Pines Golf Course / South', 'Torrey Pines Golf Course / North'],
  'torrey pines s: South first (North is there for the S of San Diego)');


-- ----------------------------------------------------------------------------
-- 6. Typing a search one letter at a time: the course meant is in the list
--    after every letter from the second on
-- ----------------------------------------------------------------------------
CREATE TEMP TABLE typing (q text, want text);
INSERT INTO typing VALUES
  ('papago arizona', 'Papago Golf Club / Papago'),
  ('papago, phoenix, az', 'Papago Golf Club / Papago'),
  ('torrey pines south', 'Torrey Pines Golf Course / South'),
  ('bethpage black', 'Bethpage NY State Park / Black'),
  ('bethpage new york', 'Bethpage NY State Park / Black'),
  ('pinehurst no. 2', 'Pinehurst Country Club / #2'),
  ('tpc scottsdale stadium', 'TPC Scottsdale / Stadium'),
  ('st. andrews', 'St. Andrews Golf & Country Club / St Andrews #1'),
  ('we-ko-pa', 'We Ko Pa Golf Club / Cholla'),
  ('bay hill orlando', 'Arnold Palmer''s Bay Hill Club & Lodge / Championship'),
  ('jackson mi', 'Jackson Country Club / Unknown Course'),
  ('portland or', 'Portland Golf Club / Unknown Course'),
  ('rancho park golf course', 'Rancho Park Golf Course / Rancho Park'),
  ('pebble beach golf links', 'Pebble Beach Golf Links / Pebble Beach'),
  -- "course" typed after a name that doesn't have it (before, the list
  -- went empty at "c" and "co")
  ('bethpage black course', 'Bethpage NY State Park / Black'),
  ('papago golf course', 'Papago Golf Club / Papago'),
  ('kiawah island ocean course', 'Kiawah Island Golf Resort / Ocean'),
  ('black mountain golf & country club', 'Black Mountain Golf & Country Club / Desert + Founders'),
  ('aberdeen golf and country club', 'Aberdeen Golf & Country Club / Aberdeen'),
  ('dye’s valley', 'TPC Sawgrass / Dye’s Valley'),
  ('little club', 'The Little Club / The Little'),
  ('kansas city', 'Kansas City Country Club / Kansas City'),
  ('california city ca', 'Tierra del Sol Golf Club / Tierra del Sol'),
  ('west linn', 'The Oregon Golf Club / The Oregon');
SELECT tests.assert_eq(
  (SELECT string_agg('"' || left(t.q, n) || '"', ', ' ORDER BY t.q, n)
   FROM typing t CROSS JOIN LATERAL generate_series(2, length(t.q)) AS n
   WHERE NOT (pg_temp.found(left(t.q, n), 25) @> ARRAY[t.want])),
  NULL, 'typed letter by letter, each of these keeps its course in the list');
-- ...and once finished it is first
SELECT tests.assert_eq((pg_temp.found(t.q))[1], t.want, t.q || ': first when finished') FROM typing t;


-- ----------------------------------------------------------------------------
-- 7. Bounds: short, long, many words, strange input
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.search_courses_public(q), '[]'::jsonb, 'too short: ' || q)
FROM unnest(ARRAY['', ' ', 't', '2', ' t ', 't.', '#2', '..', ', ,', '''', '''''''', '&', ' & ', '’‘`']) AS q;
SELECT tests.assert_eq(public.search_courses_public(NULL), '[]'::jsonb, 'nothing typed');
SELECT tests.assert_eq(public.search_courses_public(NULL, NULL), '[]'::jsonb, 'nothing typed, no limit');

-- 60 characters at most; only the first 8 words are used (the rest of
-- this text matches nothing, and the course is still found)
SELECT 'bethpage ny state park black farmingdale new york ' AS eight_words \gset
SELECT tests.assert_eq(length(:'eight_words' || repeat('z', 10)), 60, '(60 characters)');
SELECT tests.assert_eq(pg_temp.found(:'eight_words' || repeat('z', 10)), ARRAY['Bethpage NY State Park / Black'],
  '60 characters: fine, and a ninth word is not looked at');
SELECT tests.assert_eq(public.search_courses_public(:'eight_words' || repeat('z', 11)), '[]'::jsonb, '61 characters: nothing');
SELECT tests.assert_eq(pg_temp.found('bethpage ny state park black farmingdale new zzzz'), '{}'::text[],
  'the eighth word is looked at');
-- little words don't count towards the 8
SELECT tests.assert_eq(pg_temp.found('the golf course at bethpage ny state park black new york'), ARRAY['Bethpage NY State Park / Black'],
  'eleven words, seven of them to be found');
SELECT tests.assert_eq(pg_temp.found('the golf course at bethpage ny state park black new zzzz'), '{}'::text[],
  '...the eleventh is the seventh that has to be found');
-- a & counts as the one character it is, though it is read as "and"
SELECT 'black mountain golf & country club desert founders the links' AS with_amp \gset
SELECT tests.assert_eq(length(:'with_amp'), 60, '(60 characters, one of them &)');
SELECT tests.assert_eq(pg_temp.found(:'with_amp'), ARRAY['Black Mountain Golf & Country Club / Desert + Founders'],
  '60 characters with a &: fine');
SELECT tests.assert_eq(public.search_courses_public(:'with_amp' || 's'), '[]'::jsonb, '61 characters with a &: nothing');
-- a word typed twice counts once: here 8 different words have to be found,
-- and the eighth is looked at
SELECT tests.assert_eq(pg_temp.found('bethpage bethpage ny state park black farmingdale new york'),
  ARRAY['Bethpage NY State Park / Black'], 'nine words, eight of them different');
SELECT tests.assert_eq(pg_temp.found('bethpage bethpage ny state park black farmingdale new zzzz'), '{}'::text[],
  '...and the eighth different word is looked at');
SELECT tests.assert_eq(public.search_courses_public(repeat('torrey ', 5000)), '[]'::jsonb, '35,000 characters: nothing');
SELECT tests.assert_eq(pg_temp.found(:'eight_words' || repeat(' ', 5000) || ',,,...'), ARRAY['Bethpage NY State Park / Black'],
  'spaces and punctuation don''t count towards the 60');
-- 30 one-letter words: an answer, no error
SELECT tests.assert_true(
  jsonb_array_length(public.search_courses_public((SELECT string_agg(chr(97 + i % 26), ' ') FROM generate_series(0, 29) i))) <= 20,
  '30 one-letter words');
-- only the first 8,000 characters are read: what comes after them is as
-- if it was never typed
SELECT tests.assert_eq(pg_temp.found('torrey pines south' || repeat(' ', 8000) || 'zzzz'), ARRAY['Torrey Pines Golf Course / South'],
  'a word after 8,000 characters is not read');
SELECT tests.assert_eq(public.search_courses_public(repeat(' ', 8000) || 'torrey pines south'), '[]'::jsonb,
  '8,000 spaces first: nothing is left to search');
-- a huge text costs no more than a short one. Before, a million characters
-- (30 one-letter words with dots between them, an ordinary search once
-- cleaned) kept the database busy for more than 4 seconds, and Supabase
-- stops a visitor's request after 3: an error instead of an answer.
DO $$
DECLARE
  t0 timestamptz := clock_timestamp();
  big text := (SELECT string_agg(chr(97 + i % 26) || repeat('.', 33333), '') FROM generate_series(0, 29) i);
BEGIN
  PERFORM tests.assert_eq(length(big), 1000020, '(a million characters)');
  PERFORM tests.assert_eq(jsonb_typeof(public.search_courses_public(big)), 'array', 'a million characters: a list');
  PERFORM tests.assert_eq(jsonb_typeof(public.search_courses_public(repeat('&', 1000000))), 'array', 'a million &: a list');
  PERFORM tests.assert_true(clock_timestamp() - t0 < interval '1 second',
    format('two searches of a million characters took %s', clock_timestamp() - t0));
END $$;
-- ...and the typed text is cleaned up once per search, however many words
-- it has (Postgres counts the calls; before, 30 words made 61)
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('track_functions', 'all', true);
  PERFORM public.search_courses_public((SELECT string_agg(chr(97 + i % 26), ' ') FROM generate_series(0, 29) i));
  SELECT calls INTO n FROM pg_stat_xact_user_functions WHERE funcname = 'dogleg_hcp_pattern';
  PERFORM tests.assert_eq(n, 1::bigint, 'one search cleans the typed text once');
END $$;

-- no text of any shape raises an error: every pair of these pieces, every
-- three of the sharpest ones, and pieces around real words all come back
-- as a list
CREATE TEMP TABLE piece (n int GENERATED ALWAYS AS IDENTITY, p text);
INSERT INTO piece (p) VALUES ('\'), ('%'), ('_'), (''''), ('’'), ('"'), ('.'), ('#'), (' '), ('a'), (','), ('&'), ('+'),
  ('-'), ('('), (')'), ('['), (']'), ('{'), ('*'), ('?'), ('|'), ('^'), ('$'), (E'\t'), ('2'), ('no'), ('and'), ('st'),
  ('é'), ('⛳'), ('cou'), ('golf');
SELECT tests.assert_eq(
  (SELECT count(*) FROM piece a, piece b
   WHERE jsonb_typeof(public.search_courses_public(a.p || b.p)) IS DISTINCT FROM 'array'),
  0, 'every pair of pieces (1,089 searches) gives a list');
SELECT tests.assert_eq(
  (SELECT count(*) FROM piece a, piece b, piece c
   WHERE a.n <= 10 AND b.n <= 10 AND c.n <= 10
     AND jsonb_typeof(public.search_courses_public(a.p || b.p || c.p)) IS DISTINCT FROM 'array'),
  0, 'every three of \ % _ '' ’ " . # space a (1,000 searches) gives a list');
SELECT tests.assert_eq(
  (SELECT count(*) FROM piece a, piece b
   WHERE jsonb_typeof(public.search_courses_public('torrey' || a.p || 'pines ' || b.p, -5)) IS DISTINCT FROM 'array'),
  0, '...also inside and after real words, with a silly limit');
-- a | in what is typed is a space like any other sign (the search uses |
-- inside its own text to keep club, course and city apart)
SELECT tests.assert_eq(pg_temp.found('torrey|pines|south'), ARRAY['Torrey Pines Golf Course / South'], 'torrey|pines|south');
SELECT tests.assert_eq(public.search_courses_public('| |'), '[]'::jsonb, 'a | finds nothing by itself');

-- still one plain SQL function that cannot write, and nothing new to call
SELECT tests.assert_eq(
  (SELECT l.lanname || ' ' || p.provolatile::text || ' ' || array_to_string(p.proconfig, ',') || ' ' || p.prosecdef
   FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid = 'public.dogleg_hcp_course_search(text, integer)'::regprocedure),
  'sql s search_path=public false', 'the search itself: LANGUAGE sql, STABLE, search_path pinned');
SELECT tests.assert_false(
  (SELECT p.prosrc ~* '\m(execute|insert|update|delete|pg_sleep)\M' FROM pg_proc p
   WHERE p.oid = 'public.dogleg_hcp_course_search(text, integer)'::regprocedure),
  'no dynamic SQL and no writes in it');
SELECT tests.assert_eq(pg_get_function_result('public.search_courses_public(text, integer)'::regprocedure), 'jsonb',
  'search_courses_public(text, integer) still returns jsonb');
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(pg_temp.found('bethpage black'), ARRAY['Bethpage NY State Park / Black'], 'a signed-out visitor searches');
SELECT tests.expect_error($q$SELECT public.dogleg_hcp_pattern('bethpage black')$q$, '42501');
SELECT tests.expect_error($q$SELECT public.dogleg_hcp_course_search('bethpage black', 5)$q$, '42501');
RESET ROLE;
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 8. Production size: 22,500 courses in 16,400 clubs, and a search is
--    still quick and still puts the right course first
-- ----------------------------------------------------------------------------
WITH w AS (
  SELECT ARRAY['Oak','Pine','Cedar','Eagle','Fox','Deer','Bear','River','Lake','Stone','Sand','Willow','Maple','Elk',
               'Heron','Falcon','Hawk','Wolf','Quail','Cypress','Magnolia','Palm','Desert','Canyon','Mesa','Prairie',
               'Meadow','Forest','Harbor','Bay','Ocean','Island','Mountain','Valley','Hidden','Rolling','Royal','Indian',
               'Whispering','Twin','Silver','Golden','Crystal','Shadow','Sunset','Sunrise','Rocky','Green','Black','Red'] AS a,
         ARRAY['Hills','Ridge','Creek','Run','Hollow','Glen','Springs','Pines','Oaks','Lakes','Dunes','Links','Trace',
               'Pointe','Landing','Crossing','Bend','Falls','Woods','Meadows','Farms','Ranch','Bluff','Knoll','Brook',
               'Valley','Park','Trails','View','Highlands'] AS b,
         ARRAY['Golf Club','Country Club','Golf Course','Golf & Country Club','Golf Links'] AS c,
         ARRAY['Scottsdale','Naples','Las Vegas','Houston','Tucson','The Villages','Springfield','Portland','Columbus',
               'Franklin','Madison','Salem','Georgetown','Clinton','Greenville','Fairview','Riverside','Arlington',
               'Jackson','Lexington','San Diego','Phoenix','Orlando','Myrtle Beach','Palm Springs'] AS cities,
         ARRAY['AL','AZ','CA','CO','FL','GA','IL','IN','MA','MI','MN','NC','NJ','NV','NY','OH','ON','OR','PA','SC','TX','WA'] AS st
)
INSERT INTO public.clubs (club_id, club_name, city, state, country)
SELECT 'big-' || i, a[1 + (i * 7) % 50] || ' ' || b[1 + (i * 11) % 30] || ' ' || c[1 + (i * 3) % 5],
       cities[1 + (i * 13) % 25], CASE WHEN i % 270 = 3 THEN 'New York' ELSE st[1 + (i * 29) % 22] END, 'USA'
FROM generate_series(1, 16380) i, w;
INSERT INTO public.courses (course_id, club_id, course_name, num_holes, total_par)
SELECT 'big-' || i || '-' || j, 'big-' || i,
       CASE WHEN j > 1 THEN (ARRAY['South','West','Par 3','Executive','Blue + White','Red + Red'])[1 + (i + j) % 6]
            WHEN i % 4 = 0 THEN 'Unknown Course' ELSE 'Championship' END, 18, 72
FROM generate_series(1, 16380) i, generate_series(1, 4) j
WHERE j = 1 OR (i % 8 = 1 AND j <= 4);
ANALYZE public.clubs;
ANALYZE public.courses;
SELECT tests.assert_true((SELECT count(*) FROM public.courses) BETWEEN 22000 AND 23000,
  format('about 22,500 courses (%s)', (SELECT count(*) FROM public.courses)));

SELECT tests.assert_eq(pg_temp.found('torrey pines south'), ARRAY['Torrey Pines Golf Course / South'], 'torrey pines south, among 22,500');
SELECT tests.assert_eq(pg_temp.found('bethpage black'), ARRAY['Bethpage NY State Park / Black'], 'bethpage black, among 22,500');
SELECT tests.assert_eq(pg_temp.found('papago phoenix az'), ARRAY['Papago Golf Club / Papago'], 'papago phoenix az, among 22,500');
SELECT tests.assert_eq((pg_temp.found('papago golf course'))[1], 'Papago Golf Club / Papago', 'papago golf course, among 22,500');
SELECT tests.assert_eq((pg_temp.found('pebble beach'))[1:2],
  ARRAY['Pebble Beach Golf Links / Pebble Beach', 'Pebble Beach Golf Links / The Hay'], 'pebble beach first, among 22,500');
SELECT tests.assert_eq((pg_temp.found('scottsdale'))[1:3],
  ARRAY['Scottsdale Silverado Golf Club / Unknown Course', 'TPC Scottsdale / Champions', 'TPC Scottsdale / Stadium'],
  'scottsdale: the clubs named Scottsdale first, among 22,500');
SELECT tests.assert_eq((pg_temp.found('bay hill'))[1:2],
  ARRAY['Arnold Palmer''s Bay Hill Club & Lodge / Championship', 'Arnold Palmer''s Bay Hill Club & Lodge / Charger'],
  'bay hill: Bay Hill before the 30-odd Bay Hills, among 22,500');
SELECT tests.assert_eq(array_length(pg_temp.found('golf', 500), 1), 25, 'a word nearly every club has: 25 at most');

DO $$
DECLARE
  t0 timestamptz := clock_timestamp();
  q text;
BEGIN
  -- narrow searches, as-you-type ones that match thousands, and the widest
  -- ones there are (every course matches every word)
  FOREACH q IN ARRAY ARRAY['torrey pines south', 'bethpage black', 'papago arizona', 'pinehurst no. 2', 'scottsdale',
                           'to', 'pi', 'golf', 'golf club', 'unknown course', 'a e i o', 'a b c d e f g h',
                           'torrey pines zzzz', 'the villages fl', 'black mountain golf and country club founders',
                           'o l', 'springfield il', 'st andrews', 'la jolla', 'naples florida', 'co', 'c g',
                           'oak hills golf course', 'country club',
                           -- the costliest shapes: nearly every course has the word, and
                           -- it is typed with others or many times over
                           'golf c', 'c c c c c c c c', 'g c g c g c g c',
                           'golf golf golf golf golf golf golf golf golf golf golf golf'] LOOP
    PERFORM public.search_courses_public(q);
  END LOOP;
  PERFORM tests.assert_true(clock_timestamp() - t0 < interval '7 seconds',
    format('28 searches of 22,500 courses took %s', clock_timestamp() - t0));
  RAISE NOTICE '28 searches of 22,500 courses took %', clock_timestamp() - t0;
END $$;
