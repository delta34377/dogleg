import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { partnersService } from '../services/partnersService'
import { useAuth } from '../context/AuthContext'
import ScoreEntry from './ScoreEntry'
import PostRoundModal from './PostRoundModal'
import { getDisplayName } from '../utils/courseNameUtils'
import { formatDate } from '../utils/dateFormat'
import { trackEvent } from '../utils/track'

// "Logging your score from @mike's round at Torrey Pines": the banner on the
// score form when it was filled in from a round you were tagged on
function PartnerRoundNotice({ tagger, place }) {
  const whose = tagger?.username ? `@${tagger.username}'s` : "your friend's"
  return (
    <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-green-900">
      <p className="text-sm font-semibold">
        <span aria-hidden="true">🤝 </span>Logging your score from {whose} round{place ? ` at ${place}` : ''}
      </p>
      <p className="text-xs text-green-800 mt-0.5">
        The course, tees and date come from their round. Change anything that was different for you.
      </p>
    </div>
  )
}

// "Your round from @mike's scorecard": the banner on the score form when it was
// filled in from a friend's claim link (your own score included)
function ClaimRoundNotice({ tagger }) {
  const whose = tagger?.username ? `@${tagger.username}'s` : "your friend's"
  return (
    <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-green-900">
      <p className="text-sm font-semibold">
        <span aria-hidden="true">🤝 </span>Your round from {whose} scorecard. Check it and tap Save Round.
      </p>
    </div>
  )
}

// A claim's score (the page's history state { claimScore: 91 }, or an
// older address's &score=91): a whole number from 1 to 200, else null
export function readClaimScore(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 1 && value <= 200 ? value : null
  if (typeof value !== 'string' || !/^\d{1,3}$/.test(value)) return null
  const score = Number(value)
  return score >= 1 && score <= 200 ? score : null
}

// Tagged on a game you had already posted yourself: link that round
// instead of logging the same holes a second time (which would count twice
// in your handicap, stats, the Dogleg Cup and the feed)
function OwnRoundChoice({ choice, linkingId, error, onLink, onNew }) {
  const whose = choice.tagger?.username ? `@${choice.tagger.username}` : 'your friend'
  const busy = !!linkingId
  return (
    <section
      aria-label="Already posted this round?"
      className="mx-1 mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-3 text-green-900"
    >
      <p className="text-sm font-semibold">
        <span aria-hidden="true">🤝 </span>You already posted a round{choice.place ? ` at ${choice.place}` : ''} around then
      </p>
      <p className="text-xs text-green-800 mt-0.5">
        If it's the one you played with {whose}, link it to their round instead of logging the same holes twice.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        {choice.candidates.map((candidate) => {
          const score = candidate.total_score !== null ? `my ${candidate.total_score}` : 'my round'
          const day = formatDate(candidate.date)
          return (
            <button
              key={candidate.id}
              type="button"
              onClick={() => onLink(candidate)}
              disabled={busy}
              className="w-full py-2.5 bg-green-600 text-white rounded-lg text-sm font-semibold hover:bg-green-700 disabled:bg-gray-400"
            >
              {linkingId === candidate.id ? 'Linking…' : `Link ${score}${day ? ` (${day})` : ''}`}
            </button>
          )
        })}
        <button
          type="button"
          onClick={onNew}
          disabled={busy}
          className="w-full py-2.5 border border-gray-300 bg-white text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50"
        >
          It's a different round: log my score
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    </section>
  )
}

// "Who'd you play with?" picks from the score form are saved right after the
// round. A failed save is tried once more after this long, unless the
// database said no for a reason that won't change (22023 not allowed,
// 42501 not yours, P0002 gone) or doesn't have playing partners yet.
const PICKS_RETRY_MS = 2000
const PICKS_FINAL_CODES = ['22023', '42501', 'P0002']
// supabase-js puts no time limit on a request, so each try (and the wait
// for the link to the friend's round) gives up after this long. A try that
// runs out of time counts as a failure that can be tried again, so the save
// always ends: Done and View round never wait for ever. A try that has run
// out of time never writes later (its list may be out of date by then).
// When the link hasn't answered in time, nothing is saved from here at all:
// the link tags the friend back, and a list read before it lands would take
// them off again (set_round_partners replaces the list). The post-round
// picker then reads the round once the link has answered and shows the
// picks with "Try again".
export const PICKS_ATTEMPT_MS = 10000
const PICKS_TIMEOUT_ERROR = { code: 'timeout', message: 'No answer in time', missing: false }

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// The promise's answer, or `fallback` if it takes longer than `ms` (then
// onTimeout is called first)
const withinTime = (promise, ms, fallback, onTimeout = null) => {
  let timer
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => {
        onTimeout?.()
        resolve(fallback)
      }, ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

// The router state recentRound, as { course, prefill } for the score form,
// or null. "Add your recent rounds" used to open this page with it, for a
// round from the handicap calculator played in the last 8 days. It no
// longer sends rounds here: since the one-Save change it saves every
// calculator round itself. The state is still read, for a golfer who was
// mid-way when that change went live, and for tests. Removing it is a later
// tidy-up. It came from this browser, so only the expected shapes are kept,
// and ScoreEntry checks the rest again.
export function readRecentRound(state) {
  const r = state && typeof state === 'object' ? state.recentRound : null
  const c = r && typeof r === 'object' ? r.course : null
  if (!c || typeof c !== 'object' || typeof c.course_id !== 'string' || !c.course_id) return null
  const text = (v) => (typeof v === 'string' ? v : '')
  return {
    course: {
      course_id: c.course_id, course_name: text(c.course_name), club_name: text(c.club_name),
      city: text(c.city), state: text(c.state),
      ...(Number.isFinite(Number(c.num_holes)) ? { num_holes: Number(c.num_holes) } : {}),
    },
    prefill: { teeId: r.teeId, date: r.date, holes: r.holes, score: r.score },
  }
}

// The Add Round page. /add?with=<round id> (a "played with you"
// notification, or "Log your score from this round" on a card) opens the
// score form straight away, filled in from that round, if you were tagged on
// it. Once your round is saved, the two are linked (link_partner_round), so
// each card shows the other's score and your friend hears about it.
// Router state recentRound ({ course, teeId, date, holes, score }; see
// readRecentRound) also opens the score form here, filled in. "Add your
// recent rounds" used to send a calculator round from the last 8 days this
// way. Since the one-Save change it saves those rounds itself and sends
// nothing here. The state is still read, for a golfer who was mid-way when
// that change went live, and for tests. Removing it is a later tidy-up.
// A claim from a friend's claim link opens /add?with=<their round
// id>&claim=1, with { claimScore: 91 } in the history state
// (usePendingClaim.js, ClaimPage.js): the same form, with your score filled
// in too and its own banner.
// The score form's "Who'd you play with?" picks are saved here, right after
// the round (ScoreEntry hands them over with the saved row), not by the
// post-round screen: this page outlives that screen, so closing it quickly
// never loses them. In a round logged from a tag or a claim, they're saved
// once the two rounds are linked (that tags the friend back, and the save
// keeps everyone already on the round). The post-round screen shows
// "Saving who you played with…" meanwhile, and if the save fails, its
// picker shows the picks with "Try again".
function CourseSearch() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const withRoundId = searchParams.get('with')
  // Opened by a claim from a friend's claim link, with your score
  const fromClaim = searchParams.get('claim') === '1'
  // (in the page's history state; an older address may still carry
  // &score=, which is read too)
  const claimScore = fromClaim
    ? (readClaimScore(location.state?.claimScore) ?? readClaimScore(searchParams.get('score')))
    : null
  const [activeTab, setActiveTab] = useState('name')
  const [nameSearch, setNameSearch] = useState('')
  const [locationSearch, setLocationSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState([])
  const [resultsCount, setResultsCount] = useState('')
  const [locationStatus, setLocationStatus] = useState('')
  const [selectedCourse, setSelectedCourse] = useState(null)
  const [showScoreEntry, setShowScoreEntry] = useState(false)
  // The round just saved (with its server-computed stats) for the payoff screen
  const [postedRound, setPostedRound] = useState(null)
  // That round was logged from a friend's claim link
  const [postedFromClaim, setPostedFromClaim] = useState(false)

  // Logging your score from a round you were tagged on:
  // { taggedRoundId, tagger, place, prefill, fromClaim } (see
  // partnersService.loadTaggedRound)
  const [partnerContext, setPartnerContext] = useState(null)
  // null, 'loading' while that round is read, or 'unavailable' (can't be used)
  const [withStatus, setWithStatus] = useState(null)
  // true while the saved round is being linked to the friend's (the payoff
  // screen's "Who'd you play with?" waits, because linking tags them back)
  const [linking, setLinking] = useState(false)
  // Tagged on a game you'd already posted: { round, tagger, place, prefill,
  // candidates } while you choose to link it or log a new score
  const [ownRoundChoice, setOwnRoundChoice] = useState(null)
  // The candidate being linked (its id), and what went wrong
  const [linkingExisting, setLinkingExisting] = useState(null)
  const [linkError, setLinkError] = useState('')
  const withRequestRef = useRef(0)
  // The score form's picks being saved for the round just posted:
  // { roundId, status: 'saving' | 'saved' | 'failed' | 'missing', picks,
  //   error, done } (done resolves true once they're saved). null when
  // nobody was picked.
  const [picksSave, setPicksSave] = useState(null)
  // The round whose picks count (an older round's answer is ignored)
  const picksRoundRef = useRef(null)
  // A round handed over in the router state (recentRound, see
  // readRecentRound), read once: { course, prefill } while its form is open
  const [recentRound, setRecentRound] = useState(() => readRecentRound(location.state))

  useEffect(() => {
    if (!recentRound) return
    setSelectedCourse(recentRound.course)
    setShowScoreEntry(true)
    // Forget it in the history entry, so Back or a reload doesn't open it again
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    // (once, when the page opens with it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Drop ?with= (and a claim's ?claim=1&score=) from the address
  // (replacing, so Back doesn't reopen it)
  const forgetWithParam = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('with')
      next.delete('claim')
      next.delete('score')
      return next
    }, { replace: true })
  }

  useEffect(() => {
    if (!withRoundId || !user?.id) return
    const requestId = ++withRequestRef.current
    setWithStatus('loading')
    setOwnRoundChoice(null)
    partnersService.loadTaggedRound(withRoundId, user.id, { score: claimScore }).then(({ data, reason }) => {
      if (requestId !== withRequestRef.current) return
      if (!reason) {
        setWithStatus(null)
        openPrefilledForm({ ...data, fromClaim })
        return
      }
      if (reason === 'has_own_round') {
        // Ask first: link the round already posted, or log a new one
        setWithStatus(null)
        setLinkError('')
        setOwnRoundChoice({ ...data, fromClaim })
        return
      }
      forgetWithParam()
      if (reason === 'already_linked' || reason === 'not_tagged') {
        // Your score from that game is already in (their round now shows it
        // next to theirs), or you're no longer tagged on it: show the round
        setWithStatus(null)
        navigate(`/rounds/${encodeURIComponent(data.round.short_code || data.round.id)}`, { replace: true })
      } else if (reason === 'unavailable' || reason === 'no_course') {
        setWithStatus('unavailable')
      } else {
        // 'missing' (not set up yet), 'invalid', 'own': just the normal page
        setWithStatus(null)
      }
    })
    // Runs when the ?with= round (or the user) changes; forgetWithParam and
    // navigate change on every render and must not restart it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withRoundId, user?.id])

  // The score form, filled in from the round you were tagged on
  const openPrefilledForm = (data) => {
    const ownerId = data.round?.user_id
    const ownerName = data.tagger?.username
    setPartnerContext({
      taggedRoundId: data.round.id,
      tagger: data.tagger,
      place: data.place,
      prefill: data.prefill,
      fromClaim: data.fromClaim === true,
      // The friend whose round it is: "@mike ✓" in "Who'd you play with?"
      lockedPartner: ownerId && ownerName
        ? { id: ownerId, username: ownerName, avatar_url: data.tagger?.avatar_url || null }
        : null,
    })
    setSelectedCourse(data.prefill.course)
    setShowScoreEntry(true)
    trackEvent('partner_prefill_opened')
  }

  // "It's a different round": log a new score after all
  const logNewScoreInstead = () => {
    const choice = ownRoundChoice
    setOwnRoundChoice(null)
    setLinkError('')
    if (choice) openPrefilledForm(choice)
  }

  // "Link my 88": that round becomes your score from the game, and their
  // round (now showing both scores) opens
  const linkExistingRound = async (candidate) => {
    const choice = ownRoundChoice
    if (!choice || linkingExisting) return
    setLinkingExisting(candidate.id)
    setLinkError('')
    const { data, error } = await partnersService.linkPartnerRound(choice.round.id, candidate.id)
    setLinkingExisting(null)
    if (error) {
      trackEvent('partner_round_linked', { status: 'failed', existing: true })
      // The database's own words for these (a private round, no longer
      // tagged, their round gone); anything else is the connection
      setLinkError(['22023', '42501', 'P0002'].includes(error.code)
        ? error.message
        : "Couldn't link them. Check your connection and try again.")
      return
    }
    trackEvent('partner_round_linked', { status: data.status, existing: true })
    // From a claim link: linking the round they already posted is their post
    if (choice.fromClaim) trackEvent('claim_post_done', { existing: true })
    setOwnRoundChoice(null)
    forgetWithParam()
    navigate(`/rounds/${encodeURIComponent(choice.round.short_code || choice.round.id)}`, { replace: true })
  }

  const closeScoreEntry = () => {
    setShowScoreEntry(false)
    setSelectedCourse(null)
    setRecentRound(null)
    if (partnerContext) {
      setPartnerContext(null)
      forgetWithParam()
    }
  }

  // Saves the score form's picks on the round just posted, after `after`
  // (the link to a friend's round, when there is one), keeping whoever is
  // already on it (partnersService.addRoundPartners). Tried once more after
  // 2 seconds if it fails for a reason that may pass. Each try, and the wait
  // for `after`, stops after PICKS_ATTEMPT_MS, so `done` always settles. If
  // `after` hasn't answered by then, nothing is saved here (the save fails,
  // and the post-round picker offers "Try again" once the link is in).
  const savePicks = (roundId, picks, after) => {
    const partnerIds = picks.filter((p) => p.partner_id).map((p) => p.partner_id)
    const names = picks.filter((p) => !p.partner_id).map((p) => p.partner_name)
    let resolveDone
    const done = new Promise((resolve) => { resolveDone = resolve })
    picksRoundRef.current = roundId
    setPicksSave({ roundId, status: 'saving', picks, error: null, done })
    const finish = (status, error) => {
      if (picksRoundRef.current === roundId) {
        setPicksSave((prev) => (prev?.roundId === roundId ? { ...prev, status, error } : prev))
      }
      resolveDone(status !== 'failed')
    }
    ;(async () => {
      if (after) {
        // The link (worked or not) must have answered before the round's
        // list is read: it may tag the friend back
        const answered = await withinTime(
          Promise.resolve(after).then(() => true, () => true),
          PICKS_ATTEMPT_MS,
          false,
        )
        if (!answered) {
          trackEvent('partners_save_failed', { source: 'score_entry' })
          finish('failed', PICKS_TIMEOUT_ERROR)
          return
        }
      }
      const attempt = () => {
        let timedOut = false
        return withinTime(
          partnersService.addRoundPartners(roundId, { partnerIds, names }, { stopped: () => timedOut }),
          PICKS_ATTEMPT_MS,
          { data: null, error: PICKS_TIMEOUT_ERROR },
          () => { timedOut = true },
        )
      }
      let reply = await attempt()
      if (reply.error && !reply.error.missing && !PICKS_FINAL_CODES.includes(String(reply.error.code))) {
        await wait(PICKS_RETRY_MS)
        reply = await attempt()
      }
      if (!reply.error) {
        // Counts of who was picked in the form, never who
        trackEvent('partners_saved', { source: 'score_entry', golfers: partnerIds.length, names: names.length })
        finish('saved', null)
      } else if (reply.error.missing) {
        finish('missing', null)
      } else {
        trackEvent('partners_save_failed', { source: 'score_entry' })
        finish('failed', reply.error)
      }
    })().catch((error) => {
      console.error('Could not save who you played with:', error)
      finish('failed', error)
    })
  }

  const handleRoundSaved = (round, { partners = [] } = {}) => {
    const context = partnerContext
    const picks = Array.isArray(partners) ? partners.filter(Boolean) : []
    setShowScoreEntry(false)
    setSelectedCourse(null)
    setRecentRound(null)
    setPostedFromClaim(context?.fromClaim === true)
    let linked = null
    if (context) {
      setPartnerContext(null)
      forgetWithParam()
      if (context.fromClaim) trackEvent('claim_post_done')
      setLinking(true)
      linked = partnersService.linkPartnerRound(context.taggedRoundId, round.id).then(({ data, error }) => {
        trackEvent('partner_round_linked', { status: error ? 'failed' : data.status })
        setLinking(false)
      })
    }
    if (picks.length > 0 && round?.id) {
      // In a tag or claim flow, after the link (worked or not): it tags the
      // friend back, and the save keeps them on
      savePicks(round.id, picks, linked)
    } else {
      picksRoundRef.current = round?.id || null
      setPicksSave(null)
    }
    // Show the payoff: Dogleg Score, badges, handicap, Share
    setPostedRound(round)
  }

  const switchTab = (tab) => {
    setActiveTab(tab)
    setResults([])
    setResultsCount('')
  }

  const searchByName = async () => {
    const searchTerm = nameSearch.trim()
    if (!searchTerm) {
      alert('Please enter a club or course name')
      return
    }

    setLoading(true)
    const startTime = Date.now()

    try {
      // Search in both clubs and courses
      const { data: clubResults, error: clubError } = await supabase
        .from('clubs')
        .select(`
          club_id,
          club_name,
          city,
          state,
          courses!inner(
            course_id,
            course_name,
            num_holes,
            total_par
          )
        `)
        .ilike('club_name', `%${searchTerm}%`)
        .limit(20)

      const { data: courseResults, error: courseError } = await supabase
        .from('courses')
        .select(`
          course_id,
          course_name,
          num_holes,
          total_par,
          clubs!inner(
            club_id,
            club_name,
            city,
            state
          )
        `)
        .ilike('course_name', `%${searchTerm}%`)
        .limit(20)

      if (clubError) throw clubError
      if (courseError) throw courseError

      // Combine and format results
      const allResults = []
      
      // Add club results
      if (clubResults) {
        clubResults.forEach(club => {
          club.courses.forEach(course => {
            allResults.push({
              club_id: club.club_id,
              club_name: club.club_name,
              city: club.city,
              state: club.state,
              course_id: course.course_id,
              course_name: course.course_name,
              num_holes: course.num_holes,
              total_par: course.total_par,
              match_type: 'club'
            })
          })
        })
      }

      // Add course results (avoiding duplicates)
      if (courseResults) {
        courseResults.forEach(course => {
          const exists = allResults.find(r => r.course_id === course.course_id)
          if (!exists) {
            allResults.push({
              club_id: course.clubs.club_id,
              club_name: course.clubs.club_name,
              city: course.clubs.city,
              state: course.clubs.state,
              course_id: course.course_id,
              course_name: course.course_name,
              num_holes: course.num_holes,
              total_par: course.total_par,
              match_type: 'course'
            })
          }
        })
      }

      const searchTime = ((Date.now() - startTime) / 1000).toFixed(2)
      setResults(allResults)
      setResultsCount(`Found ${allResults.length} courses in ${searchTime}s`)
      
    } catch (error) {
      console.error('Search error:', error)
      alert('Search failed: ' + error.message)
    } finally {
      setLoading(false)
    }
  }

  const searchByLocation = async () => {
    const input = locationSearch.trim()
    
    if (!input) {
      alert('Please enter a location (city, state, zip code, or combination)')
      return
    }

    setLoading(true)
    const startTime = Date.now()

    try {
      // Parse the input
      let city = ''
      let state = ''
      let zipCode = ''

      // Check if it's a zip code (3-5 digits)
      if (/^\d{3,5}$/.test(input)) {
        zipCode = input
        // If it starts with 0, also create version without leading zero
        if (input.startsWith('0')) {
          zipCode = parseInt(input).toString() // This removes leading zeros
        }
      } 
      // Check if it contains a comma (city, state format)
      else if (input.includes(',')) {
        const parts = input.split(',').map(p => p.trim())
        city = parts[0]
        state = parts[1] || ''
      }
      // Check if last word might be a 2-letter state
      else {
        const words = input.split(' ').filter(w => w.length > 0)
        const lastWord = words[words.length - 1]
        
        if (lastWord && lastWord.length === 2 && words.length > 1) {
          state = lastWord.toUpperCase()
          city = words.slice(0, -1).join(' ')
        }
        else if (input.length === 2) {
          state = input.toUpperCase()
        } 
        else {
          city = input
        }
      }

      let query = supabase
        .from('clubs')
        .select(`
          club_id,
          club_name,
          city,
          state,
          postal_code,
          courses!inner(
            course_id,
            course_name,
            num_holes,
            total_par
          )
        `)

      // Build the query based on what we parsed
      if (zipCode) {
        const strippedZip = parseInt(input).toString()
        const conditions = [
          `postal_code.eq.${strippedZip}`,
          `postal_code.eq.${input}`,
          `postal_code.like.${strippedZip}-%`
        ]
        query = query.or(conditions.join(','))
      } else {
        if (city && state) {
          query = query.ilike('city', `%${city}%`)
          if (state.length === 2) {
            query = query.eq('state', state.toUpperCase())
          } else {
            query = query.ilike('state', `%${state}%`)
          }
        } else if (city) {
          query = query.or(`city.ilike.%${city}%,state.ilike.%${city}%`)
        } else if (state) {
          if (state.length === 2) {
            query = query.eq('state', state.toUpperCase())
          } else {
            query = query.ilike('state', `%${state}%`)
          }
        }
      }

      const { data: clubs, error } = await query.limit(50)
      
      if (error) throw error

      // Format results
      const formattedResults = []
      clubs?.forEach(club => {
        club.courses.forEach(course => {
          formattedResults.push({
            club_id: club.club_id,
            club_name: club.club_name,
            city: club.city,
            state: club.state,
            course_id: course.course_id,
            course_name: course.course_name,
            num_holes: course.num_holes,
            total_par: course.total_par
          })
        })
      })

      const searchTime = ((Date.now() - startTime) / 1000).toFixed(2)
      setResults(formattedResults)
      setResultsCount(`Found ${formattedResults.length} courses in ${searchTime}s`)
      
    } catch (error) {
      console.error('Location search error:', error)
      alert('Search failed: ' + error.message)
    } finally {
      setLoading(false)
    }
  }

  const searchNearby = async () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser')
      return
    }

    setLocationStatus('📍 Getting your location...')
    
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude
        const lng = position.coords.longitude
        
        setLocationStatus(
          <>📍 Your location: {lat.toFixed(4)}, {lng.toFixed(4)}<br/>Searching nearby courses...</>
        )
        
        setLoading(true)
        const startTime = Date.now()

        try {
          const { data: nearbyResults, error } = await supabase
            .rpc('search_golf_courses', {
              search_text: '',
              user_lat: lat,
              user_lng: lng,
              max_distance_miles: 15
            })

          if (error) throw error

          const formattedResults = nearbyResults
            .map(r => ({
              club_id: r.club_id,
              club_name: r.club_name,
              course_id: r.course_id,
              course_name: r.course_name,
              city: r.city,
              state: r.state,
              num_holes: r.num_holes || 18,
              total_par: r.total_par,
              distance: r.distance_miles
            }))
            .sort((a, b) => a.distance - b.distance)
            .slice(0, 20)
          
          const searchTime = ((Date.now() - startTime) / 1000).toFixed(2)
          setResults(formattedResults)
          setResultsCount(`Found ${nearbyResults.length} courses within 15 miles in ${searchTime}s`)
          
        } catch (error) {
          console.error('Nearby search error:', error)
          alert('Search failed: ' + error.message)
        } finally {
          setLoading(false)
        }
      },
      (error) => {
        setLocationStatus(`❌ Unable to get location: ${error.message}`)
      }
    )
  }

  const selectCourse = (courseId) => {
  const selected = results.find(r => r.course_id === courseId)
  if (selected) {
    setWithStatus(null)
    // Searched for a course instead of answering "Link my 88"
    if (ownRoundChoice) {
      setOwnRoundChoice(null)
      forgetWithParam()
    }
    setRecentRound(null)
    setSelectedCourse(selected)
    setShowScoreEntry(true)
  }
}


  return (
    <div className="max-w-4xl mx-auto p-2 sm:p-4">
      {/* Header — slim and neutral, content is the hero */}
      <div className="px-1 pb-3">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">⛳ Add a Round</h1>
        <p className="text-sm text-gray-500 mt-0.5">Search from over 22,000 golf courses in the United States</p>
      </div>

      {/* Opening a round you were tagged on (/add?with=...) */}
      {withStatus === 'loading' && (
        <p role="status" className="mx-1 mb-3 text-sm text-gray-500 animate-pulse">Opening the round you were tagged on…</p>
      )}
      {withStatus === 'unavailable' && (
        <div role="status" className="mx-1 mb-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          We couldn't fill this in from that round (it may have been removed or made private). Search for your course below to log your score.
        </div>
      )}
      {ownRoundChoice && (
        <OwnRoundChoice
          choice={ownRoundChoice}
          linkingId={linkingExisting}
          error={linkError}
          onLink={linkExistingRound}
          onNew={logNewScoreInstead}
        />
      )}

      {/* Search Tabs */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="flex border-b">
          <button 
            onClick={() => switchTab('name')} 
            className={`flex-1 py-3 px-4 font-semibold ${
              activeTab === 'name' 
                ? 'bg-green-50 text-green-700 border-b-2 border-green-700' 
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            Search by Name
          </button>
          <button 
            onClick={() => switchTab('location')} 
            className={`flex-1 py-3 px-4 font-semibold ${
              activeTab === 'location' 
                ? 'bg-green-50 text-green-700 border-b-2 border-green-700' 
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            Search by Location
          </button>
          <button 
            onClick={() => switchTab('nearby')} 
            className={`flex-1 py-3 px-4 font-semibold ${
              activeTab === 'nearby' 
                ? 'bg-green-50 text-green-700 border-b-2 border-green-700' 
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            Find Nearby
          </button>
        </div>

        {/* Search Panels */}
        <div className="p-6">
          {/* Name Search */}
          {activeTab === 'name' && (
            <div className="search-panel">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Search by Club or Course Name
              </label>
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={nameSearch}
                  onChange={(e) => setNameSearch(e.target.value)}
                  onKeyUp={(e) => e.key === 'Enter' && searchByName()}
                  placeholder="e.g., Pebble Beach, Augusta National..."
                  className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                />
                <button 
                  onClick={searchByName} 
                  className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  Search
                </button>
              </div>
            </div>
          )}

          {/* Location Search */}
          {activeTab === 'location' && (
            <div className="search-panel">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Enter City, State, Zip Code, or combination
              </label>
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={locationSearch}
                  onChange={(e) => setLocationSearch(e.target.value)}
                  onKeyUp={(e) => e.key === 'Enter' && searchByLocation()}
                  placeholder="e.g., Orlando  |  Orlando, FL  |  32789"
                  className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                />
                <button 
                  onClick={searchByLocation} 
                  className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  Search
                </button>
              </div>
              <p className="text-xs text-gray-500 mt-2">
                Examples: "Scottsdale" | "Scottsdale, AZ" | "85255" | "Chicago, Illinois"
              </p>
            </div>
          )}

          {/* Nearby Search */}
          {activeTab === 'nearby' && (
            <div className="search-panel">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4">
                <p className="text-sm text-blue-800">
                  📍 Click "Get My Location" to find courses within 15 miles of you
                </p>
              </div>
              <button 
                onClick={searchNearby} 
                className="w-full px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold"
              >
                Get My Location & Find Courses
              </button>
              <div className="mt-4 text-center text-gray-600">
                {locationStatus}
              </div>
            </div>
          )}

          {/* Loading Indicator */}
          {loading && (
            <div className="mt-6 flex justify-center">
              <div className="spinner"></div>
            </div>
          )}

          {/* Results Count */}
          {resultsCount && (
            <div className="mt-6 text-sm text-gray-600">
              <strong>{resultsCount}</strong>
            </div>
          )}

          {/* Results */}
          <div className="mt-6 space-y-4">
            {results.length === 0 && resultsCount && (
              <div className="text-center py-8 text-gray-500">
                No courses found. Try a different search.
              </div>
            )}
            {results.map(course => (
              <div key={course.course_id} className="bg-white border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow">
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <h3 className="font-bold text-lg text-green-700">
  {getDisplayName(course)}
</h3>
                    <p className="text-sm text-gray-600 mt-1">
                      📍 {course.city || 'City N/A'}, {course.state || 'State N/A'}
                    </p>
                    <div className="flex gap-4 mt-2 text-sm">
                      <span className="text-gray-600">
                        Holes: <strong>{course.num_holes || 18}</strong>
                      </span>
                      {course.total_par && (
                        <span className="text-gray-600">
                          Par: <strong>{course.total_par}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                  {course.distance !== undefined && (
                    <div className="text-right">
                      <div className="bg-blue-100 text-blue-800 px-3 py-1 rounded-full text-sm font-semibold">
                        {course.distance.toFixed(1)} mi
                      </div>
                    </div>
                  )}
                </div>
                <div className="mt-3 flex gap-2">
                  <button 
                    onClick={() => selectCourse(course.course_id)} 
                    className="text-sm bg-green-600 text-white px-4 py-1 rounded hover:bg-green-700"
                  >
                    Select Course
                  </button>
                   </div>
              </div>
            ))}
          </div>

          {/* Can't find course help text */}
          <div className="mt-8 pt-6 border-t border-gray-200 text-center">
            <p className="text-sm text-gray-500">
              Can't find your course?{' '}
              <a 
                href="mailto:courses@dogleg.io?subject=Add%20a%20Course"
                className="text-green-600 hover:text-green-700 underline"
              >
                Email us at courses@dogleg.io
              </a>
              {' '}with the course name and location and we'll add it.
            </p>
          </div>
        </div>
      </div>

{/* Score Entry Modal */}
{showScoreEntry && (
  <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-start justify-center overflow-y-auto">
    <div className="w-full max-w-md mt-10 mb-10">
      <ScoreEntry 
        // A new form for each round it's filled in from
        key={partnerContext ? `with-${partnerContext.taggedRoundId}` : recentRound ? 'recent' : 'search'}
        course={selectedCourse}
        prefill={partnerContext?.prefill || recentRound?.prefill}
        notice={partnerContext
          ? (partnerContext.fromClaim
            ? <ClaimRoundNotice tagger={partnerContext.tagger} />
            : <PartnerRoundNotice tagger={partnerContext.tagger} place={partnerContext.place} />)
          : null}
        lockedPartner={partnerContext?.lockedPartner || null}
        onComplete={handleRoundSaved}
        onCancel={closeScoreEntry}
      />
    </div>
  </div>
)}

      {/* After saving: View round and Done navigate away; closing stays here
          so the golfer can add another round */}
      {postedRound && (
        <PostRoundModal
          round={postedRound}
          partnersReady={!linking && picksSave?.status !== 'saving'}
          pendingPartners={picksSave?.roundId === postedRound.id ? picksSave : null}
          fromClaim={postedFromClaim}
          onClose={() => setPostedRound(null)}
        />
      )}
    </div>
  )
}

export default CourseSearch