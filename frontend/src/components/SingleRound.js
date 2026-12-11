import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { roundsService } from '../services/roundsService'
import { followService } from '../services/followService'
import { growthService } from '../services/growthService'
import { partnersService } from '../services/partnersService'
import { cardService } from '../services/cardService'
import { supabase } from '../services/supabase'
import { useAuth } from '../context/AuthContext'
import FollowButton from './FollowButton'
import ShareModal from './ShareModal'
import RoundCard from './RoundCard'
import ModalShell from './ModalShell'
import { withMyReaction } from '../utils/reactions'
import { isValidUsername, COMMENT_MAX_LENGTH } from '../utils/commentStarters'
import { trackEvent } from '../utils/track'
import { isValidInviteUsername, cleanInviteChannel, storePendingInvite } from '../utils/invite'
import {
  storePendingAction,
  readPendingAction,
  clearPendingAction,
  takePendingActionArmed,
  restorePendingActionFromSignup,
  joinSheetTitle,
  pendingActionEmoji,
  PENDING_ACTION_APPLIED_EVENT,
} from '../utils/pendingAction'

// One round on its own page (/rounds/:roundId — a short code or the id).
//
// Signed in: the normal card with reactions, comments and a Follow button.
// Signed out (someone opened a shared link): a read-only card loaded through
// the get_public_round database function, which only returns public rounds,
// plus a "Join Dogleg" call to action. The app shell wraps this page in the
// small PublicShell frame for signed-out visitors.
//
// "Intent first": a signed-out visitor can still tap a reaction or type a
// comment. Nothing is saved to the round; what they wanted is remembered in
// this browser (utils/pendingAction.js) and a sheet asks them to join. Once
// they have an account, the app shell does it for them (applyPendingAction
// and usePendingRoundAction below) and this page, if it's open on that
// round, reloads to show it.
//
// A shared round's link names the golfer who shared it
// (/rounds/<code>?via=<username>&ch=share, ShareModal.js). A signed-out
// visitor who opens it has that golfer remembered as their inviter, the
// same way an invite link does (InvitePage.js), so signing up from here
// follows them and counts as their invite even without a tap. Unlike an
// invite link, it only counts for a new account: someone who already had
// one and just logs in here isn't made to follow the sharer.
//
// The share image prints the round's short code to type by hand
// ("www.dogleg.io/rounds/UM6QVL"). Codes are upper case, so a code typed in
// lower case that finds nothing is tried again in upper case.

// A round's id (a UUID) rather than its short code
const isRoundUuid = (code) => typeof code === 'string' && code.length === 36 && code.includes('-')

// Short codes are upper case ("UM6QVL"). For a code with lower case letters
// in it (typed by hand), the upper case one to try when it finds nothing;
// otherwise null.
export function upperCaseRetryCode(code) {
  if (typeof code !== 'string' || !code || isRoundUuid(code)) return null
  const upper = code.toUpperCase()
  return upper !== code ? upper : null
}

const EMPTY_REACTIONS = {
  fire: 0, clap: 0, dart: 0, goat: 0,
  vomit: 0, clown: 0, skull: 0, laugh: 0
}

// Turns the get_public_round result ({ round, author, reactions,
// comment_count, comments }) into the round shape the rest of this page and
// RoundCard use. Returns null for an empty or malformed result. Exported for
// the unit test.
export function normalizePublicRound(payload) {
  if (!payload || typeof payload !== 'object') return null
  const round = payload.round
  if (!round || typeof round !== 'object' || !round.id) return null

  // Only the reaction types the card knows how to draw, as plain numbers
  const reactions = { ...EMPTY_REACTIONS }
  for (const [type, count] of Object.entries(payload.reactions || {})) {
    const n = Number(count)
    if (Object.prototype.hasOwnProperty.call(reactions, type) && Number.isFinite(n) && n > 0) {
      reactions[type] = n
    }
  }

  const comments = (Array.isArray(payload.comments) ? payload.comments : []).map((c, index) => ({
    id: c?.id ?? `comment-${index}`,
    text: typeof c?.content === 'string' ? c.content : '',
    author: c?.author?.username || c?.author?.full_name || 'Golfer',
    author_username: c?.author?.username || null,
    author_avatar: c?.author?.avatar_url || null,
    date: c?.created_at,
  }))

  const author = payload.author && typeof payload.author === 'object'
    ? {
        username: payload.author.username || null,
        full_name: payload.author.full_name || null,
        avatar_url: payload.author.avatar_url || null,
      }
    : null

  const commentCount = Number(payload.comment_count)

  return {
    ...round,
    profiles: author,
    reactions,
    comments,
    comment_count: Number.isFinite(commentCount) ? commentCount : comments.length,
    userReacted: [],
    isFollowing: false,
  }
}

// ---- After sign-up: send what the visitor tapped (utils/pendingAction.js) ----

// Does what a signed-out visitor tapped on a shared round, once the signed-in
// user has a username: the reaction or comment goes on that round, and they
// follow the golfer who posted it, so their new feed starts with a friend in
// it. The intent is forgotten as soon as it is picked up, whatever happens
// next (round gone, a database error), so it is never applied twice.
//
// It is sent straight away only when this sign-in started from that round
// in this tab (the sign-in screen marked it: armPendingAction), or when the
// user has just said yes to it (confirmedSavedAt, the savedAt of the tap
// they were shown). Any other sign-in on this browser, such as the landing
// page, an email link opened in a new tab, or someone else on a shared
// computer, gets 'confirm' first, so words a different person typed are
// never posted in their name without asking.
//
// Resolves to { status } where status is:
//  - 'waiting': no username yet (UsernameSetup comes first); kept for later
//  - 'none': nothing saved (or it had expired, or was junk)
//  - 'gone': the round can't be seen any more. Row Level Security hides other
//    people's private rounds and rounds by banned golfers from this account,
//    and getRound skips hidden ones, so nothing is sent and nothing is said.
//  - 'confirm': ask first; kept until they answer. With { kind, reaction,
//    text, author, roundId, roundPath, isOwn, savedAt } for the question.
//  - 'sent' or 'error' (the save failed), with { kind, reaction, author,
//    roundId, roundPath, followed, isOwn } for the toast.
export async function applyPendingAction({ userId, username, confirmedSavedAt = null }) {
  if (!userId || !username) return { status: 'waiting' }

  // (read for every sign-in, so a mark never carries over to a later one)
  const armedAt = takePendingActionArmed()
  const action = readPendingAction()
  if (!action) return { status: 'none' }
  const confirmed = armedAt === action.savedAt || confirmedSavedAt === action.savedAt
  if (confirmed) clearPendingAction()

  let round = null
  try {
    const { data, error } = await roundsService.getRound(action.roundId)
    if (error && error.code !== 'PGRST116') {
      // Not "no such round" but a failed request: say it didn't go out (or,
      // before asking, just ask again on the next visit)
      console.error('Could not look up the round for the saved tap:', error)
      if (!confirmed) return { status: 'none' }
      return { status: 'error', kind: action.kind, reaction: action.reaction, author: action.author }
    }
    if (data && data.id === action.roundId) round = data
  } catch (error) {
    console.error('Could not look up the round for the saved tap:', error)
    if (!confirmed) return { status: 'none' }
    return { status: 'error', kind: action.kind, reaction: action.reaction, author: action.author }
  }
  // (RLS already hides these; checked again so a looser policy can't leak them)
  if (!round || round.is_deleted || (round.is_private && round.user_id !== userId)) {
    clearPendingAction()
    return { status: 'gone' }
  }

  const isOwn = round.user_id === userId
  const result = {
    kind: action.kind,
    reaction: action.reaction,
    author: isValidUsername(round.profiles?.username) ? round.profiles.username : action.author,
    roundId: round.id,
    roundPath: `/rounds/${encodeURIComponent(round.short_code || round.id)}`,
    isOwn,
    followed: false,
  }

  if (!confirmed) {
    return { ...result, status: 'confirm', text: action.kind === 'comment' ? action.text : undefined, savedAt: action.savedAt }
  }

  let saved = false
  try {
    if (action.kind === 'reaction') {
      const { error } = await roundsService.saveReaction(round.id, action.reaction, true)
      if (error) throw error
    } else {
      const { data, error } = await roundsService.saveComment(round.id, action.text)
      if (error || !data) throw error || new Error('The comment was not saved')
    }
    saved = true
  } catch (error) {
    console.error('Could not send the saved reaction or comment:', error)
  }

  // Follow the golfer whose round brought them here (even if the tap itself
  // failed: their rounds in the feed are the bigger win). followUser also
  // tells the Feed to refresh; the "started following you" notification
  // comes from the database.
  if (!isOwn && round.user_id) {
    try {
      if (!(await followService.isFollowing(round.user_id))) {
        const { error } = await followService.followUser(round.user_id)
        if (error) console.error('Could not follow the golfer:', error)
        else result.followed = true
      }
    } catch (error) {
      console.error('Could not follow the golfer:', error)
    }
  }

  // A round page already open on this round reloads to show it
  try {
    window.dispatchEvent(new CustomEvent(PENDING_ACTION_APPLIED_EVENT, {
      detail: { roundId: round.id, shortCode: round.short_code || null },
    }))
  } catch {
    // no CustomEvent (a very old browser): the page shows it on its next load
  }

  return { ...result, status: saved ? 'sent' : 'error' }
}

// For the app shell: applies a saved tap once per signed-in user, in the
// background. Returns [result for the toast or the question, or null,
// dismiss, { send, discard }]. While result.status is 'confirm' the shell
// asks first: send posts it, discard forgets it. dismiss and discard keep
// the same identity across renders. Safe under StrictMode's doubled
// effects, like usePendingInviteFollow in InvitePage.js: the ref keeps the
// second run from starting again.
// signupDetails (optional): the user's user_metadata. An email sign-up
// confirmed in another browser carries the tap there (pending_action); it
// is put back in this browser first, never marked as started from that
// round (so the shell asks before sending), and removed from the sign-up
// details.
export function usePendingRoundAction(userId, username, signupDetails = null) {
  const [result, setResult] = useState(null)
  const startedForRef = useRef(null)
  const mountedRef = useRef(false)
  // Read when the tap is applied, not a reason to apply it again
  const signupDetailsRef = useRef(signupDetails)
  signupDetailsRef.current = signupDetails

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const report = useCallback((outcome) => {
    if (outcome.status === 'confirm') {
      if (mountedRef.current) setResult(outcome)
      return
    }
    if (outcome.status !== 'sent' && outcome.status !== 'error') return
    // How many shared-link taps turn into real ones (no personal data)
    trackEvent('round_intent_sent', { kind: outcome.kind, ok: outcome.status === 'sent' })
    if (mountedRef.current) setResult(outcome)
  }, [])

  useEffect(() => {
    if (!userId || !username) return
    if (startedForRef.current === userId) return
    startedForRef.current = userId

    const details = signupDetailsRef.current
    if (details && typeof details === 'object' && details.pending_action !== undefined && details.pending_action !== null) {
      try {
        restorePendingActionFromSignup(details)
      } catch {
        // never stops anything
      }
      try {
        Promise.resolve(growthService.forgetSignupPendingAction()).catch(() => {})
      } catch {
        // best effort
      }
    }

    applyPendingAction({ userId, username }).then(
      report,
      (error) => console.error('Could not send the saved tap:', error)
    )
  }, [userId, username, report])

  const dismiss = useCallback(() => setResult(null), [])

  // The answers to "Send 🔥 to @mike?". Only the tap they were shown is
  // sent: a newer one saved meanwhile is asked about again.
  const asked = result?.status === 'confirm' ? result : null
  const send = useCallback(() => {
    if (!asked) return
    setResult(null)
    applyPendingAction({ userId, username, confirmedSavedAt: asked.savedAt }).then(
      report,
      (error) => console.error('Could not send the saved tap:', error)
    )
  }, [asked, userId, username, report])
  const discard = useCallback(() => {
    clearPendingAction()
    setResult(null)
  }, [])

  return [result, dismiss, { send, discard }]
}

// The sheet a signed-out visitor gets after tapping a reaction or posting a
// comment: "Join Dogleg to send your 🔥 to @mike". When this browser could
// remember the tap it goes out as soon as they're in; otherwise joining
// still brings them straight back to this round.
function JoinToSendSheet({ action, saved, onJoin, onLogIn, onClose }) {
  const author = isValidUsername(action.author) ? action.author : null
  const followLine = author ? `, and you'll follow @${author} so their rounds show up in your feed` : ''

  return (
    <ModalShell onClose={onClose}>
      <div className="p-6 text-center">
        <div className="text-5xl leading-none mb-3" aria-hidden="true">{pendingActionEmoji(action)}</div>
        <h2 className="text-xl font-bold text-gray-900 break-words">{joinSheetTitle(action)}</h2>
        {action.kind === 'comment' && action.text && (
          <p className="mt-3 text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2 break-words">
            “{action.text}”
          </p>
        )}
        <p className="mt-3 text-sm text-gray-600">
          {saved
            ? `It's free. We'll send it the moment you're in${followLine}.`
            : "It's free, and you'll come straight back to this round."}
        </p>
        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onJoin}
            className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700"
          >
            Join free
          </button>
          <button
            type="button"
            onClick={onLogIn}
            className="w-full py-3 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50"
          >
            Log in
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 text-sm text-gray-500 hover:text-gray-800"
          >
            Not now
          </button>
        </div>
      </div>
    </ModalShell>
  )
}

function LoadingCard() {
  return (
    <div className="max-w-4xl mx-auto p-2 sm:p-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden animate-pulse">
        <div className="px-3 sm:px-4 pt-3 pb-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 bg-gray-200 rounded-full"></div>
            <div>
              <div className="h-3.5 bg-gray-200 rounded w-24 mb-1.5"></div>
              <div className="h-3 bg-gray-100 rounded w-16"></div>
            </div>
          </div>
        </div>
        <div className="px-3 sm:px-4 pb-4">
          <div className="h-5 bg-gray-200 rounded w-3/4 mb-2"></div>
          <div className="h-3.5 bg-gray-100 rounded w-1/2 mb-3"></div>
          <div className="h-16 bg-gray-100 rounded-lg"></div>
        </div>
      </div>
    </div>
  )
}

function SingleRound() {
  const { roundId } = useParams()
  const [round, setRound] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [shareRound, setShareRound] = useState(null)
  // Signed out: the "Join Dogleg to send your 🔥" sheet ({ action, saved })
  const [joinSheet, setJoinSheet] = useState(null)
  // The visitor's latest tap on this page. "Not now" forgets the saved copy;
  // this one is saved again if they then choose to join or log in from here.
  const lastIntentRef = useRef(null)

  // Bumped on every load, so a slow reply for an earlier load is ignored
  const loadIdRef = useRef(0)
  // The latest loader, for the listener below
  const quietReloadRef = useRef(null)

  const isPublicView = !user
  const isSignedIn = !!user

  // Signed out with ?via=<username>: remember the sharer as this visitor's
  // inviter (channel from ?ch=, else share). Anything that isn't a real
  // username's shape is ignored.
  const viaParams = new URLSearchParams(location.search)
  const via = viaParams.get('via')
  const viaChannel = cleanInviteChannel(viaParams.get('ch')) || 'share'
  useEffect(() => {
    if (user || !isValidInviteUsername(via)) return
    storePendingInvite(via, { channel: viaChannel, fromRound: true })
  }, [user, via, viaChannel])

  useEffect(() => {
    if (user) {
      loadSingleRound()
    } else {
      loadPublicRound()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundId, user?.id])

  useEffect(() => {
    quietReloadRef.current = () => loadSingleRound({ quiet: true })
  })

  // Just signed up from this round's link: the app shell sends the saved
  // reaction or comment (and follows the golfer) while this page loads, so
  // reload quietly once it's done to show it
  useEffect(() => {
    if (!isSignedIn) return
    const onApplied = (event) => {
      const detail = event?.detail || {}
      if (!detail.roundId) return
      if (detail.roundId === roundId || (detail.shortCode && String(detail.shortCode).toUpperCase() === String(roundId).toUpperCase())) {
        quietReloadRef.current?.()
      }
    }
    window.addEventListener(PENDING_ACTION_APPLIED_EVENT, onApplied)
    return () => window.removeEventListener(PENDING_ACTION_APPLIED_EVENT, onApplied)
  }, [roundId, isSignedIn])

  // Signed-out visitors: everything comes from one database function that
  // returns only public, non-deleted rounds (defined in database/security_hardening.sql)
  const loadPublicRound = async () => {
    const loadId = ++loadIdRef.current
    setIsLoading(true)

    let normalized = null
    try {
      const { data, error } = await supabase.rpc('get_public_round', { p_code: roundId })
      // An error here usually means the function isn't installed yet, or the
      // connection failed. Either way: show the "not available" state.
      if (error) {
        console.error('Could not load the public round:', error)
      } else {
        normalized = normalizePublicRound(data)
        // A short code typed in lower case off a share image
        const upper = upperCaseRetryCode(roundId)
        if (!normalized && upper) {
          const retry = await supabase.rpc('get_public_round', { p_code: upper })
          if (!retry.error) normalized = normalizePublicRound(retry.data)
        }
      }
    } catch (error) {
      console.error('Could not load the public round:', error)
    }

    if (loadId !== loadIdRef.current) return
    setRound(normalized)
    setIsLoading(false)
  }

  // quiet: a refresh of the round already on screen (no loading skeleton,
  // and the card stays if the refresh fails)
  const loadSingleRound = async ({ quiet = false } = {}) => {
    const loadId = ++loadIdRef.current
    if (!quiet) setIsLoading(true)

    // Check if roundId is a UUID or short_code
    const isUUID = isRoundUuid(roundId)

    let { data: roundData, error: roundError } = isUUID
      ? await roundsService.getRound(roundId)
      : await roundsService.getRoundByShortCode(roundId)

    // A short code typed in lower case off a share image
    const upper = upperCaseRetryCode(roundId)
    if ((!roundData || roundError) && upper && loadId === loadIdRef.current) {
      ({ data: roundData, error: roundError } = await roundsService.getRoundByShortCode(upper))
    }

    if (loadId !== loadIdRef.current) return

    if (!roundData || roundError) {
      setIsLoading(false)
      setRound(current => (quiet ? current : null))
      return
    }

    // Use the ACTUAL round ID (UUID) for fetching related data
    const actualRoundId = roundData.id

    const roundIds = [actualRoundId]

    // Playing partners ride along ("with @mike and Jake"; {} when the
    // database doesn't have them yet, which just means no partners line)
    const [reactionsData, commentsData, userReactionsData, partnersData] = await Promise.all([
      roundsService.getReactions(roundIds),
      roundsService.getComments(roundIds),
      user ? roundsService.getUserReactions(roundIds) : { data: [] },
      partnersService.getRoundPartners(roundIds)
    ])

    const reactions = reactionsData.data || []
    const comments = commentsData.data || []
    const userReactions = userReactionsData.data || []

    // Only check follow status if round has a user_id and it's not the current user
    let followStatuses = {}
    if (roundData.user_id && roundData.user_id !== user?.id) {
      followStatuses = await followService.getFollowStatuses([roundData.user_id])
    }

    if (loadId !== loadIdRef.current) return

    const roundReactions = reactions.filter(r => r.round_id === actualRoundId) || []
    const reactionCounts = { ...EMPTY_REACTIONS }

    roundReactions.forEach(r => {
      if (reactionCounts.hasOwnProperty(r.reaction_type)) {
        reactionCounts[r.reaction_type]++
      }
    })

    const roundComments = comments.filter(c => c.round_id === actualRoundId) || []
    const myReactions = userReactions.filter(r => r.round_id === actualRoundId).map(r => r.reaction_type) || []

    const partners = partnersData?.data?.[actualRoundId]

    const formattedRound = {
      ...roundData,
      ...(partners ? { partners } : {}),
      reactions: reactionCounts,
      comments: roundComments.map(c => ({
        id: c.id,
        text: c.content || c.comment_text,
        author: c.profiles?.username || c.profiles?.full_name || 'Anonymous',
        author_username: c.profiles?.username || null,
        author_avatar: c.profiles?.avatar_url,
        date: c.created_at,
        user_id: c.user_id
      })),
      userReacted: myReactions || [],
      isFollowing: followStatuses[roundData.user_id] || false
    }

    setRound(formattedRound)
    setIsLoading(false)
  }

  const toggleReaction = async (roundId, reaction) => {
    if (!round) return

    // Save exactly what the user tapped for (the opposite of what the card
    // shows), never "toggle whatever the database holds"
    const shouldHave = !(round.userReacted || []).includes(reaction)
    const showMine = (has) => setRound(current =>
      current && current.id === roundId ? withMyReaction(current, reaction, has) : current
    )

    showMine(shouldHave)

    const { error, superseded, exists } = await roundsService.saveReaction(roundId, reaction, shouldHave)

    if (error) {
      console.error('Failed to save reaction:', error)
      // Put the card back to what the database holds, unless a later tap on
      // this reaction now owns it
      if (!superseded) showMine(exists ?? !shouldHave)
    }
  }

  // A photo or caption added to your own round from the card (RoundCard
  // saves it): merge the changed fields in so the card updates in place
  const updateRound = (roundId, patch) => {
    setRound(current => (current && current.id === roundId ? { ...current, ...patch } : current))
  }

  const addComment = async (roundId, text) => {
    if (!text.trim()) return false

    const { data, error } = await roundsService.saveComment(roundId, text)
    // false tells the card the save failed, so it puts the words back
    if (error || !data) return false

    // Did that comment improve a hole on this week's card? Fire and forget:
    // AppShell shows a small toast if it did. (It never throws, and does
    // nothing until the card has been read this session: the top-bar chip
    // reads it when the app opens.)
    cardService.checkProgress()

    if (!error && data) {
      setRound({
        ...round,
        comments: [...round.comments, {
          id: data.id,
          text: data.content,
          author: data.profiles?.username || data.profiles?.full_name || 'Anonymous',
          author_username: data.profiles?.username || null,
          author_avatar: data.profiles?.avatar_url,
          date: data.created_at,
          user_id: data.user_id
        }]
      })
    }
  }

  const handleFollowChange = (userId, isNowFollowing) => {
    setRound({ ...round, isFollowing: isNowFollowing })
  }

  // AuthScreen opens on the right form and brings the visitor back here.
  // A tap from this visit is (saved again and) sent once they're in.
  // `cta` says which button it was, for the sign-up funnel's landing_cta
  // (utils/signupFunnel.js): join_* under the round, sheet_* in the sheet
  // after a reaction or comment, unavailable_* when the round can't be shown.
  const goToLogin = (mode, cta) => {
    trackEvent('landing_cta', { page: 'round', cta })
    if (lastIntentRef.current) storePendingAction(lastIntentRef.current)
    navigate('/login', { state: { mode, from: location.pathname } })
  }

  // "Not now" (or closing the sheet): they don't want it sent, so it isn't
  // kept for whoever signs in on this browser next. Their words stay in the
  // comment box.
  const closeJoinSheet = () => {
    clearPendingAction()
    setJoinSheet(null)
  }

  // Signed out: a tap on a reaction, or a comment posted, from the card.
  // Remember it for after sign-up and ask them to join.
  const handleGuestAction = (intent) => {
    if (!round || !intent) return
    const action = {
      kind: intent.kind,
      reaction: intent.reaction,
      text: typeof intent.text === 'string' ? intent.text.trim().slice(0, COMMENT_MAX_LENGTH) : undefined,
      roundId: round.id,
      author: round.profiles?.username || null,
    }
    lastIntentRef.current = action
    const saved = storePendingAction(action)
    // Which taps bring people in: the kind and the emoji, never the words
    trackEvent('round_intent_saved', action.kind === 'reaction'
      ? { kind: 'reaction', reaction: action.reaction }
      : { kind: 'comment' })
    setJoinSheet({ action, saved })
  }

  // Loading state
  if (isLoading) {
    return <LoadingCard />
  }

  // Not found / not available
  if (!round) {
    if (isPublicView) {
      // Private, removed, or the public view isn't switched on yet. We can't
      // tell which (on purpose), so point them at logging in.
      return (
        <div className="max-w-4xl mx-auto p-2 sm:p-4">
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden p-8 sm:p-12 text-center">
            <div className="text-5xl mb-4">⛳</div>
            <h2 className="text-xl font-semibold text-gray-800 mb-2">This round isn't available</h2>
            <p className="text-gray-500 mb-6">Log in to see it. It may be private or no longer posted.</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={() => goToLogin('signin', 'unavailable_signin')}
                className="px-6 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => goToLogin('signup', 'unavailable_signup')}
                className="px-6 py-2.5 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50"
              >
                Join Dogleg free
              </button>
            </div>
          </div>
        </div>
      )
    }

    return (
      <div className="max-w-4xl mx-auto p-2 sm:p-4">
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden p-12 text-center">
          <h2 className="text-xl font-semibold mb-2">Round not found</h2>
          <button
            onClick={() => navigate('/')}
            className="text-blue-600 hover:underline"
          >
            Back to Feed
          </button>
        </div>
      </div>
    )
  }

  // Normalize round data for the shared card
  const normalizedRound = {
    ...round,
    total: round.total_score || round.total,
    date: round.played_at || round.date,
    tee: round.tee_data || round.tee,
    holes: round.scores_by_hole || round.holes,
    coursePars: round.course_pars || round.coursePars
  }

  const profile = round.profiles

  if (isPublicView) {
    return (
      <div className="max-w-4xl mx-auto p-2 sm:p-4 space-y-3 sm:space-y-4">
        <RoundCard
          round={normalizedRound}
          author={profile}
          showAuthor
          readOnly
          onGuestAction={handleGuestAction}
          onShare={setShareRound}
        />

        {/* The point of the public page: turn a shared link into a signup */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 sm:p-6 text-center">
          <p className="text-gray-700 font-medium mb-1">
            {profile?.username ? `${profile.username} is on Dogleg` : 'This round was posted on Dogleg'}
          </p>
          <p className="text-gray-500 text-sm mb-4">Track your golf, follow friends and see how your rounds compare.</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              type="button"
              onClick={() => goToLogin('signup', 'join_signup')}
              className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700"
            >
              Join Dogleg to react and comment
            </button>
            <button
              type="button"
              onClick={() => goToLogin('signin', 'join_signin')}
              className="px-6 py-3 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50"
            >
              Log in
            </button>
          </div>
        </div>

        {shareRound && (
          <ShareModal
            round={shareRound}
            username={profile?.username || 'golfer'}
            onClose={() => setShareRound(null)}
          />
        )}

        {joinSheet && (
          <JoinToSendSheet
            action={joinSheet.action}
            saved={joinSheet.saved}
            onJoin={() => goToLogin('signup', 'sheet_signup')}
            onLogIn={() => goToLogin('signin', 'sheet_signin')}
            onClose={closeJoinSheet}
          />
        )}
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto p-2 sm:p-4">
      <RoundCard
        round={normalizedRound}
        author={profile}
        showAuthor
        currentUserId={user?.id}
        headerAction={
          round.user_id !== user?.id ? (
            <FollowButton
              targetUserId={round.user_id}
              targetUsername={profile?.username}
              initialFollowing={round.isFollowing}
              onFollowChange={(newState) => handleFollowChange(round.user_id, newState)}
              size="small"
            />
          ) : null
        }
        onToggleReaction={toggleReaction}
        onAddComment={addComment}
        onShare={setShareRound}
        onRoundUpdated={updateRound}
      />

      {shareRound && (
        <ShareModal
          round={shareRound}
          username={profile?.username || 'golfer'}
          onClose={() => setShareRound(null)}
        />
      )}
    </div>
  )
}

export default SingleRound
