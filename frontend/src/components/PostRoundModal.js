import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ModalShell from './ModalShell'
import ShareModal from './ShareModal'
import DoglegScoreChip, { formatStrokesVsUsual } from './DoglegScoreChip'
import AchievementBadges from './AchievementBadges'
import CaptionEditor from './CaptionEditor'
import PartnerPicker from './PartnerPicker'
import InviteButton from './InviteButton'
import RoundShareHero from './RoundShareHero'
import { postedTooLateToNotify } from './ScoreEntry'
import { useRoundPhotoUpload, AddPhotoTile, PHOTO_STATUS_TEXT } from './RoundPhotoPicker'
import RoundPhoto from './RoundPhoto'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { roundsService } from '../services/roundsService'
import { cardService } from '../services/cardService'
import { isHandicapPageReady } from '../services/handicapService'
import { getDisplayName } from '../utils/courseNameUtils'
import { calculateVsPar, getScoreColor } from '../utils/roundHelpers'
import { formatHandicap } from '../utils/handicap'
import { buildRoundShareUrl } from '../utils/invite'
import { suggestCaptions } from '../utils/captionStarters'
import { trackEvent } from '../utils/track'
import { joinNames } from '../services/claimService'
import { POST_ROUND_PARTNER_LINE, postRoundTeeLine, roundMayCount, rulesOf } from '../utils/weeklyCard'

// The "you just posted a round" screen (replaces the old alert()).
//
// The database works everything out while saving (database/stats_layer.sql):
// the Dogleg Score, strokes vs your usual, achievements, and whether the
// round counts toward the handicap. This shows that off.
//
// The round's picture is the hero (RoundShareHero): it's drawn straight
// away at the top, under the score, with a big Share button (the phone's
// share sheet with the picture and the round's link, no words written for
// the golfer), Save image and Copy link. The bet is that golfers who see
// the picture without a tap send it to the group chat more often than ones
// who have to find a Share button first; judge it by round_share (from
// post_round) per post_round_image { status: 'ready' }. If the picture
// can't be drawn, today's Share button (the Share card, ShareModal) takes
// its place, for the rest of this screen (it isn't drawn again after the
// Share card closes).
//
// It's also the best moment to make the post worth stopping for in the feed:
// a round posted without a photo gets an "Add a photo" tile right under the
// picture (the photo goes on the picture too), and one without a caption
// gets a caption box with ideas built from the result ("Broke 90!", "Back
// nine saved me"). View round and Done wait for a photo that's still
// uploading, and save a caption that was typed but not saved, so nothing the
// golfer added is lost by moving on.
//
// And it's when the rest of the group is easiest to bring in: "Who'd you play
// with?" (PartnerPicker) tags playing partners. Tagged Dogleg golfers are
// told and can log their own score from this round; friends who aren't on
// Dogleg get the round and an invite. Picked partners are saved on the way
// out too. partnersReady is false while CourseSearch is still linking a round
// logged from a tag (that tags the other golfer back), or saving the picks
// from the score form, so the picker reads the round's partners after that.
// pendingPartners (CourseSearch's save of the score form's picks):
// "Saving who you played with…" while it runs, "✓ Saved." once done, and if
// it failed, the picker shows the picks again with "Try again" (until it has
// read the round, which waits for the link to a friend's round to answer,
// "Who you played with isn't saved yet. Waiting for a connection…" shows in
// its place, or "We couldn't save who you played with." if it can't read
// it). Done and View round tapped before that read wait for it (up to 5
// seconds) and then save the picks through the picker; if it still hasn't
// read the round, the screen stays once with "Tap Done again to leave
// without saving who you played with." (so one tap never loses them
// without a word), and that second tap leaves. (Done tapped while the
// picks were still saving does the same when that save fails: it waits
// up to 5 seconds more for the read, then stays, with that line if the
// read still hasn't come.)
// Closing the screen (Escape, a tap outside) at that point loses them.
// Closing it while they're still saving waits up to 5 seconds
// for that save (CLOSE_WAIT_MS), so a quick failure stays on screen with
// "Try again"; after that it closes anyway, as it always did (the save
// carries on in CourseSearch, which gives each try 10 seconds, and a late
// failure is only counted). While it waits, "Saving who you played with…"
// shows under the picture, and the picture can still be shared. Closing it
// while View round or Done waits means going nowhere: the golfer stays on
// Add Round. When the form had names of friends who aren't on Dogleg, and
// their claim links are there (ClaimLinks says so through onClaimState: not
// while claims are switched off, before claim_links.sql is in, or when the
// save failed and wasn't tried again), a line under the picture's buttons
// ("Dave isn't on Dogleg yet: send their link ↓") scrolls down to the
// links, which sit below the score details.
// Under the caption, "Invite friends" shares the golfer's invite link
// (channel postround).
//
// A round logged from a friend's claim link (fromClaim) is often a new
// golfer's first: under the picker they also get "Played earlier this year?
// Add your recent rounds →" (once that page's database side is in).
//
// The weekly card (docs/weekly_card.md) gets one line under the badges:
// "⛳ Tee It Up: par on your weekly card. Add a photo for a birdie." It
// reads the card once when the screen opens, and again after a photo is
// added (a photo makes the hole a birdie). Nothing shows while the card's
// SQL isn't installed, when it's switched off, if the read fails, or when
// this round can't count (private, backdated, a partial round).

const HEADING_ID = 'post-round-title'
const ROUNDS_FOR_AN_INDEX = 3 // the World Handicap System minimum

// The saved rounds row -> the round shape ShareModal and RoundCard use
// (the same mapping MyRounds does)
export function normalizeSavedRound(row) {
  return {
    ...row,
    date: row.played_at,
    total: row.total_score,
    holes: row.scores_by_hole || [],
    coursePars: row.course_pars,
    tee: row.tee_data,
    comment: row.caption,
    photo: row.photo_url,
  }
}

const isSet = (value) => value !== null && value !== undefined

// A hole-by-hole nine is only rated when it's exactly holes 1-9 or 10-18
function isCleanNine(round) {
  const scores = Array.isArray(round.scores_by_hole) ? round.scores_by_hole : null
  if (!scores || !scores.some(isSet)) return true // entered as a nine total
  const front = scores.slice(0, 9).filter(isSet).length
  const back = scores.slice(9, 18).filter(isSet).length
  return (front === 9 && back === 0) || (front === 0 && back === 9)
}

// What this round means for the golfer's handicap, and — when it has no
// Dogleg Score — why, and when one unlocks. Mirrors the rules in
// database/stats_layer.sql. Exported for the unit test.
export function describeRound(round, { hasHandicap = false } = {}) {
  const holes = Number.isInteger(round?.holes_played) ? round.holes_played : null
  const total = Number(round?.total_score)
  const rated = isSet(round?.differential)
  const addHandicapTip = hasHandicap ? '' : ' Add your handicap on your profile to get one right away.'

  let handicap
  if (rated) {
    handicap = holes === 9
      ? { tone: 'good', text: 'Counts toward your handicap (as a nine, paired with an expected score for the other nine).' }
      : { tone: 'good', text: 'Counts toward your handicap.' }
  } else if (holes === 9 && !hasHandicap && total >= 25 && total <= 90 && isCleanNine(round)) {
    // Nines wait for a handicap to pair with (WHS 2024); two nines can pair up
    handicap = { tone: 'pending', text: "Pending: nines join your handicap once you have one. Post another nine and we'll pair them up." }
  } else if (holes === 9) {
    handicap = { tone: 'none', text: "This nine couldn't be rated, so it won't count toward your handicap." }
  } else if (holes === 18) {
    handicap = { tone: 'none', text: "Not rated: 18-hole scores outside 45–160 don't count toward your handicap." }
  } else if (holes) {
    handicap = { tone: 'none', text: `Only complete 9- or 18-hole rounds count toward your handicap (this one has ${holes} holes).` }
  } else {
    handicap = { tone: 'none', text: "We couldn't tell how many holes this was, so it won't count toward your handicap." }
  }

  let scoreNote = null
  if (!isSet(round?.dogleg_score)) {
    if (rated) {
      // Rated, but no baseline yet: this was the first round that counts
      scoreNote = 'Your first rated round sets your baseline. Dogleg Scores — how a round compares with your usual — start with your next one.' + addHandicapTip
    } else if (handicap.tone === 'pending') {
      scoreNote = 'Your Dogleg Score unlocks once this nine counts toward your handicap.' + addHandicapTip
    } else {
      scoreNote = 'Dogleg Scores come with rounds that count toward your handicap.'
    }
  }

  return { handicap, scoreNote }
}

const TONE_CLASSES = {
  good: 'bg-green-50 text-green-800 border-green-200',
  pending: 'bg-amber-50 text-amber-900 border-amber-200',
  none: 'bg-gray-50 text-gray-600 border-gray-200',
}
const TONE_ICONS = { good: '✓', pending: '⏳', none: 'ℹ️' }

const CAPTION_SAVE_ERROR = "We couldn't save your caption. Try again, or tap Done to skip it."

function StrokesVsUsual({ value }) {
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  const sign = n > 0 ? '+' : n < 0 ? '−' : '±'
  const color = n > 0 ? 'text-green-700' : n < 0 ? 'text-orange-600' : 'text-gray-800'
  return (
    <p className="text-sm text-gray-700">
      <span className={`font-bold tabular-nums ${color}`}>{sign}{Math.abs(n).toFixed(1)}</span>{' '}
      strokes vs your usual
      {/* "+" alone could read as "over", golf's usual meaning — so spell it out */}
      <span className="block text-xs text-gray-500">{formatStrokesVsUsual(n)}</span>
    </p>
  )
}

// How long the picture waits for the Dogleg Score before it's drawn anyway
// (it's drawn again when the score arrives)
const PICTURE_WAIT_MS = 2000
// How long Escape / a tap outside waits for the score form's picks to save
// before the screen closes anyway
export const CLOSE_WAIT_MS = 5000

// Done / View round / "Add your recent rounds" waited CLOSE_WAIT_MS for the
// picker to read the round (to save the form's picks that failed) in vain
const UNREAD_PICKS_NOTE = {
  done: 'Tap Done again to leave without saving who you played with.',
  view: 'Tap View round again to leave without saving who you played with.',
  recent: 'Tap it again to leave without saving who you played with.',
}

// "Dave", " dave " -> "dave" (to match the form's names with the links')
const nameKey = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase()

function PostRoundModal({ round: savedRound, onClose, partnersReady = true, fromClaim = false, pendingPartners = null }) {
  const navigate = useNavigate()
  const { user, profile, loadProfile } = useAuth()
  const [round, setRound] = useState(savedRound)
  const [refreshing, setRefreshing] = useState(!isSet(savedRound?.dogleg_score))
  // The picture is drawn once the Dogleg Score is in, or after 2 seconds
  const [pictureWaitOver, setPictureWaitOver] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setPictureWaitOver(true), PICTURE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  // The first picture couldn't be drawn: the Share button stands in for it
  // for the rest of this screen (kept here because the picture's part is
  // unmounted while the Share card is open)
  const [pictureFailed, setPictureFailed] = useState(false)
  // The picker saved a list itself: the score form's picks are dealt with
  const [picksHandled, setPicksHandled] = useState(false)
  // What the picker's claim section shows (ClaimLinks' onClaimState):
  // 'links' with the names that have an open link, else 'legacy' / 'none'
  const [claimState, setClaimState] = useState({ kind: 'none', names: [] })
  // Escape / a tap outside while the form's picks save: closes after
  // CLOSE_WAIT_MS at most
  const closeTimerRef = useRef(null)
  useEffect(() => () => clearTimeout(closeTimerRef.current), [])
  // Escape / a tap outside closed (or is closing) the screen: View round,
  // Done and Share, still waiting for a save, then go nowhere
  const dismissedRef = useRef(false)
  // Gone (Back, or any other way off Add Round) while View round / Done
  // waited: the golfer is somewhere else now, so a late save moves nobody
  const unmountedRef = useRef(false)
  useEffect(() => {
    unmountedRef.current = false
    return () => { unmountedRef.current = true }
  }, [])
  const [ratedRounds, setRatedRounds] = useState(null)
  const [showShare, setShowShare] = useState(false)
  const headingRef = useRef(null)
  const panelRef = useRef(null)
  // PartnerPicker's { needsSave(), save() }
  const partnersRef = useRef(null)
  // Around "Who'd you play with?", for the "send their link" line
  const partnersAreaRef = useRef(null)
  // Whether the picker has read the round (its onReadState): 'loading'
  // (also while it waits for partnersReady), 'ready' or 'hidden'. Until
  // it has, the form's picks whose save failed are on no list at all.
  const [pickerRead, setPickerRead] = useState('loading')
  const pickerReadRef = useRef('loading')
  // leave() calls waiting for that read (whenPickerRead)
  const pickerWaitersRef = useRef([])
  // Done / View round waited for that read in vain: which one ('done',
  // 'view', 'recent'), so it says a second tap leaves without the picks
  // (and that tap doesn't wait again)
  const [unreadPicksNote, setUnreadPicksNote] = useState(null)
  const onPickerRead = (state) => {
    pickerReadRef.current = state
    setPickerRead(state)
    if (state === 'loading') return
    // Read now: the picks are on the list (or can't be), so the next tap
    // goes the usual way
    setUnreadPicksNote(null)
    const waiters = pickerWaitersRef.current
    pickerWaitersRef.current = []
    waiters.forEach((resolve) => resolve(state))
  }
  // The picker's state once it has read the round, or 'loading' after `ms`
  const whenPickerRead = (ms) => {
    if (pickerReadRef.current !== 'loading') return Promise.resolve(pickerReadRef.current)
    return new Promise((resolve) => {
      let timer = null
      const waiter = (state) => {
        clearTimeout(timer)
        resolve(state)
      }
      timer = setTimeout(() => {
        pickerWaitersRef.current = pickerWaitersRef.current.filter((w) => w !== waiter)
        resolve('loading')
      }, ms)
      pickerWaitersRef.current.push(waiter)
    })
  }

  // "Add your recent rounds" for a round logged from a claim link (only
  // once that page is ready in the database)
  const [offerRecentRounds, setOfferRecentRounds] = useState(false)
  useEffect(() => {
    if (!fromClaim) return undefined
    let cancelled = false
    Promise.resolve(isHandicapPageReady()).then((ready) => {
      if (!cancelled && ready === true) setOfferRecentRounds(true)
    }, () => {})
    return () => { cancelled = true }
  }, [fromClaim])

  // This week's card (null until it's read, and whenever it can't be)
  const [weeklyCard, setWeeklyCard] = useState(null)
  // Bumped after a photo is saved, to read the card again
  const [cardReadKey, setCardReadKey] = useState(0)

  // Offered only when the round was posted without them
  const [offerPhoto] = useState(() => !!savedRound?.id && !savedRound.photo_url)
  const [offerCaption] = useState(() => !!savedRound?.id && !String(savedRound.caption || '').trim())
  const photoUpload = useRoundPhotoUpload({
    roundId: savedRound?.id,
    source: 'post_round',
    onSaved: (url) => {
      setRound(prev => (prev ? { ...prev, photo_url: url } : prev))
      setCardReadKey(key => key + 1)
    },
  })

  // The weekly card: once when the screen opens, and again after a photo is
  // saved. (Not remembered for the Feed's progress toast: this is a one-off
  // read.) A failed read keeps the card already on screen.
  useEffect(() => {
    if (!user?.id || !savedRound?.id) return undefined
    let cancelled = false
    Promise.resolve(cardService.getWeeklyCard()).then((reply) => {
      if (cancelled || !reply || reply.error) return
      setWeeklyCard(reply.data || null)
    }, () => {})
    return () => { cancelled = true }
  }, [user?.id, savedRound?.id, cardReadKey])
  const [captionDraft, setCaptionDraft] = useState('')
  const [editingCaption, setEditingCaption] = useState(true)
  const [captionSaving, setCaptionSaving] = useState(false)
  const [captionError, setCaptionError] = useState(null)
  const captionSavingRef = useRef(false)
  // The words whose save just failed: a second tap on Done leaves anyway
  const failedDraftRef = useRef(null)
  // 'view' / 'done' / 'recent' while that button waits for the photo or the
  // caption, 'share' while the Share card waits for the picker, 'close'
  // while Escape / a tap outside waits for the form's picks
  const [leaving, setLeaving] = useState(null)

  // Once, when the modal opens: catch up with what the database did after
  // the save — a new handicap index, and (for nines) scores that posting
  // this round may have unlocked.
  useEffect(() => {
    let cancelled = false

    const refresh = async () => {
      const tasks = []

      if (user?.id) {
        tasks.push(Promise.resolve(loadProfile(user.id)).catch(() => {}))

        tasks.push((async () => {
          try {
            const { count } = await supabase
              .from('rounds')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', user.id)
              .not('differential', 'is', null)
              .or('is_deleted.is.null,is_deleted.eq.false')
            if (!cancelled && Number.isInteger(count)) setRatedRounds(count)
          } catch {
            // Only used for the "N more rounds" hint
          }
        })())
      }

      if (savedRound?.id && !isSet(savedRound.dogleg_score)) {
        tasks.push((async () => {
          try {
            const { data } = await supabase
              .from('rounds')
              .select('differential, dogleg_score, strokes_vs_usual, short_code')
              .eq('id', savedRound.id)
              .maybeSingle()
            if (!cancelled && data) {
              setRound(prev => ({
                ...prev,
                differential: data.differential,
                dogleg_score: data.dogleg_score,
                strokes_vs_usual: data.strokes_vs_usual,
                short_code: prev.short_code || data.short_code,
              }))
            }
          } catch {
            // Keep what the save returned
          }
        })())
      }

      await Promise.all(tasks)
      if (!cancelled) setRefreshing(false)
    }

    refresh()
    return () => { cancelled = true }
    // Run once per opened modal: loadProfile changes on every AuthContext
    // render and would otherwise loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedRound?.id, user?.id])

  // Accessibility: name the dialog, move focus into it, and give focus back
  // when it closes
  useEffect(() => {
    if (showShare) return undefined
    const previouslyFocused = document.activeElement
    const heading = headingRef.current
    heading?.closest('[role="dialog"]')?.setAttribute('aria-labelledby', HEADING_ID)
    heading?.focus()
    return () => {
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus?.()
    }
  }, [showShare])

  // Keep Tab / Shift+Tab inside the dialog
  const trapFocus = (event) => {
    if (event.key !== 'Tab' || !panelRef.current) return
    // Keys from a dialog opened on top (it's portaled elsewhere) are its own
    if (!panelRef.current.contains(event.target)) return
    const focusable = panelRef.current.querySelectorAll(
      'button:not([disabled]), a[href], textarea:not([disabled])'
    )
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  // A caption typed into the box but not saved yet
  const savedCaption = String(round?.caption || '').trim()
  const draftCaption = captionDraft.trim()
  const hasUnsavedCaption = offerCaption && editingCaption && draftCaption !== '' && draftCaption !== savedCaption

  // Writes the caption box to the round. Resolves true when saved.
  const saveCaption = async () => {
    if (captionSavingRef.current || !round?.id) return false
    captionSavingRef.current = true
    setCaptionSaving(true)
    setCaptionError(null)
    const draft = captionDraft
    let result
    try {
      result = await roundsService.updateRoundCaption(round.id, draft)
    } catch (error) {
      result = { data: null, error }
    }
    captionSavingRef.current = false
    setCaptionSaving(false)
    if (result?.error || !result?.data) {
      console.error('Could not save the caption:', result?.error)
      failedDraftRef.current = draft
      setCaptionError(CAPTION_SAVE_ERROR)
      return false
    }
    const saved = result.data.caption ?? draft.trim()
    failedDraftRef.current = null
    // Whether a caption idea was used as-is (our own fixed words, never the
    // golfer's text)
    trackEvent('round_caption_saved', { source: 'post_round', starter: suggestCaptions(round).includes(saved) })
    setRound(prev => (prev ? { ...prev, caption: saved } : prev))
    // Cleared it: show the empty box again rather than an empty caption
    setEditingCaption(saved === '')
    return true
  }

  // The score form's picks failed to save and the picker hasn't read the
  // round yet (a slow read, or the link to the friend's round hasn't
  // answered), so they're on no list: wait for the read (CLOSE_WAIT_MS at
  // most), then save them through the picker like any change waiting.
  // Resolves true (saved, or nothing to save), false (stay: the save
  // failed, the picker says why; or the round couldn't be read, which the
  // screen says) or 'unread' (still not read).
  const savePicksOnceRead = async () => {
    const state = await whenPickerRead(CLOSE_WAIT_MS)
    if (state === 'loading') return 'unread'
    if (state !== 'ready') return false
    if (dismissedRef.current) return true
    const picker = partnersRef.current
    if (!picker?.needsSave()) return true
    return picker.save()
  }
  // The running save that Done / View round waited for has answered
  // (`saved`). If it failed, the screen stays so the picker can show the
  // picks with "Try again"; that needs the round read, so wait for that
  // too (CLOSE_WAIT_MS at most): 'unread' if it still hasn't come.
  const picksSettled = async (saved) => {
    if (saved !== false || pickerReadRef.current !== 'loading') return saved
    const state = await whenPickerRead(CLOSE_WAIT_MS)
    return state === 'loading' ? 'unread' : false
  }

  // View round / Done: first let a photo upload finish and save a typed
  // caption and picked playing partners, so the next page shows them. If
  // any fails, stay so the golfer sees why; tapping again then leaves
  // without retrying. Closed meanwhile (Escape, a tap outside): go nowhere,
  // so a golfer already typing their next round isn't taken away.
  const leave = async (path, which) => {
    if (leaving) return
    dismissedRef.current = false
    const waitForPhoto = photoUpload.busy
    const saveDraft = hasUnsavedCaption && failedDraftRef.current !== captionDraft
    const savePartners = partnersRef.current?.needsSave() === true
    // The score form's picks, still being saved (CourseSearch)
    const picksSaving = pendingPartners?.status === 'saving' && pendingPartners.done
    // ...or failed, and not on the picker's list yet (one tap would lose
    // them without a word). Not on the tap after "Tap Done again to leave
    // without them".
    const picksUnread = !picksSaving && pendingPartners?.status === 'failed' && !picksHandled
      && pickerReadRef.current === 'loading' && !unreadPicksNote
    if (waitForPhoto || saveDraft || savePartners || picksSaving || picksUnread) {
      setLeaving(which)
      const [photoResult, captionResult, partnersResult, picksResult] = await Promise.all([
        photoUpload.whenIdle(),
        saveDraft ? saveCaption() : Promise.resolve(true),
        savePartners ? partnersRef.current.save() : Promise.resolve(true),
        picksSaving ? Promise.resolve(pendingPartners.done).catch(() => false).then(picksSettled)
          : picksUnread ? savePicksOnceRead() : Promise.resolve(true),
      ])
      if (dismissedRef.current || unmountedRef.current) return
      setLeaving(null)
      // Still not read: stay once, saying a second tap leaves without them
      // (the note goes once the picker has them)
      if (picksResult === 'unread') {
        setUnreadPicksNote(which)
        return
      }
      // A failed picks save stays, so the picker can show them with "Try
      // again" (until it has read the round, "isn't saved yet" says why)
      if (photoResult === false || captionResult === false || partnersResult === false || picksResult === false) return
    }
    navigate(path)
  }

  // The share card replaces this screen (and the picker with it), so picked
  // partners are saved first. If that fails, stay: the picker says why, and
  // a second tap opens the card anyway.
  const openShare = async () => {
    if (leaving) return
    dismissedRef.current = false
    if (partnersRef.current?.needsSave()) {
      setLeaving('share')
      const saved = await partnersRef.current.save()
      if (dismissedRef.current || unmountedRef.current) return
      setLeaving(null)
      if (!saved) return
    }
    setShowShare(true)
  }

  // Escape / backdrop. Ignored while the Dogleg Score explainer is open on
  // top: Escape there should close only the explainer.
  const handleDismiss = () => {
    if (document.querySelectorAll('[role="dialog"]').length > 1) return
    // Already closing (waiting for the form's picks, below)
    if (leaving === 'close') return
    // (View round, Done or Share, if still waiting, then stay put)
    dismissedRef.current = true
    // Closing with a caption typed but not saved: save it on the way out
    // (nothing waits for it; the round is posted either way)
    if (hasUnsavedCaption && !captionSavingRef.current && round?.id) {
      roundsService.updateRoundCaption(round.id, captionDraft)
    }
    // The same for picked playing partners, but not a name still in the name
    // box: closing this way is how golfers cancel, so "Dav" isn't saved
    if (partnersRef.current?.needsSave({ draft: false })) partnersRef.current.save({ draft: false })
    // The score form's picks are still being saved: close once that's done,
    // or after CLOSE_WAIT_MS at most. If it fails before then, stay: the
    // picker shows them with "Try again" (closing first would lose them
    // without a word). A save still running then carries on in CourseSearch.
    const picksSaving = pendingPartners?.status === 'saving' && pendingPartners.done
    if (picksSaving) {
      setLeaving('close')
      let settled = false
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = setTimeout(() => {
        if (settled) return
        settled = true
        setLeaving(null)
        onClose()
      }, CLOSE_WAIT_MS)
      Promise.resolve(pendingPartners.done).catch(() => false).then((saved) => {
        if (settled) return
        settled = true
        clearTimeout(closeTimerRef.current)
        setLeaving(null)
        if (saved !== false) onClose()
      })
      return
    }
    onClose()
  }

  // "Dave isn't on Dogleg yet: send their link ↓": to the claim links, or
  // to the picker while it's still getting ready
  const showPartnerLinks = () => {
    const area = partnersAreaRef.current
    if (!area) return
    const target = area.querySelector('[data-claim-links]') || area
    target.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  // The same object until the round changes, so the Share card (opened
  // from the fallback button) doesn't start its picture again on a re-render
  const shareRound = useMemo(() => (round ? normalizeSavedRound(round) : null), [round])

  if (!round) return null

  const username = profile?.username || 'golfer'

  if (showShare) {
    // Shown instead of (not on top of) the payoff, so Escape closes just this
    return (
      <ShareModal
        round={shareRound}
        username={username}
        onClose={() => setShowShare(false)}
      />
    )
  }

  const hasHandicap = isSet(profile?.handicap_index) || isSet(profile?.handicap)
  const { handicap, scoreNote } = describeRound(round, { hasHandicap })
  // Vs par only when the par is trustworthy (a nine without a par card
  // would be compared with half of the course par, which can be wrong)
  const vsPar = round.holes_played === 18 || Array.isArray(round.course_pars)
    ? calculateVsPar(shareRound)
    : null
  const courseLabel = getDisplayName(round)
  const roundPath = `/rounds/${encodeURIComponent(round.short_code || round.id)}`
  // The round's link for the picture's Share and Copy link: the same as the
  // Share card's (?via=<you>&ch=share, so a friend who joins from it follows
  // the golfer and the sign-up counts as theirs)
  const shareUrl = buildRoundShareUrl(shareRound, { via: profile?.username, channel: 'share' })
    || `https://www.dogleg.io/rounds/${round.short_code || round.id}`
  // "⛳ Tee It Up: par on your weekly card. ..." (null when it can't count)
  const teeLine = weeklyCard ? postRoundTeeLine(weeklyCard, round) : null
  // The Playing Partners line, only for a round that can count: a link
  // needs both rounds to count, so a backdated or partial round can't score
  // it for anyone
  const partnerNote = weeklyCard && roundMayCount(round, new Date(), rulesOf(weeklyCard).posted_within_days)
    ? POST_ROUND_PARTNER_LINE
    : null
  // The score form's picks: still saving, failed (the picker shows them
  // again), or saved (the picker says so)
  const picksStatus = picksHandled ? null : pendingPartners?.status || null
  // Names typed in the form for friends who aren't on Dogleg, once they're
  // saved and their claim links are on the screen (further down). Never
  // when there are no links to send: a private round, one entered more
  // than a week after it was played, claims switched off or not installed
  // (the old "Send Jake this round" buttons share written words, so they
  // aren't pointed at), a failed save not tried again, or a name taken off
  // since.
  const namesCanClaim = !round.is_private
    && !postedTooLateToNotify(String(round.played_at || '').slice(0, 10))
  const openLinkNames = new Set(claimState.kind === 'links' ? claimState.names.map(nameKey) : [])
  // (saved by the form, or by the picker's "Try again" after it failed)
  const picksSaved = pendingPartners?.status === 'saved'
    || (pendingPartners?.status === 'failed' && picksHandled)
  const pickedNames = namesCanClaim && picksSaved && openLinkNames.size > 0
    && Array.isArray(pendingPartners.picks)
    ? pendingPartners.picks
      .filter((p) => p && !p.partner_id && p.partner_name && openLinkNames.has(nameKey(p.partner_name)))
      .map((p) => p.partner_name)
    : []
  const namesLine = pickedNames.length === 0 ? null
    : pickedNames.length === 1 ? `${pickedNames[0]} isn't on Dogleg yet: send their link`
      : pickedNames.length <= 3 ? `${joinNames(pickedNames)} aren't on Dogleg yet: send their links`
        : `${pickedNames.length} friends aren't on Dogleg yet: send their links`

  let indexLine = null
  if (isSet(profile?.handicap_index)) {
    indexLine = `Your handicap index: ${formatHandicap(profile.handicap_index)}`
  } else if (ratedRounds !== null && ratedRounds < ROUNDS_FOR_AN_INDEX) {
    const more = ROUNDS_FOR_AN_INDEX - ratedRounds
    indexLine = `${more} more rated ${more === 1 ? 'round' : 'rounds'} until your handicap index.`
  }

  return (
    <ModalShell onClose={handleDismiss} maxWidth="max-w-md">
      <div ref={panelRef} onKeyDown={trapFocus} className="px-5 pt-5 pb-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-green-700">Round posted</p>
        <h2
          id={HEADING_ID}
          ref={headingRef}
          tabIndex={-1}
          className="mt-1 text-2xl font-bold text-gray-900 focus:outline-none"
        >
          You shot {round.total_score}
          {vsPar && <span className={`ml-2 text-xl ${getScoreColor(vsPar)}`}>({vsPar})</span>}
        </h2>
        <p className="text-sm text-gray-600 mt-0.5">
          {courseLabel}
          {round.holes_played === 9 && ' · 9 holes'}
        </p>

        {/* The Dogleg Score — the payoff (tap it for the explainer) */}
        {isSet(round.dogleg_score) ? (
          <div className="mt-2 flex justify-center">
            <DoglegScoreChip score={round.dogleg_score} strokesVsUsual={round.strokes_vs_usual} size="lg" />
          </div>
        ) : refreshing && (
          <p className="mt-2 text-sm text-gray-500 animate-pulse">Working out your Dogleg Score…</p>
        )}

        {/* The round's picture, straight away, with Share / Save image /
            Copy link (or today's Share button if it can't be drawn) */}
        <RoundShareHero
          className="mt-3"
          round={shareRound}
          username={username}
          shareUrl={shareUrl}
          ready={!refreshing || pictureWaitOver}
          photoStatus={photoUpload.status}
          onFallbackShare={openShare}
          fallbackBusy={leaving === 'share'}
          // Waiting to close: the picture can still be shared
          disabled={!!leaving && leaving !== 'close'}
          fallbackDisabled={!!leaving}
          alreadyFailed={pictureFailed}
          onFailed={() => setPictureFailed(true)}
        />

        {/* Escape / a tap outside while the form's picks save: said here,
            where the golfer is looking (the screen closes in 5 s at most) */}
        {leaving === 'close' && (
          <p role="status" className="mt-2 text-sm text-gray-500 animate-pulse">Saving who you played with…</p>
        )}

        {/* Names from the form: their claim links are further down */}
        {namesLine && (
          <button
            type="button"
            onClick={showPartnerLinks}
            className="mt-2 w-full min-h-[44px] px-2 text-sm font-medium text-green-700 hover:text-green-800 hover:underline"
          >
            {namesLine} <span aria-hidden="true">↓</span>
          </button>
        )}

        {/* Posted without a photo: add one now (it goes on the picture too,
            when there is one) */}
        {offerPhoto && <input {...photoUpload.inputProps} />}
        {offerPhoto && (round.photo_url ? (
          <div className="mt-3 text-left">
            {/* No picture to show it on: the photo itself, as before */}
            {pictureFailed && (
              <RoundPhoto src={round.photo_url} fixedHeight className="h-40 mb-1">
                {photoUpload.busy && (
                  <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-sm font-medium">
                    {PHOTO_STATUS_TEXT[photoUpload.status]}
                  </div>
                )}
              </RoundPhoto>
            )}
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-green-700">✓ Photo added</p>
              <button
                type="button"
                onClick={photoUpload.openPicker}
                disabled={photoUpload.busy}
                className="px-2 py-1 -mr-2 text-xs font-medium text-gray-600 hover:text-gray-900 disabled:opacity-50"
              >
                Change photo
              </button>
            </div>
            {photoUpload.error && <p className="text-xs text-red-600 mt-1" role="alert">{photoUpload.error}</p>}
          </div>
        ) : (
          <div className="mt-3 text-left">
            <AddPhotoTile
              onPick={photoUpload.openPicker}
              status={photoUpload.status}
              error={photoUpload.error}
              title="📸 Add a photo"
              hint={pictureFailed ? 'Show your friends the course' : 'It goes on your picture too'}
            />
          </div>
        ))}

        <div className="mt-5 pt-5 border-t border-gray-100">
          {/* How the round compares with the golfer's usual, or why there's
              no Dogleg Score yet */}
          {isSet(round.dogleg_score) ? (
            <StrokesVsUsual value={round.strokes_vs_usual} />
          ) : !refreshing && (
            <p className="text-sm text-gray-600 bg-gray-50 rounded-lg px-4 py-3">
              <span aria-hidden="true">🐶 </span>{scoreNote}
            </p>
          )}

          {/* Badges stamped on this round (PRs, milestones) */}
          {Array.isArray(round.achievements) && round.achievements.length > 0 && (
            <div className="mt-4 flex justify-center">
              <AchievementBadges achievements={round.achievements} />
            </div>
          )}

          {/* The weekly card's Tee It Up hole, once the card has been read */}
          {teeLine && <p className="mt-3 text-sm font-medium text-green-800">{teeLine}</p>}

          {/* Handicap */}
          {!refreshing && (
            <div className={`mt-4 rounded-lg border px-3 py-2 text-sm text-left ${TONE_CLASSES[handicap.tone]}`}>
              <span aria-hidden="true" className="mr-1">{TONE_ICONS[handicap.tone]}</span>
              {handicap.text}
              {indexLine && <span className="block mt-1 font-semibold">{indexLine}</span>}
            </div>
          )}

          <div ref={partnersAreaRef} className="scroll-mt-4">
            {/* The score form's picks, still being saved (the picker shows
                once they are) */}
            {picksStatus === 'saving' && leaving !== 'close' && (
              <p role="status" className="mt-5 text-sm text-gray-500 text-left animate-pulse">Saving who you played with…</p>
            )}
            {/* They couldn't be saved, and the picker hasn't read the round
                yet (the link to the friend's round hasn't answered, or the
                read is slow): it shows them with "Try again" once it has */}
            {picksStatus === 'failed' && pickerRead === 'loading' && (
              <p role="status" className="mt-5 text-sm text-gray-500 text-left">Who you played with isn't saved yet. Waiting for a connection…</p>
            )}
            {/* ...and it couldn't read it: they're lost, so say so */}
            {picksStatus === 'failed' && pickerRead === 'hidden' && (
              <p role="alert" className="mt-5 text-sm text-red-600 text-left">We couldn't save who you played with.</p>
            )}

            {/* Who'd you play with? (nothing shows until the database has it) */}
            {/* The note is the weekly card's Playing Partners hole, under the
                picker's heading (only when this round can count) */}
            <PartnerPicker
              ref={partnersRef}
              round={round}
              ready={partnersReady}
              className="mt-5"
              note={partnerNote}
              retryPicks={picksStatus === 'failed' ? pendingPartners.picks : null}
              retryError={picksStatus === 'failed' ? pendingPartners.error : null}
              announceSaved={picksStatus === 'saved'}
              onSaved={() => setPicksHandled(true)}
              onClaimState={(kind, names) => setClaimState({ kind, names })}
              onReadState={onPickerRead}
            />
          </div>

          {/* Logged from a friend's claim link: the rest of this year's
              rounds next (keeps a typed caption and an uploading photo) */}
          {offerRecentRounds && (
            <div className="mt-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2">
              <button
                type="button"
                onClick={() => leave('/recent-rounds', 'recent')}
                disabled={!!leaving}
                className="w-full min-h-[44px] text-sm font-medium text-green-800 hover:underline disabled:opacity-60"
              >
                {leaving === 'recent' ? 'Saving…' : 'Played earlier this year? Add your recent rounds →'}
              </button>
              {unreadPicksNote === 'recent' && (
                <p role="alert" className="mt-1 text-sm text-amber-900">{UNREAD_PICKS_NOTE.recent}</p>
              )}
            </div>
          )}

          {/* Make it a post worth stopping for: a caption */}
          {offerCaption && (
            <div className="mt-5 text-left">
              {editingCaption ? (
                <div>
                  <p className="text-sm font-semibold text-gray-800 mb-1">Add a caption</p>
                  <CaptionEditor
                    value={captionDraft}
                    onChange={setCaptionDraft}
                    onSave={saveCaption}
                    saving={captionSaving}
                    error={captionError}
                    canSave={draftCaption !== savedCaption}
                    starters={suggestCaptions(round)}
                  />
                </div>
              ) : (
                <div className="bg-amber-50 border-l-4 border-amber-300 p-3 rounded flex items-start justify-between gap-2">
                  <p className="text-sm min-w-0 break-words">💬 {round.caption}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setCaptionDraft(round.caption || '')
                      setCaptionError(null)
                      setEditingCaption(true)
                    }}
                    className="shrink-0 px-2 py-0.5 -mr-1 text-xs font-medium text-gray-600 hover:text-gray-900"
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="mt-6 space-y-2">
            {/* Bring the rest of the group onto Dogleg (nothing shows until
                the golfer has a username). Above View round / Done, so it is
                seen on the way to Done. */}
            <InviteButton
              variant="secondary"
              channel="postround"
              onShared={() => trackEvent('invite_share', { from: 'postround' })}
            />
            {/* Done / View round waited for the picker to read the round in
                vain: said where the golfer just tapped */}
            {(unreadPicksNote === 'done' || unreadPicksNote === 'view') && (
              <p role="alert" className="text-sm text-amber-900">{UNREAD_PICKS_NOTE[unreadPicksNote]}</p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => leave(roundPath, 'view')}
                disabled={!!leaving}
                className="flex-1 py-3 rounded-lg border border-gray-300 text-gray-800 font-semibold hover:bg-gray-50 disabled:opacity-60"
              >
                {leaving === 'view' ? 'Saving…' : 'View round'}
              </button>
              <button
                type="button"
                onClick={() => leave('/my-rounds', 'done')}
                disabled={!!leaving}
                className="flex-1 py-3 rounded-lg bg-gray-900 hover:bg-gray-800 text-white font-semibold disabled:opacity-60"
              >
                {leaving === 'done' || leaving === 'close' ? 'Saving…' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  )
}

export default PostRoundModal
