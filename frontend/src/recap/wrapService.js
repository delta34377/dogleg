// The year film's data (SPEC 5.10, build plan 3.3). Lives in the lazy
// /recap chunk.
//
// getYearWrap(year) asks get_year_wrap (database/year_wrap.sql): every v1
// key of get_year_recap plus `wrap`, the per-round detail the film needs.
// That SQL is pasted by hand after the app ships, and it can fail on a
// database whose columns drifted, so it never stands between a golfer and
// their year:
//   - signed out (42501, PGRST301, HTTP 401): an error, no fallback (the
//     page offers Retry);
//   - any other get_year_wrap error: the v1 get_year_recap instead, with
//     wrap null (the lite film). A real error (anything but "the function
//     isn't there yet") goes to Sentry (utils/monitoring.js reportError,
//     which never carries names or emails);
//   - an answer whose wrap doesn't survive normalizeWrap, or whose rounds
//     all dropped while v1 counts rounds: reported once, wrap null (lite),
//     `fallback: 'bad_wrap'` (so recap_view tells it from a full v2 film);
//   - a request that never got an answer (offline: no code, no status) is
//     not reported (a phone on a bad network is not a bug).
// Both functions missing: error.missing, so the page says "almost ready".
//
// The time zone (browserTimeZone) only decides which day "today" is for the
// film; the database uses it and never stores it.

import { supabase } from '../services/supabase'
import { recapService, normalizeRecap } from '../services/recapService'
import { isMissingFunction } from '../services/growthService'
import { reportError } from '../utils/monitoring'
import { normalizeWrap } from './normalizeWrap'

export { normalizeWrap }

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

const SIGNED_OUT = (e) => e?.code === '42501' || e?.code === 'PGRST301' || e?.status === 401

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

// A plain copy of a Supabase error (its message may not be enumerable)
function describeError(error, missing) {
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    status: error?.status ?? null,
    missing,
  }
}

// { data: { recap, wrap, source: 'v2' | 'v1', fallback? }, error: null }
// or { data: null, error: { message, code, status, missing } }. Never throws.
export async function getYearWrap(year) {
  const tz = browserTimeZone()
  const args = {
    ...(Number.isInteger(year) ? { p_year: year } : {}),
    ...(tz ? { p_tz: tz } : {}),
  }

  let error = null
  try {
    const answer = await supabase.rpc('get_year_wrap', args)
    error = answer?.error || null
    if (!error) {
      const raw = answer?.data
      if (isObject(raw)) {
        const recap = normalizeRecap(raw, Number.isInteger(year) ? year : null)
        const wrap = normalizeWrap(raw.wrap)
        if (!wrap || (wrap.rounds.length === 0 && recap.rounds > 0)) {
          reportError(new Error('year wrap: bad wrap'))
          return { data: { recap, wrap: null, source: 'v2', fallback: 'bad_wrap' }, error: null }
        }
        return { data: { recap, wrap, source: 'v2' }, error: null }
      }
      error = { code: 'empty', message: 'The year wrap came back empty' }
    }
  } catch (thrown) {
    // fetch itself failed (offline): no code, so the fallback says "network"
    error = thrown || new Error('network')
  }

  if (SIGNED_OUT(error)) return { data: null, error: describeError(error, false) }

  const wrapMissing = isMissingFunction(error)
  const noAnswer = !error?.code && !error?.status
  if (noAnswer) {
    console.warn('get_year_wrap: no answer, using get_year_recap')
  } else if (!wrapMissing) {
    console.error('get_year_wrap failed:', error)
    // (Sentry wants an Error; a Supabase error can be a plain object)
    reportError(error instanceof Error ? error : Object.assign(new Error(`get_year_wrap: ${error?.message || 'failed'}`), {
      code: error?.code ?? null,
      status: error?.status ?? null,
    }))
  }

  const v1 = await recapService.getYearRecap(year)
  if (v1.error || !v1.data) {
    const v1Error = v1.error || describeError(new Error('The year in review came back empty'), false)
    return { data: null, error: { ...v1Error, missing: wrapMissing && v1Error.missing === true } }
  }
  return {
    data: { recap: v1.data, wrap: null, source: 'v1', fallback: error?.code || 'network' },
    error: null,
  }
}

// The page's request for the year (YearRecap), kept here, outside React:
// the page asks during render, and React throws away the renders of a page
// it can't show yet (a cold open straight onto /recap draws it several
// times while the profile loads) together with their hooks, so a request
// kept in a hook was made again by every one of them (review of the faster
// start: up to 4 get_year_wrap calls per opening). One request per `key`
// (the golfer, the year and Retry): every render with that key gets the
// same one. The page drops it once it has used it (forgetYearWrapRequest,
// from its effect), so a later visit asks again; one that a page never
// used (closed before it could show) is not given to a page opened more
// than KEEP_MS later.
const KEEP_MS = 30000
let kept = null // { key, answer, at }

export function yearWrapRequest(key, year) {
  const now = Date.now()
  if (kept && kept.key === key && now - kept.at >= 0 && now - kept.at < KEEP_MS) return kept
  kept = { key, answer: getYearWrap(year), at: now }
  return kept
}

// Forget `request` (the page has it now); with none, forget any (tests)
export function forgetYearWrapRequest(request = null) {
  if (!request || kept === request) kept = null
}

export const wrapService = { getYearWrap }

export default getYearWrap
