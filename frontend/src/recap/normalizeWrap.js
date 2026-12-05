// normalizeWrap(raw): the `wrap` key of get_year_wrap (database/year_wrap.sql)
// in a shape the film engine can trust, or null.
//
// It keeps the SQL's snake_case keys and only coerces values (derive.js turns
// them into the camelCase FilmData):
// - null unless raw is a non-array object with version >= 2;
// - numbers through toNumber (counts default to 0); booleans `=== true`;
//   dates must look like YYYY-MM-DD; text is trimmed, empty -> null;
// - 18-slot arrays have exactly 18 entries, each an integer or null, else the
//   whole array is null;
// - lists are capped: rounds 150 (the newest kept), courses 40, clubs 40,
//   handicap_series 60 (sorted by date, bad points dropped);
// - a round without a valid id, date or a whole score in 9..200 is dropped;
// - a round's photo is kept only when it is a public URL in the project's
//   own round-photos storage bucket (photoUrlOf), else null.
// recap/wrapService.js (the shell's data layer) re-exports it.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const WRAP_CAPS = Object.freeze({ rounds: 150, courses: 40, clubs: 40, series: 60 })

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
const toCount = (v) => {
  const n = toNumber(v)
  return n === null || n < 0 ? 0 : Math.round(n)
}
const toInt = (v) => {
  const n = toNumber(v)
  return n !== null && Number.isInteger(n) ? n : null
}
const toBool = (v) => v === true
const toDate = (v) => {
  if (typeof v !== 'string') return null
  const s = v.length > 10 && /^\d{4}-\d{2}-\d{2}[T ]/.test(v) ? v.slice(0, 10) : v
  return DATE_RE.test(s) ? s : null
}
const toText = (v) => {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s : null
}

// The project's own public storage address for round photos
// (services/roundsService.js uploads to the 'round-photos' bucket and saves
// its public URL in rounds.photo_url), read from the build's Supabase URL
export function photoBase() {
  const base = String(process.env.REACT_APP_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  return /^https?:\/\/[^/\s?#]+$/i.test(base) ? `${base}/storage/v1/object/public/round-photos/` : null
}

// A round's photo URL, only when it is one of the project's own round
// photos: the film draws it on a canvas that becomes the shared video, and
// loads it with no credentials, so nothing else (another site, a data: or
// blob: URL, a path out of the bucket) is ever fetched. Else null.
// The app's own are {user id}/{stem}.{ext} (services/roundsService.js), so
// the path takes no %-escapes: a browser reads %2e%2e as "..", which would
// lead out of the bucket. And the address the browser will fetch (new URL)
// must still be inside the bucket
export function photoUrlOf(v) {
  const s = toText(v)
  const base = photoBase()
  if (!s || !base || s.length > 1024 || !s.startsWith(base)) return null
  const rest = s.slice(base.length)
  if (!/^[A-Za-z0-9._~-][A-Za-z0-9._~/-]*(\?[A-Za-z0-9._~%=&-]*)?$/.test(rest)) return null
  if (rest.split('?')[0].split('/').some((part) => part === '' || part === '.' || part === '..')) return null
  try {
    if (!new URL(s).href.startsWith(new URL(base).href)) return null
  } catch {
    return null
  }
  return s
}

// Exactly 18 slots, each an integer or null; anything else nulls the array
export function toSlots(v) {
  if (!Array.isArray(v) || v.length !== 18) return null
  const out = new Array(18)
  for (let i = 0; i < 18; i++) {
    const x = v[i]
    if (x === null || x === undefined) { out[i] = null; continue }
    const n = toNumber(x)
    if (n === null || !Number.isInteger(n)) return null
    out[i] = n
  }
  return out
}

function normRound(r) {
  if (!isObject(r)) return null
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : (typeof r.id === 'number' ? String(r.id) : null)
  const on = toDate(r.on)
  const score = toInt(r.score)
  if (!id || !on || score === null || score < 9 || score > 200) return null
  const courseKey = toText(r.course_key)
  const holes = toInt(r.holes)
  const sameDay = toInt(r.same_day)
  return {
    id,
    code: toText(r.code),
    on,
    course_key: courseKey,
    club_key: toText(r.club_key) || (courseKey ? `course:${courseKey}` : `round:${id}`),
    course: toText(r.course),
    club: toText(r.club),
    holes: holes !== null && holes >= 1 && holes <= 18 ? holes : null,
    score,
    f9: toInt(r.f9),
    b9: toInt(r.b9),
    par: toInt(r.par),
    scores: toSlots(r.scores),
    pars: toSlots(r.pars),
    yards: toSlots(r.yards),
    nine_course: toBool(r.nine_course),
    private: toBool(r.private),
    counts: toBool(r.counts),
    rated: toBool(r.rated),
    dog: toNumber(r.dog),
    better: toNumber(r.better),
    badges: Array.isArray(r.badges) ? r.badges.filter((b) => typeof b === 'string' && b) : [],
    same_day: sameDay !== null && sameDay >= 1 ? sameDay : 1,
    photo: photoUrlOf(r.photo),
  }
}

function normCourse(c) {
  if (!isObject(c)) return null
  const courseKey = toText(c.course_key)
  if (!courseKey) return null
  return {
    course_key: courseKey,
    club_key: toText(c.club_key) || `course:${courseKey}`,
    course: toText(c.course),
    club: toText(c.club),
    rounds: toCount(c.rounds),
    public_rounds: toCount(c.public_rounds),
    best: toInt(c.best),
    num_holes: toInt(c.num_holes),
    pars: toSlots(c.pars),
    si: toSlots(c.si),
    tee_yards: toSlots(c.tee_yards),
    private_only: toBool(c.private_only),
    last_on: toDate(c.last_on),
  }
}

function normCoords(lat, lng) {
  const a = toNumber(lat)
  const b = toNumber(lng)
  if (a === null || b === null) return { lat: null, lng: null }
  if (a < -90 || a > 90 || b < -180 || b > 180) return { lat: null, lng: null }
  if (a === 0 && b === 0) return { lat: null, lng: null }
  return { lat: a, lng: b }
}

function normClub(c) {
  if (!isObject(c)) return null
  const clubKey = toText(c.club_key)
  if (!clubKey) return null
  const { lat, lng } = normCoords(c.lat, c.lng)
  return {
    club_key: clubKey,
    name: toText(c.name),
    lat,
    lng,
    state: toText(c.state),
    country: toText(c.country),
    rounds: toCount(c.rounds),
    public_rounds: toCount(c.public_rounds),
    first_on: toDate(c.first_on),
    last_on: toDate(c.last_on),
    private_only: toBool(c.private_only),
  }
}

// Keep `max` points spread evenly, always the first and the last
export function sampleEvenly(list, max) {
  if (list.length <= max) return list
  if (max <= 1) return list.slice(-1)
  const n = list.length
  const picked = new Set()
  for (let j = 0; j < max; j++) picked.add(Math.round((j * (n - 1)) / (max - 1)))
  return list.filter((_, i) => picked.has(i))
}

const mapList = (v, fn) => (Array.isArray(v) ? v.map(fn).filter(Boolean) : [])

export function normalizeWrap(raw) {
  if (!isObject(raw)) return null
  const version = toNumber(raw.version)
  if (version === null || version < 2) return null

  // Oldest first; keep the newest 150 when more arrive
  const allRounds = mapList(raw.rounds, normRound)
  const rounds = allRounds.length > WRAP_CAPS.rounds ? allRounds.slice(-WRAP_CAPS.rounds) : allRounds
  const courses = mapList(raw.courses, normCourse).slice(0, WRAP_CAPS.courses)
  const clubs = mapList(raw.clubs, normClub).slice(0, WRAP_CAPS.clubs)
  const series = sampleEvenly(
    mapList(raw.handicap_series, (p) => {
      if (!isObject(p)) return null
      const on = toDate(p.on)
      const index = toNumber(p.index)
      return on && index !== null ? { on, index } : null
    }).sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0)),
    WRAP_CAPS.series,
  )

  const tenure = isObject(raw.tenure) ? raw.tenure : {}
  const settings = isObject(raw.settings) ? raw.settings : {}
  const roundsTotal = toNumber(raw.rounds_total)

  return {
    version,
    today: toDate(raw.today),
    tz: toText(raw.tz),
    settings: { video: settings.video === true },
    tenure: {
      joined_on: toDate(tenure.joined_on),
      rounds_before_year: toCount(tenure.rounds_before_year),
    },
    rounds,
    rounds_total: roundsTotal === null ? rounds.length : Math.max(0, Math.round(roundsTotal)),
    truncated: toBool(raw.truncated),
    courses,
    courses_total: toNumber(raw.courses_total) === null ? courses.length : toCount(raw.courses_total),
    clubs,
    clubs_total: toNumber(raw.clubs_total) === null ? clubs.length : toCount(raw.clubs_total),
    handicap_series: series,
  }
}

export default normalizeWrap
