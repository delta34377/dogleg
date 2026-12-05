# Dogleg SQL test harness

A throwaway local PostgreSQL 16 database that looks enough like production
Supabase to try `database/*.sql` **before** anyone pastes it into the Supabase
SQL editor. It catches syntax errors, files that are not safe to re-run, and,
most importantly, security mistakes: it has Supabase's roles (`anon`,
`authenticated`), its `auth.uid()`, and its table-wide default grants, so a
test can act as a signed-in user and check what that user can and cannot do.

It is a model, not a copy. The real base schema and RLS policies are not in
git. Read [Known differences from production](#known-differences-from-production)
before trusting a green run for anything that depends on them.

| File | What it is |
|---|---|
| `start_local_pg.sh` | Starts (and on first use creates) the local test server on port 54329. Safe to run repeatedly. |
| `run.sh` | Runs the whole suite and prints PASS/FAIL per file. |
| `supabase_shim.sql` | Supabase roles, `auth.users`, `auth.uid()/role()/jwt()`, the `storage` tables and helpers, default grants, and the `tests.*` helpers. |
| `mock_schema.sql` | Our reconstruction of the production tables, triggers, RLS policies and the RPCs that are not in git, plus production's two storage buckets and storage policies (read from production, not guessed). |
| `apply_order.txt` | The real migrations, in the order they are applied (same order as in production). |
| `test_*.sql` | The tests. They run in sorted order: `test_00_smoke.sql`, `test_10_...`, ... |

## Running it locally

```bash
database/tests/start_local_pg.sh   # once per machine boot; prints DATABASE_URL
database/tests/run.sh              # the whole suite, about 2 seconds
database/tests/run.sh smoke        # only test files whose name contains "smoke"
```

`run.sh` starts the server itself if `DATABASE_URL` is not set and nothing is
listening on port 54329. You need PostgreSQL 16: on Ubuntu,
`apt-get install postgresql-16`; on a Mac, `brew install postgresql@16`. The
script looks in `/usr/lib/postgresql/16/bin`, then for `pg_config`, then on
`PATH`. Set `PG_BIN` to point it somewhere else. The data lives in
`$TMPDIR/dogleg-pg-harness`, or in `PGHARNESS_DIR`, which may be a symlink.
When the script runs as root, the server runs as the `postgres` OS user, and
that user must be able to reach the real data folder, so keep it under `/tmp`.

What `run.sh` does, in a new database with a unique name (so parallel runs
never collide):

1. applies `supabase_shim.sql`, then `mock_schema.sql`;
2. applies every file in `apply_order.txt`;
3. applies those files **again**. Each migration must be safe to re-run,
   because the founder may paste one twice. Skip this step with `IDEMPOTENCY_CHECK=0`;
4. runs each `test_*.sql` in **its own copy** of that migrated database, so
   tests never see each other's data;
5. drops everything, prints a summary, and exits non-zero if anything failed.

Every file runs with `psql -X -q -v ON_ERROR_STOP=1`. The first error stops
that file and marks it FAIL, and the failing `file:line` and message are printed.

| Variable | Effect |
|---|---|
| `DATABASE_URL` | Admin connection. Default `postgres://postgres@localhost:54329/postgres`. Must be a superuser. |
| `KEEP_DB=1` | Keep the databases and print their URLs, so you can inspect them with `psql <url>`. |
| `VERBOSE=1` | Show all output, including NOTICEs and query results. |
| `MOCK_SCORES_TYPE=jsonb` | Make `rounds.scores_by_hole` and `course_pars` `jsonb` (or `json`, or `'text[]'`) instead of `integer[]`. |
| `MOCK_PLAYED_AT_TYPE=date` | Make `rounds.played_at` a `date` (or `timestamp`) instead of `timestamptz`. |

Production's real types for these columns are unknown (`database/README.md`
shows the founder how to look them up). Before shipping SQL that reads them,
run the suite in each variant:

```bash
for s in 'integer[]' jsonb json 'text[]'; do for p in timestamptz date timestamp; do
  MOCK_SCORES_TYPE=$s MOCK_PLAYED_AT_TYPE=$p database/tests/run.sh || echo "FAILED: $s / $p"
done; done
```

The year wrap (`year_wrap.sql`) reads every one of these columns, and more
that production may type differently, so its two test files
(`test_growth_81_year_wrap.sql` and `test_growth_82_year_wrap_perf.sql`,
both matched by `year_wrap`) run in all **12** combinations before it
ships; the full suite runs in CI's 3:

```bash
for s in 'integer[]' jsonb json 'text[]'; do for p in timestamptz date timestamp; do
  MOCK_SCORES_TYPE=$s MOCK_PLAYED_AT_TYPE=$p database/tests/run.sh year_wrap || echo "FAILED: $s / $p"
done; done
```

`json` is the one that catches most mistakes: unlike `jsonb` it has no `=`
operator, so `a IS DISTINCT FROM b`, `DISTINCT`, `GROUP BY`, `UNION` or a row
comparison over a `json` value is an **error** ("operator does not exist:
json = json"), even when another part of the condition already decides the
result (`is_new OR a IS DISTINCT FROM b`), because the whole expression is
planned first. Compare such columns as `to_jsonb(a) IS DISTINCT FROM
to_jsonb(b)`. `test_stats_70_json_columns.sql` also turns the columns
`stats_layer.sql` adds itself (`achievements`, `stats_by_hole`) and `tee_data`
into `json`.

## Running it in GitHub Actions

Only the `psql` client is needed, and it is preinstalled on `ubuntu-latest`.
The `database` job in `.github/workflows/ci.yml` runs the suite on every push
and pull request, three times: with the default types, with `jsonb` /
`date`, and with `json` / `timestamp`. A minimal job looks like this:

```yaml
name: sql-tests
on: [push, pull_request]
jobs:
  sql:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_PASSWORD: postgres
        ports: ["5432:5432"]
        options: >-
          --health-cmd pg_isready --health-interval 5s --health-timeout 5s --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - run: database/tests/run.sh
        env:
          DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
      - run: database/tests/run.sh
        env:
          DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
          MOCK_SCORES_TYPE: jsonb
          MOCK_PLAYED_AT_TYPE: date
      - run: database/tests/run.sh
        env:
          DATABASE_URL: postgres://postgres:postgres@localhost:5432/postgres
          MOCK_SCORES_TYPE: json
          MOCK_PLAYED_AT_TYPE: timestamp
```

### Tests that need `dblink`

`test_claim_30_concurrency.sql` checks that two claims of one name, made at
the same moment in two real sessions, leave exactly one winner. It opens
those sessions with the `dblink` extension (`CREATE EXTENSION dblink` in its
own test database) to `host=localhost` on the server's port, as the same
user, with no password. That works with `start_local_pg.sh` and should work
with the `postgres:16` service container in GitHub Actions (contrib is
installed and localhost is trusted inside the container). Where `dblink` or
that connection isn't available, the file prints a `WARNING` and skips only
the simultaneous cases; everything else in it still runs. So a PASS with
warnings on that file means the concurrency cases didn't run: run it with
`VERBOSE=1` to see why.

`test_loop2_35_simultaneous.sql` (first rounds posted at the same moment:
two invitees of one golfer with room for one more note, and one golfer
posting two rounds at once) and the busy-table and lock-order cases in
`test_loop2_50_reruns_lists.sql` (`first_round_notes.sql` stops after 3 s
when another session holds the rounds table; a round posted while the file
runs, which writes a notification a second later, is waited for instead of
deadlocking; pasting it again while a round being posted holds the
first-round record neither waits nor stops) use `dblink` the same way, and skip the same way with a
`WARNING`.

`test_loop2_10_first_round_notes.sql` always shows `PASS (1 warning(s))`.
That one `WARNING` is expected, and has nothing to do with `dblink`: its
section 10 renames the first-round record table on purpose to show that a
round still posts, and the note's trigger logs "dogleg_invite_first_round_note:
round ... skipped". Two or more warnings on that file are worth a look
with `VERBOSE=1`.

## Adding a migration

Put the file in `database/` and add its repo-relative path to
`apply_order.txt`, in the position the founder will run it. From then on every
test runs against a database that has it applied twice.

## Writing a test

A test is a plain SQL script named `test_NN_topic.sql`. You act as a user by
setting the JWT claims and switching role, just as PostgREST does for each
browser request:

```sql
SELECT tests.login_as(:'alice');   -- sets request.jwt.claims (sub, role, email)
SET ROLE authenticated;            -- from here on, grants and RLS apply
...                                -- what Alice's browser could do
RESET ROLE;                        -- back to the all-powerful owner
SELECT tests.logout();
```

`SET ROLE` cannot run inside a function, so the script does it itself. For a
signed-out visitor use `tests.login_anon()` with `SET ROLE anon`. For a
server holding the service key use `tests.login_service_role()` with
`SET ROLE service_role`.

### Worked example

```sql
-- test_30_comments.sql — only the author can delete a comment
SELECT tests.create_user('alice@example.test') AS alice \gset
SELECT tests.create_user('bob@example.test')   AS bob   \gset
SELECT tests.create_course('c1') AS course \gset

-- Alice posts a round and comments on it (as the browser would)
SELECT tests.login_as(:'alice');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
         'user_id', :'alice', 'course_id', :'course', 'total_score', 90,
         'played_at', '2026-08-01T00:00:00')) ->> 'id' AS round_id \gset
SELECT tests.api_insert('public.comments', jsonb_build_object(
         'user_id', :'alice', 'round_id', :'round_id', 'content', 'Great day')) ->> 'id' AS comment_id \gset
RESET ROLE;

-- Bob tries to delete it: RLS doesn't raise an error, it just matches 0 rows
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.assert_eq(
  tests.exec_count(format('DELETE FROM public.comments WHERE id = %L', :'comment_id')), 0,
  'Bob cannot delete Alice''s comment');
-- ...and he cannot post a comment pretending to be Alice
SELECT tests.expect_error(
  format($q$INSERT INTO public.comments (user_id, round_id, content) VALUES (%L, %L, 'fake')$q$,
         :'alice', :'round_id'),
  '42501');
RESET ROLE;

-- Check the real state as the database owner
SELECT tests.assert_eq((SELECT count(*) FROM public.comments WHERE id = :'comment_id'), 1,
                       'the comment is still there');
```

`test_scoreboard_10_baseline.sql` and `test_scoreboard_20_claims.sql` run
the read-only reports in `database/scoreboard/` exactly as pasted, with
writes switched off, and check their rows and that they show counts only.

`test_growth_81_year_wrap.sql` covers `get_year_wrap` (the year wrap
film's data): whose rounds, the hole-slot rules (nines included, and
which round a course's card comes from), clubs and map
coordinates (a custom course's typed state and name from its public
rounds), the handicap series, the video switch, its self-test, and
columns production may lack (it drops them with `ALTER TABLE` near the
end, which is fine because every test file gets its own database). It
also shows how to break a helper on purpose and put it back
(`pg_get_functiondef`), and how to re-paste a migration with `\ir` to
prove a re-run keeps a switch as set. `test_growth_82_year_wrap_perf.sql`
times it for a golfer with 400 rounds (run with `VERBOSE=1` to see the
timing) and checks the capped lists: at most 60 handicap points, exactly
the 49 spread days and each month's last rated day (also for a golfer
with rated days in all 12 months).

`test_storage_10_photo_policies.sql` covers the photo storage rules
(`storage_policies.sql`, its rollback and its read-only check). There is
no Storage server here, so it runs the SQL the Storage server runs for
each app call, as the caller: a plain INSERT for an upload, INSERT ... ON
CONFLICT ... DO UPDATE ... RETURNING for an upload over the same name,
DELETE ... RETURNING for a remove, and SELECT for a listing. A SQL DELETE
on `storage.objects` is refused (as in production) unless
`storage.allow_delete_query` is `'true'`, so the test turns that on, as the
Storage server does. It runs the check file exactly as pasted, with psql's
`\o` to a temporary file, and reads the lines back.

`test_00_smoke.sql` is a longer example. It posts rounds through the stats
trigger, uses the feed, reactions and notifications, and checks that the
`is_admin` hole stays closed. `test_security_*.sql` cover
`security_hardening.sql` (column lockdown, own-rows-only and ban policies,
privacy, the phone-number clean-up, `get_public_round`, its preflight and
re-runs).

### Helpers (schema `tests`)

| Helper | Use |
|---|---|
| `tests.create_user(email [, username])` → uuid | `auth.users` row plus the `profiles` row the app creates on first sign-in. The username defaults to the part of the email before `@`. |
| `tests.user_id(email)` → uuid | Look up a test user, for example inside a `DO` block. |
| `tests.make_admin(uuid)` | Set `profiles.is_admin` the legitimate way, as the owner. |
| `tests.create_course([course_id [, num_holes]])` → course_id | A club, a par-72 course (stroke index 1-18) and the tee `<course_id>-white`, rated 71.5/130 (front nine 35.8/128, back nine 35.7/132). With `num_holes = 9`, only the front nine has pars and ratings. |
| `tests.login_as(uuid)` / `login_anon()` / `login_service_role()` / `logout()` | Set or clear `request.jwt.claims`. |
| `tests.api_insert(table, row_jsonb)` → jsonb | Insert exactly as `supabase.from(t).insert(row).select().single()` does. Only the keys you pass become columns, so column grants are checked for exactly those. Returns the stored row after triggers. |
| `tests.api_update(table, changes_jsonb, where_sql)` → bigint | `supabase.from(t).update(changes).eq(...)`. Returns rows changed: 0 means RLS filtered the rows out. |
| `tests.expect_error(sql, sqlstate [, message_like])` | Runs `sql` as the **current** role and requires it to fail with that SQLSTATE (and an `ILIKE` message match, if given). |
| `tests.exec_count(sql)` → bigint | Rows touched by an INSERT, UPDATE or DELETE run as the current role. |
| `tests.query_count(sql)` → bigint | Rows a SELECT returns for the current role. |
| `tests.assert_true / assert_false (cond, msg)` | NULL counts as a failure. |
| `tests.assert_eq(actual, expected, msg)` | NULL-safe. Compares across numeric types, so `count(*)` can be checked against `3`. |
| `tests.assert_null / assert_not_null (value, msg)` | |

Useful SQLSTATEs:

| SQLSTATE | Meaning |
|---|---|
| `42501` | Permission denied, or a new row violates an RLS policy. |
| `23514` | CHECK violation. |
| `23505` | Unique violation. |
| `23502` | NOT NULL violation. |
| `P0001` | Plain `RAISE EXCEPTION`, such as "Admin access required". |
| `PGRST204` | Not a SQLSTATE. It is PostgREST's "unknown column" error. Here an unknown column raises `42703`. |

### Tips and gotchas

- **psql variables are not substituted inside quotes or `$$` bodies.** Build
  SQL text with `format('... %L', :'alice')`, or call `tests.user_id('alice@...')`
  inside `DO` blocks. Capture values with `SELECT ... AS name \gset`.
- **RLS filters, it doesn't raise.** A blocked UPDATE or DELETE affects 0 rows
  with no error. Check `exec_count` or `api_update`. Only INSERTs (WITH CHECK)
  and missing GRANTs raise `42501`.
- **Assert the true state after `RESET ROLE`.** As the owner you see every
  row. As a user you see what RLS shows that user, which is useful too.
- **Each statement autocommits**, like one API request each. Put rounds that
  must be in order in separate statements.
- **Re-running a migration inside a test:** `\ir ../stats_layer.sql`. The path
  is relative to the test file.
- A `WARNING` (for example the stats trigger's "dogleg_round_before_insert
  failed") does not fail a file, but `run.sh` counts warnings next to PASS.
  Run with `VERBOSE=1` to read them.
- **Documenting a known hole:** label the assertion `VULNERABLE TODAY: ...`,
  so the fix's author knows to flip it to an `expect_error` (section 4 of
  `test_00_smoke.sql` was written that way until `security_hardening.sql`
  closed the `is_admin` hole).
- **Testing that a migration refuses to run:** wrap the `\ir` in
  `\set ON_ERROR_STOP 0` / `\set ON_ERROR_STOP 1` and then assert that
  nothing changed (see section 5 of `test_security_50_rerun.sql`).

## Known differences from production

Everything marked `UNCERTAIN` in `mock_schema.sql` is a guess. Where
production is unknown, the mock deliberately takes the **riskier** plausible
choice, so SQL that passes here should also be safe on a stricter setup.

1. **The base schema is reconstructed**, from the frontend's queries, the
   import script, `docs/` and what `database/*.sql` reads. Production may have
   other columns, constraints, indexes, triggers or policies. Notable guesses:
   - `rounds`: `played_at timestamptz` (variants available), `scores_by_hole`
     and `course_pars integer[]` (variants `jsonb`, `json`), `tee_data jsonb`
     (`json` in `test_stats_70_json_columns.sql`), no FK from `course_id`,
     `holes_played integer DEFAULT 18` already present.
   - `courses.pars` and `handicaps` are `text[]` ("pars come as strings").
     Tee ratings are `numeric`.
   - `profiles.username` is UNIQUE (case-sensitive) and `profiles.handicap` is
     `numeric`. `profiles.is_admin` exists before the migrations, as
     `admin_security_audit.sql` shows it did. `handicap_index` does not, because
     `stats_layer.sql` adds it.
   - FKs from reactions, comments and notifications to rounds use `ON DELETE
     CASCADE`. `follows` has UNIQUE(follower_id, following_id). `reactions` has
     no unique constraint.
   - The shape of nine-hole course data in `courses`/`tees` is unknown
     (STATS-6). Adjust the row from `tests.create_course(..., 9)` in your test
     to the shape you want to cover.
2. **RLS policies are modelled on the Supabase tutorial.** Everything is
   readable by everyone, including private and soft-deleted rounds, and each
   user can insert, update or delete their own rows. That includes a rounds
   UPDATE policy, which may not exist in production (ENTRY-4). Notifications
   have exactly the policies `notifications_hardening.sql` cleans up, and
   app_settings writes are admin-only. Policy **names** are guesses, so SQL that
   `DROP POLICY`s production policies by name proves little here. Prefer
   GRANT/REVOKE, which do not depend on names. Whether signed-out visitors
   (anon) may read `clubs`, `courses` and `tees` in production is not
   known (the mock lets them); `handicap_page.sql` reads them as the owner
   in its own functions, so the /handicap page works either way.
3. **Triggers and RPCs that are not in git are stubs.** The short-code
   generator is modelled as a BEFORE INSERT trigger that runs with the
   caller's rights. If production uses an AFTER INSERT UPDATE instead,
   column REVOKEs on `short_code` would break inserts there, and only there.
   The original `create_notification()` runs with the caller's rights.
   `update_follow_counts()` is SECURITY DEFINER. `mark_notifications_checked()`
   is modelled as SECURITY INVOKER, so it needs UPDATE on
   `profiles.last_notifications_check`. The admin RPCs (`get_all_*_admin`,
   `delete_*_admin`, `toggle_user_ban_admin`), `get_my_rounds_with_everything`
   and `search_golf_courses` take their **signatures from the frontend's
   `.rpc()` calls, and their bodies are guesses**. `is_admin(uuid)`'s parameter
   name is unknown. Not modelled at all: `ban_user_admin`, `count_all_*_admin`
   and the analytics RPCs.
   **Never reference a not-in-git function by signature in production SQL**
   (REVOKE, ALTER, or CREATE OR REPLACE, which cannot rename parameters)
   without checking its real signature there first. Such a statement would
   pass here and abort the whole migration in production.
4. **Owner privileges.** The harness applies everything as a real superuser.
   In Supabase the SQL editor's `postgres` role is *not* a superuser, though
   it does bypass RLS as table owner. SQL that needs superuser powers
   (event triggers, `ALTER SYSTEM`, changing objects in `auth` or `storage`)
   passes here and fails there. One exception: production lets `postgres`
   create and drop policies on `storage.objects` and `storage.buckets`
   (Supabase's `supautils.policy_grants`), which is how
   `storage_policies.sql` works there.
5. **No PostgREST, Auth or Storage servers.** `tests.api_insert/api_update`
   imitate PostgREST's column handling, but PostgREST's error codes (`PGRST...`),
   `return=representation` details and schema cache do not exist here. The
   `storage` schema is a stub: production's `buckets` and `objects` tables
   (without `path_tokens`), their RLS, grants, unique indexes and two
   triggers, and `storage.foldername()`/`filename()`/`extension()`, copied
   on 2026-12-04. There is no Storage server, so tests run its SQL
   themselves (see `test_storage_10_photo_policies.sql`), and its list
   functions (`storage.search` and friends), versioning and lifecycle
   features are not here. There are no Supabase Auth triggers. JWT claims
   are set per session rather than per transaction.
6. **Server settings.** TimeZone is UTC, like Supabase. The collation is `C`,
   so text ordering and `lower()` on non-ASCII text may differ. `fsync` is off.
7. **Data volume.** Tests run on a handful of rows, so performance problems
   (STATS-8, SOCIAL-11) do not show up here.

### Before pasting a migration into production

The assumptions that matter for your change can be checked read-only in the
Supabase SQL editor:

```sql
-- column types the harness had to guess
select table_name, column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name in ('rounds','profiles','courses','tees')
order by table_name, ordinal_position;
-- RLS policies (compare with mock_schema.sql section 7)
select tablename, policyname, cmd, roles, qual, with_check from pg_policies
where schemaname = 'public' order by tablename, cmd;
-- triggers on rounds/profiles, and whether each runs as definer
select c.relname, t.tgname, p.proname, p.prosecdef
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
where not t.tgisinternal and c.relname in ('rounds','profiles','reactions','comments','follows');
-- real signatures of functions that are not in git
select oid::regprocedure, prosecdef from pg_proc
where pronamespace = 'public'::regnamespace
  and (proname like '%admin%' or proname in ('mark_notifications_checked', 'get_my_rounds_with_everything'));
```
