// Year wrap v2 ("Your 2026 film"): the frozen shapes every part of the film
// build agrees on. Documentation only, plus a few constants.
//
// The full build plan explains each shape and who owns which file. This file
// holds the JSDoc types the SQL function, the data layer, the film engine and
// the React shell share, and the numbers (frame, cross-fade, durations, caps,
// toggles, video sizes) that must not drift between them. It has no runtime
// code beyond the exported constants below.
//
// Precedence: the founder's decisions, then the build plan, then the spec.
// To change anything here, ask the planner: implementers don't edit it.
//
// Files in the main bundle (InvitePage, ProtectedRoute, Feed) must NOT import
// this file: everything else that imports it lives in the lazy /recap chunk.

// ---- Constants ----------------------------------------------------------

/** The logical frame, in canvas units (u). y grows downward; text positions are baselines. */
export const FRAME = Object.freeze({ W: 360, H: 640 })

/** The cross-fade between two beats, in seconds. */
export const XF = 0.35

/**
 * B3's wipe (its green card rises), in seconds: the beat before it stays at
 * alpha 1 until the wipe completes at B3's localT WIPE (film/timeline.js).
 */
export const WIPE = 0.5

/** Every beat's motion is complete by `dur - SETTLE_MARGIN`. */
export const SETTLE_MARGIN = 0.4

/** Export frame rate. */
export const FPS = 30

/** No meaningful text is drawn smaller than this, in u. */
export const MIN_TEXT_U = 13

/**
 * The film's length cap in seconds: 60 s, every story's limit (there is one
 * film: what the golfer watches is what the video shows). The longest
 * possible plan is 51.85 s without the photos part and 57.35 s with it,
 * nine photos (founder feedback round 1: the birdies hold longer, and the
 * map's camera visits each group of nearby courses; founder, 2026-12-04: no
 * best-ball card, which held 8 s, so the photos page always has room for
 * its nine photos, and the map and the end card are never shortened for
 * it). The photos part goes in last (plan.js fitPhotos): it never pushes
 * another part out of the film.
 */
export const CAP = 60

/** The order beats always appear in (a plan uses a subset, never reordered). */
export const BEAT_ORDER = Object.freeze([
  'cover', 'shots', 'best', 'birdies', 'courses', 'map', 'handicap', 'photos', 'end',
])

/**
 * Durations in seconds, by beat id and variant. `handicap` is keyed by chart / short.
 * Three are worked out per film by plan.js and these are their bounds:
 * `birdies.few` / `birdies.grid` are the longest (birdieTiming: up to 13
 * cells land 0.34 s apart, under 3 a second; with 14 or more, every one after
 * the sixth lands at one faster pace, the last by about 5.4 s (0.325 s apart
 * at 14 cells, 0.19 s at 20, over 5 a second); the finished grid holds 3 s),
 * and `map` is the
 * shortest (mapTour.js: the camera's visits; at most MAP_MAX_DUR).
 */
export const BEAT_DURATIONS = Object.freeze({
  cover: Object.freeze({ default: 2.8 }),
  shots: Object.freeze({ months: 6.5, rounds: 6.5, lite: 6.5 }),
  best: Object.freeze({ card: 7.5, nocard: 5.0 }),
  // Each finished layout holds at least 3 s before the cross-fade (founder
  // feedback round 1: 5.5 / 6.0 / 6.5 / 5.0 / 4.0 s "goes too quickly")
  birdies: Object.freeze({ one: 7.2, few: 6.9, grid: 9.5, pars: 7.2, lite: 6.0 }),
  courses: Object.freeze({ tiles: 6.0, one: 5.0, lite: 3.0 }),
  // At least 8.0 s: the end line ("Farthest apart: ...") stays fully in for
  // 1.65 s before the next beat's cross-fade (final pass round 1); a replay
  // with camera moves runs longer (mapTour.js)
  map: Object.freeze({ regional: 8.0, national: 8.0 }),
  handicap: Object.freeze({ chart: 5.5, short: 4.0 }),
  // "My year in photos" (worked out per film, recap/photos.js photosTiming):
  // nothing moves before the cross-fade into it is over (0.35 s); up to 9
  // photos, the finished page still for 2.3 s. The longest (9 photos)
  photos: Object.freeze({ pile: 5.85 }),
  end: Object.freeze({ default: 5.0 }),
})

/** The map's longest duration (seconds): with it, the longest plan is 57.35 s (CAP). */
export const MAP_MAX_DUR = 11.5

/**
 * Over a cap (never with real data), the planner drops beats in this order.
 * The photos part is not in it: it is fitted after this, into the room left
 * (plan.js fitPhotos), and never takes another part out.
 */
export const DROP_ORDER = Object.freeze(['map', 'handicap', 'courses', 'birdies'])

/** `planFilm(..., { exclude })` throws CannotExclude for these: the film falls back to StoryFallback. */
export const CANNOT_EXCLUDE = Object.freeze(['cover', 'end'])

/** The switches on the end screen, all on by default (founder decisions; Photos 2026-12-04). They change the one film. */
export const DEFAULT_TOGGLES = Object.freeze({ courseNames: true, map: true, handicap: true, photos: true })

/**
 * The photos part (recap/photos.js): at most `max` photos, and no part with
 * fewer than `min` usable photos (every round's photo, private rounds'
 * included; none with the Photos switch off).
 */
export const PHOTOS = Object.freeze({ max: 9, min: 3 })

/** Export sizes, best first. `scale` is device px per u. */
export const VIDEO_SIZES = Object.freeze([
  Object.freeze({ width: 1080, height: 1920, bitrate: 2500000, scale: 3, codec: 'avc1.640028' }),
  Object.freeze({ width: 720, height: 1280, bitrate: 1500000, scale: 2, codec: 'avc1.42001f' }),
])

/** The poster PNG: the film's last frame at x3. */
export const POSTER = Object.freeze({ width: 1080, height: 1920, scale: 3 })

/** `error.name` values exportFilm can reject with. */
export const EXPORT_ERRORS = Object.freeze(['NoVideo', 'AbortError', 'BeatError', 'EncodeError'])

// ---- 1. SQL: get_year_wrap(p_year, p_tz) --------------------------------
//
// RETURNS jsonb = get_year_recap(year) (every v1 key, byte for byte) || { wrap }.
// The frontend reads `wrap` only through normalizeWrap (below).

/**
 * @typedef {Object} WrapJson
 * @property {number} version            2
 * @property {string} today              'YYYY-MM-DD' in the caller's time zone
 * @property {string} tz                 the time zone used (echo; never stored)
 * @property {{video: boolean}} settings admin OR app_settings.year_wrap.video ("true"/"t"/"1"/"yes"/"on")
 * @property {{joined_on: (string|null), rounds_before_year: number}} tenure
 * @property {WrapRoundJson[]} rounds     <= 150, oldest first (the newest 150 of the year)
 * @property {number} rounds_total
 * @property {boolean} truncated          rounds_total > 150
 * @property {WrapCourseJson[]} courses   <= 40, most played first
 * @property {number} courses_total
 * @property {WrapClubJson[]} clubs       <= 40, most played first
 * @property {number} clubs_total
 * @property {{on: string, index: number}[]} handicap_series  <= 60, one per distinct rated play date, by date (more than 60: each month's last always, the rest evenly spread)
 */

/**
 * @typedef {Object} WrapRoundJson
 * @property {string} id
 * @property {string|null} code          short_code
 * @property {string} on                 'YYYY-MM-DD' played date
 * @property {string} course_key         course_id, or 'name:<club>|<course>' (as v1)
 * @property {string} club_key           clubs.club_id, else 'course:' || course_key
 * @property {string|null} course        rounds.course_name
 * @property {string|null} club          rounds.club_name, else clubs.club_name
 * @property {number|null} holes         scored holes when hole by hole, else holes_played/declared
 * @property {number} score              total_score
 * @property {number|null} f9
 * @property {number|null} b9
 * @property {number|null} par           the REAL par (never v1's default 72), or null
 * @property {(number|null)[]|null} scores  18 slots, 1..20 or null
 * @property {(number|null)[]|null} pars    18 slots, 3..6 or null (null for a fake all-4s card)
 * @property {(number|null)[]|null} yards   18 slots, 50..800 yards or null (metres converted)
 * @property {boolean} nine_course       holes 10-18 replay 1-9 (pars/yards aligned by SQL)
 * @property {boolean} private
 * @property {boolean} counts            dogleg_counts_for_records
 * @property {boolean} rated             differential is set
 * @property {number|null} dog           dogleg_score
 * @property {number|null} better        strokes_vs_usual (positive = better than usual)
 * @property {string[]} badges           distinct achievement type strings
 * @property {number} same_day           the caller's rounds that year on that date
 * @property {string|null} [photo]       rounds.photo_url, the round's one photo: a public URL in the
 *                                       project's own round-photos storage bucket, else null (normalizeWrap)
 */

/**
 * @typedef {Object} WrapCourseJson
 * @property {string} course_key
 * @property {string} club_key
 * @property {string|null} course
 * @property {string|null} club
 * @property {number} rounds
 * @property {number} public_rounds
 * @property {number|null} best          min score of counting rounds
 * @property {number|null} num_holes
 * @property {(number|null)[]|null} pars       18, from the round with the most pars
 * @property {(number|null)[]|null} si         18 stroke indexes 1..18 (null on a nine-hole course)
 * @property {(number|null)[]|null} tee_yards  18, from the latest round there with yards
 * @property {boolean} private_only
 * @property {string|null} last_on
 */

/**
 * @typedef {Object} WrapClubJson
 * @property {string} club_key
 * @property {string|null} name
 * @property {number|null} lat           null unless valid (and not 0,0)
 * @property {number|null} lng
 * @property {string|null} state         raw upper text (code or full name; the client normalises)
 * @property {string|null} country
 * @property {number} rounds
 * @property {number} public_rounds
 * @property {string|null} first_on
 * @property {string|null} last_on
 * @property {boolean} private_only
 */

// ---- 2. normalizeWrap(raw) -> NormalizedWrap | null ---------------------
//
// recap/normalizeWrap.js (engine), re-exported by recap/wrapService.js
// (shell). Same keys as WrapJson (snake_case kept); values coerced:
// numbers via toNumber, booleans `=== true`, dates /^\d{4}-\d{2}-\d{2}$/ else
// null, 18-slot arrays exactly 18 integers-or-null else null, badges strings
// only, lists capped 150 / 40 / 40 / 60. A round without a valid id, `on`, or
// a score in 9..200 is dropped. null unless raw is an object with version >= 2.

/** @typedef {WrapJson} NormalizedWrap */

// ---- 3. getYearWrap(year) ------------------------------------------------

/**
 * @typedef {Object} YearWrapResult
 * @property {{recap: Object, wrap: (NormalizedWrap|null), source: ('v2'|'v1'), fallback: (string|undefined)}|null} data
 *   recap = services/recapService normalizeRecap(raw, year). wrap null = the lite film.
 * @property {{message: string, code: (string|null), status: (number|null), missing: boolean}|null} error
 */

// ---- 4. FilmData = buildFilmData({ recap, wrap, username, today }) -------
//
// recap/derive.js. Pure; never throws on odd data. `today` is the browser's
// local 'YYYY-MM-DD' (wrap.today wins when present). Never copies v1
// biggest_fan, top_partner, most_played_course, reactions, comments,
// achievements labels or partners.

/**
 * @typedef {Object} FilmRound
 * @property {string} id
 * @property {string} on                 'YYYY-MM-DD'
 * @property {number} month              1..12
 * @property {string|null} courseKey
 * @property {string} clubKey
 * @property {string|null} courseName
 * @property {string|null} clubName
 * @property {string|null} displayName   getDisplayName({ course_name, club_name }) for B3
 * @property {string|null} clubShort     shortName(club ?? courseName): THE short name of B4, B5, map
 * @property {number|null} holes
 * @property {number} score
 * @property {number|null} f9
 * @property {number|null} b9
 * @property {number|null} par
 * @property {(number|null)[]|null} scores
 * @property {(number|null)[]|null} pars
 * @property {(number|null)[]|null} yards
 * @property {boolean} nineCourse
 * @property {boolean} private          (the film shows a private round like any other)
 * @property {boolean} counts
 * @property {boolean} rated
 * @property {number|null} dog
 * @property {number|null} better
 * @property {string[]} badges
 * @property {number} sameDay
 * @property {string|null} photo         the round's photo URL (null for every round with the Photos switch
 *                                       off: recap/switches.js)
 */

/**
 * @typedef {Object} BestInfo
 * @property {FilmRound} hero
 * @property {('Best round'|'Best nine'|'My round')} eyebrow
 * @property {boolean} hasCard           the hero's own full hole-by-hole card
 * @property {string|null} toPar         '+8' | 'E' | '-2', only from a real par and <= T (9 / 5 for nines)
 * @property {('marks'|'none')} notation  the scorecard's golf marks (plan.js noteFor), from the hero's own
 *                                       scores and pars: 'none' without its pars; the par totals beside
 *                                       OUT / IN only when toPar is shown
 * @property {string|null} tag           'First time under 90' | 'Personal best' | 'Broke 90' | 'Course best'
 * @property {string|null} dogChip       'Dogleg Score 7.4' (+ ' · Heater' / ' · Career Day'), hero's own dog >= 6.5
 * @property {boolean} outIn             both nines known (no-card OUT/IN line)
 */

/**
 * @typedef {Object} UnderParHole
 * @property {string} roundId
 * @property {number} slot               1..18
 * @property {number} hole               slot, or ((slot-1)%9)+1 on a nine-hole course
 * @property {number} score
 * @property {number} par
 * @property {('ace'|'eagle'|'birdie')} kind
 * @property {boolean} albatross         eagle with par - score >= 3
 * @property {number|null} month         null with course names off
 * @property {string|null} clubShort     null with course names off
 * @property {number|null} si
 * @property {number|null} yards
 */

/**
 * @typedef {Object} HolesInfo
 * @property {UnderParHole[]} underPar   date order, then slot order
 * @property {{birdies: number, eagles: number, aces: number, pars: number}} counts
 * @property {number|null} heroIndex     index into underPar of the hole of the year
 * @property {{roundId: string, label: (string|null), pars: number, roundNo: number}[]} parsRows  latest 8
 * @property {number|null} mostParsInRound
 */

/**
 * @typedef {Object} Skyline
 * @property {('yards'|'pars')} kind
 * @property {number[]} values           h values
 * @property {(9|18)} holes
 * @property {number|null} totalYards
 */

/**
 * @typedef {Object} FilmClub
 * @property {string} clubKey
 * @property {string|null} name
 * @property {string|null} short
 * @property {number} rounds            every round there, private ones included
 * @property {string|null} state         USPS code
 * @property {boolean} abroad
 * @property {number|null} lat
 * @property {number|null} lng
 * @property {string|null} lastOn
 * @property {Skyline|null} skyline
 */

/**
 * @typedef {Object} HandicapInfo
 * @property {('down'|'up'|'first'|'steady'|null)} kind   first that applies: down, up, first, steady
 * @property {boolean} chart             (down|up) && series.length >= 2 (never in lite)
 * @property {{on: string, index: number, start?: true}[]} series  [v1 start @ Jan 1 if not null, start: true] + wrap.handicap_series [+ {today, end}]
 *   (the v1 start point carries start: true; the chart places each point by its day: plan.js chartXs)
 * @property {number|null} start         series[0].index (v1 start in lite)
 * @property {number|null} end           ALWAYS v1 handicap.end
 * @property {number|null} delta         |start - end|, 1 decimal
 * @property {number|null} sinceMonth    1..12, month of series[0] (1 in lite)
 * @property {number|null} low           min(series.index)
 * @property {string|null} lowOn
 * @property {boolean} showLow           chart && series.length >= 3 && low < min(start, end) - 0.05
 * @property {number|null} firstRounds   k for 'Built from {k} rounds' (gated; else null)
 * @property {number|null} builtFrom     the same gate without the kind
 */

/**
 * @typedef {Object} MapInfo
 * @property {('regional'|'national')} scope  regional when the pins span <= 900 miles
 * @property {{clubKey: string, short: (string|null), state: (string|null), lat: number, lng: number, rounds: number}[]} pins
 *   lower-48 + DC clubs with coordinates (every club, private rounds' included), most played first
 * @property {{roundId: string, clubKey: string, on: string, short: (string|null)}[]} stops
 *   club changes in date order, runs at one place collapsed, <= 6 (MAX_STOPS): every trip to another group of
 *   courses while there are at most 6, else 6 trips sampled evenly over the season; never the same place twice
 *   in a row (mapTour.js pickStops); [] when !datesReliable
 * @property {boolean} captions          draw '{Mon D} · {short}' replay captions (names shown)
 * @property {boolean} labels            draw pin labels (names shown)
 * @property {string|null} mostPlayedKey the most played club's pin, drawn bigger and ringed
 * @property {{fromShort: string, toShort: string, miles: number}|null} farthest  from the most played club; names shown, >= 10 miles
 * @property {{k: number, ofShort: string}|null} within25                          names shown, >= 4 pins, k >= 2
 */

/**
 * @typedef {Object} FilmData
 * @property {number} year
 * @property {string|null} username      only if isValidInviteUsername
 * @property {string} today              'YYYY-MM-DD'
 * @property {boolean} complete          today > `${year}-12-31`
 * @property {boolean} firstSeason       tenure.joined_on in year && rounds_before_year === 0 (false in lite)
 * @property {boolean} lite              wrap was null
 * @property {boolean} truncated
 * @property {FilmRound[]} rounds        date order ([] in lite)
 * @property {number[]} monthRounds      12 counts (lite: v1 rounds_by_month)
 * @property {{rounds: number, holes: number, shots: number}} totals
 * @property {BestInfo|null} best        null only in lite without v1 best_round / best_dogleg_round;
 *                                       in lite, and in a year over 150 rounds whose v1 best_round is
 *                                       older than the newest 150, v1's best round (no card)
 * @property {HolesInfo} holes
 * @property {FilmClub[]} clubs          most played first
 * @property {number} clubsTotal         clubs, not courses, private rounds' included (lite: v1 courses)
 * @property {{count: number, onlyCode: (string|null), onlyName: (string|null), abroad: number}} states
 * @property {HandicapInfo} handicap
 * @property {MapInfo|null} map
 * @property {boolean} datesReliable     false when >= 25% of rounds have sameDay >= 3
 * @property {Toggles|null} toggles      null; the switches a plan's film was made with (withSwitches)
 */

// ---- 5. withSwitches(film, toggles) -> FilmData ----------------------------
//
// recap/switches.js. ONE FILM: what the golfer watches in the app is exactly
// what the video and the poster show, private rounds included like any
// other round. The only thing between the film's data and its plan is the
// golfer's four switches; planFilm applies them itself. Also exports
// listSwitches(film) -> Toggles (which switches the end screen lists).

/**
 * @typedef {Object} Toggles
 * @property {boolean} courseNames       false: null every course/club name and short name; birdie cells without
 *                                       their month; map without labels, captions (dates), end line
 * @property {boolean} map               false: film.map = null
 * @property {boolean} handicap          false: film.handicap.kind = null (no handicap part, no HANDICAP cell)
 * @property {boolean} photos            false: every round's photo = null (no photos part)
 */

// ---- 6. Plan = planFilm(film, { toggles, exclude }) ------------------------
//
// recap/plan.js. withSwitches(film, toggles) first, then the beats. Throws an
// Error named 'CannotExclude' when exclude has 'cover' or 'end'. The player
// plays the plan, renderPoster draws its last frame and exportFilm encodes
// it: the same plan and prep for all three.

/**
 * @typedef {('cover'|'shots'|'best'|'birdies'|'courses'|'map'|'handicap'|'photos'|'end')} BeatId
 */

/**
 * @typedef {Object} Beat
 * @property {BeatId} id                 unique within a plan
 * @property {string} variant            see BEAT_DURATIONS; handicap: 'down'|'up'|'first'|'steady'
 * @property {number} start              seconds from the film's start
 * @property {number} dur
 * @property {number} settle             motion complete by then (<= dur - SETTLE_MARGIN)
 * @property {string[]} facts            'kind:value' strings
 * @property {string} heroFact
 * @property {string} caption            screen-reader / Show as text line
 * @property {Object} data               the beat's view model (final strings, numbers). Opaque to the shell.
 */

/**
 * @typedef {Object} Plan
 * @property {number} year
 * @property {boolean} lite
 * @property {Beat[]} beats              in BEAT_ORDER
 * @property {number} total              start[last] + dur[last]
 * @property {string[]} captions         one per beat
 * @property {Toggles} toggles           the switches it was made with
 */

// ---- 7. Drawing ------------------------------------------------------------
//
// film/beats/<id>.js each export a BeatModule; film/beats/index.js exports
// BEATS = { cover, shots, best, birdies, courses, map, handicap, photos, end }.
// drawFilm and the beats read only their arguments: no clocks, randomness,
// fetches or state between frames. (The photos part fetches its photos in
// prepare, never in draw: film/photoLoader.js.)

/**
 * @typedef {Object} PrepareEnv
 * @property {{display: string, sans: string}} fonts
 * @property {(CanvasImageSource|null)} logo
 * @property {LayerCache} layers
 * @property {CanvasRenderingContext2D} measure  a 1x1 canvas context for measureText at scale 1
 * @property {Object|null} basemap      the lower-48 state rings (map beat only; dynamic import)
 * @property {{deadline?: number}} photoOptions  the photos part's loader (photoLoader.js loadPhotos):
 *                                       `deadline`, a Date.now() time it never waits past
 */

/**
 * @typedef {Object} BeatModule
 * @property {BeatId} id
 * @property {function(Beat, PrepareEnv): *} [prepare]   may return a Promise; a throw excludes the beat
 * @property {function(CanvasRenderingContext2D, number, Beat, FilmPrep): void} draw  (ctx, localT, beat, prep)
 */

/**
 * @typedef {Object} FilmPrep
 * @property {Plan} plan
 * @property {{display: string, sans: string}} fonts
 * @property {(CanvasImageSource|null)} logo
 * @property {LayerCache} layers
 * @property {Object<string, *>} byBeat  per-beat prepared data, keyed by beat id
 * @property {string[]} failed           beat ids whose prepare threw
 * @property {string[]} quiet            of those, the ones left out for an expected reason (the photos
 *                                       part's photos not there in time): never reported as a fault
 */

/**
 * @typedef {Object} LayerCache
 * @property {function(string, number, number, number, function(CanvasRenderingContext2D): void): CanvasImageSource} get
 *   (key, scale, widthU, heightU, paint): at most 3 offscreen canvases in total, oldest evicted
 * @property {function(): number} size
 * @property {function(): void} clear
 */

/**
 * @typedef {Object} BeatAt
 * @property {Beat} beat
 * @property {number} localT
 * @property {number} alpha              B7 is 1 from its fade-in to the end
 */

// prepareFilm(plan, { fonts, logo, layers }) -> Promise<FilmPrep>
// validatePlan(plan, prep) -> BeatId[]          (prep.failed + beats whose draw throws)
// drawFilm(ctx, t, prep, scale, onBeatError?, view?) -> void   (sets the transform itself;
//   view { top, bottom } in u: the band the player's bars leave, FULL_VIEW elsewhere)
// timeline: beatsAt(plan, t) -> BeatAt[], stillTime(beat) -> t, entryTime(plan, i) -> t, indexAt(plan, t) -> i
// renderPoster(plan, prep) -> Promise<Blob>   (PNG 1080x1920: the film's last frame)

// ---- 8. Video --------------------------------------------------------------

/**
 * @typedef {Object} VideoProbe
 * @property {boolean} ok
 * @property {number} [width]
 * @property {number} [height]
 * @property {number} [bitrate]
 * @property {number} [scale]
 * @property {('no-webcodecs'|'no-share'|'no-avc'|'timeout'|'error')} [reason]
 */

/**
 * @typedef {Object} ExportOptions
 * @property {Plan} plan                 the film's plan (the one the golfer watches)
 * @property {FilmPrep} prep
 * @property {number} year
 * @property {function(number): void} onProgress   0..1
 * @property {AbortSignal} signal
 * @property {function(): Promise<void>} waitIfPaused  holds between frames while a film plays
 * @property {VideoProbe} [size]         the probe's pick (exportFilm re-checks with Mediabunny)
 */

// probeVideo({ timeoutMs = 1500 }) -> Promise<VideoProbe>   (no Mediabunny import)
// exportFilm(ExportOptions) -> Promise<File>  'dogleg-{year}.mp4', video/mp4, silent, fastStart
//   rejects with error.name in EXPORT_ERRORS (BeatError carries .beatId)
