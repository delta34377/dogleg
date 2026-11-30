import { useEffect, useRef, useState } from 'react'
import { handicapService } from '../../services/handicapService'
import { getDisplayName } from '../../utils/courseNameUtils'

// Course and tee for one round of the handicap calculator (/handicap) and
// "Add your recent rounds" (/recent-rounds): type a course, club or city,
// pick it from the list, then pick the tees. It searches by name like the
// Add Round search does, through handicap_page.sql's public functions, so it
// works signed in or not.
//
// course: the picked course (or null); teeId: the picked tee ('' = none);
// tees: that course's tees. onPick(course, tees) when a course is picked
// (tees: [] when they couldn't be loaded; the caller picks the only tee
// itself when there is just one); onTee(teeId); onClear() to pick another
// course.

const SEARCH_DEBOUNCE_MS = 300
const SHOWN_RESULTS = 8

// "Pebble Beach Golf Links · Pebble Beach, CA"
export function courseLabel(course) {
  if (!course) return ''
  const name = getDisplayName(course)
  const place = [course.city, course.state].filter(Boolean).join(', ')
  return place ? `${name} · ${place}` : name
}

// "White · 71.5 / 130", or "White · no rating"
export function teeLabel(tee) {
  const name = tee?.tee_name || tee?.tee_color || 'Tees'
  const rated = tee?.rating !== null && tee?.rating !== undefined && tee?.slope !== null && tee?.slope !== undefined
  return rated ? `${name} · ${Number(tee.rating).toFixed(1)} / ${tee.slope}` : `${name} · no rating`
}

function CoursePicker({ idPrefix, course, teeId, tees, onPick, onTee, onClear, disabled = false }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [loadingTees, setLoadingTees] = useState(false)
  const [teeError, setTeeError] = useState('')
  // The course just tapped, shown at once while its tees load (the parent
  // gets it, with the tees, once they're in)
  const [pending, setPending] = useState(null)
  const timerRef = useRef(null)
  const seqRef = useRef(0)
  const loadSeqRef = useRef(0) // ignores tees that arrive after "Change"
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(timerRef.current)
    }
  }, [])

  const onQueryChange = (value) => {
    setQuery(value)
    clearTimeout(timerRef.current)
    const seq = ++seqRef.current
    if (value.trim().length < 2) {
      setResults([])
      setSearched(false)
      setSearching(false)
      return
    }
    setSearching(true)
    timerRef.current = setTimeout(async () => {
      const { data } = await handicapService.searchCourses(value.trim())
      if (!mountedRef.current || seq !== seqRef.current) return
      setResults(data.slice(0, SHOWN_RESULTS))
      setSearched(true)
      setSearching(false)
    }, SEARCH_DEBOUNCE_MS)
  }

  const loadTees = async (picked) => {
    const seq = ++loadSeqRef.current
    setPending(picked)
    setLoadingTees(true)
    setTeeError('')
    const { data, error } = await handicapService.getCourseTees(picked.course_id)
    if (!mountedRef.current || seq !== loadSeqRef.current) return
    setLoadingTees(false)
    setPending(null)
    const list = Array.isArray(data?.tees) ? data.tees : []
    if (error || !data) setTeeError("Couldn't load the tees for this course.")
    else if (list.length === 0) setTeeError('This course has no tees listed yet. Pick another course.')
    onPick({ ...picked, ...(data?.course || {}) }, list)
  }

  const pick = (picked) => {
    setQuery('')
    setResults([])
    setSearched(false)
    loadTees(picked)
  }

  // "Change": back to the search (a course still loading is dropped)
  const change = () => {
    loadSeqRef.current += 1
    setPending(null)
    setLoadingTees(false)
    setTeeError('')
    if (course) onClear()
  }

  const shown = course || pending
  if (!shown) {
    const inputId = `${idPrefix}-course`
    return (
      <div>
        <label htmlFor={inputId} className="block text-sm font-medium text-gray-700 mb-1">Course</label>
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search by course, club or city"
          autoComplete="off"
          disabled={disabled}
          className="w-full min-h-[44px] px-3 py-2 text-base border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
        />
        {searching && <p className="text-xs text-gray-500 mt-1" role="status">Searching...</p>}
        {!searching && searched && results.length === 0 && (
          <p className="text-xs text-gray-500 mt-1" role="status">No courses found. Try the club's name or the city.</p>
        )}
        {results.length > 0 && (
          <ul className="mt-1 border border-gray-200 rounded-lg divide-y divide-gray-100 overflow-hidden" aria-label="Courses found">
            {results.map((result) => (
              <li key={result.course_id}>
                <button
                  type="button"
                  onClick={() => pick(result)}
                  className="w-full min-h-[44px] text-left px-3 py-2 text-sm hover:bg-green-50 focus:bg-green-50"
                >
                  {courseLabel(result)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  const selectId = `${idPrefix}-tee`
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900 min-w-0 break-words pt-2">{courseLabel(shown)}</p>
        <button
          type="button"
          onClick={change}
          disabled={disabled}
          className="shrink-0 min-h-[40px] px-3 text-sm font-medium text-green-700 hover:underline"
          aria-label={`Change course (${getDisplayName(shown)})`}
        >
          Change
        </button>
      </div>
      <label htmlFor={selectId} className="block text-sm font-medium text-gray-700 mt-2 mb-1">Tees</label>
      <select
        id={selectId}
        value={teeId || ''}
        onChange={(e) => onTee(e.target.value)}
        disabled={disabled || loadingTees || !course || tees.length === 0}
        className="w-full min-h-[44px] px-3 py-2 text-base border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-green-500"
      >
        <option value="">{loadingTees ? 'Loading tees...' : 'Pick the tees you played'}</option>
        {course && tees.map((tee) => (
          <option key={tee.tee_id} value={tee.tee_id}>{teeLabel(tee)}</option>
        ))}
      </select>
      {teeError && (
        <p className="text-xs text-red-700 mt-1">
          {teeError}{' '}
          {tees.length === 0 && !loadingTees && teeError.startsWith("Couldn't") && (
            <button type="button" onClick={() => loadTees(course)} className="min-h-[40px] px-1 font-medium underline">Try again</button>
          )}
        </p>
      )}
    </div>
  )
}

export default CoursePicker
