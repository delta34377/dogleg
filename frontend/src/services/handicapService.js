import { supabase } from './supabase'
import { isMissingFunction } from './growthService'

// The handicap calculator page and "Add your recent rounds". The database
// side is database/handicap_page.sql: get_handicap_estimate (works an
// estimate out with the stats engine's own code and saves nothing),
// search_courses_public and get_course_tees_public (public course data, so
// signed-out visitors can pick a course and tee). Anyone may call them.
//
// That SQL is pasted into Supabase by hand, so until it is in, every call
// answers error.missing and the pages show their "coming soon" note (the
// calculator) or stay hidden ("Add your recent rounds", which relies on the
// December versions of social_growth.sql and weekly_card.sql that
// handicap_page.sql checks for). Calls resolve to { data, error } and never
// throw.

function describeError(error, missing) {
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    missing,
  }
}

async function callRpc(name, args) {
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) {
      const missing = isMissingFunction(error)
      if (!missing) console.error(`${name} failed:`, error)
      return { data: null, error: describeError(error, missing) }
    }
    return { data: data ?? null, error: null }
  } catch (error) {
    console.error(`${name} failed:`, error)
    return { data: null, error: describeError(error, false) }
  }
}

// Is handicap_page.sql in? 'ready', 'missing' (the database says the
// function doesn't exist), or 'unreachable' (any other failure: offline, a
// timeout, a server error, so we can't tell). Asked once per page load (an
// empty list answers { ok: false, error: 'no_rounds' } at once, saving
// nothing); an 'unreachable' answer isn't remembered, so the next screen
// asks again.
let checkPromise = null
export function checkHandicapPage() {
  if (!checkPromise) {
    checkPromise = callRpc('get_handicap_estimate', { p_rounds: [] }).then(({ error }) => {
      if (!error) return 'ready'
      if (error.missing) return 'missing'
      checkPromise = null
      return 'unreachable'
    })
  }
  return checkPromise
}

// For the entry points to "Add your recent rounds" (the welcome screen, the
// Stats tab, the page itself): only when the database answered that it is
// in. The calculator page itself shows its form unless the function is
// known to be missing (an ad visitor on a bad connection still gets the
// form, and "Calculate" says if it couldn't reach us).
export function isHandicapPageReady() {
  return checkHandicapPage().then((state) => state === 'ready')
}

// Tests only
export function resetHandicapServiceForTests() {
  checkPromise = null
}

export const handicapService = {
  // rounds: [{ tee_id, date, score, holes }] (utils/handicapRounds.js
  // toEstimateRounds). data: { ok: true, index, counting, used, adjustment,
  // nine_pairs, rounds: [{ i, differential, in_index, rating, slope, ... }] }
  // or { ok: false, error, round, reason }
  getEstimate: (rounds) => callRpc('get_handicap_estimate', { p_rounds: rounds }),

  // [{ course_id, course_name, club_name, city, state, num_holes, total_par }]
  searchCourses: async (query, limit = 20) => {
    const { data, error } = await callRpc('search_courses_public', { p_query: query, p_limit: limit })
    return { data: Array.isArray(data) ? data : [], error }
  },

  // { course, tees: [{ tee_id, tee_name, tee_color, rating, slope, par, holes }] }
  // or null for an unknown course
  getCourseTees: (courseId) => callRpc('get_course_tees_public', { p_course_id: courseId }),
}
