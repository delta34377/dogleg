import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ModalShell from './ModalShell'
import ShareModal from './ShareModal'
import DoglegScoreChip, { formatStrokesVsUsual } from './DoglegScoreChip'
import AchievementBadges from './AchievementBadges'
import CaptionEditor from './CaptionEditor'
import PartnerPicker from './PartnerPicker'
import InviteButton from './InviteButton'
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
import { suggestCaptions } from '../utils/captionStarters'
import { trackEvent } from '../utils/track'
import { POST_ROUND_PARTNER_LINE, postRoundTeeLine, roundMayCount, rulesOf } from '../utils/weeklyCard'

// The "you just posted a round" screen (replaces the old alert()).
//
// The database works everything out while saving (database/stats_layer.sql):
// the Dogleg Score, strokes vs your usual, achievements, and whether the
// round counts toward the handicap. This shows that off, with Share, View
// round and Done buttons.
//
// It's also the best moment to make the post worth stopping for in the feed:
// a round posted without a photo gets a big "Add a photo" tile, and one
// without a caption gets a caption box with ideas built from the result
// ("Broke 90!", "Back nine saved me"). View round and Done wait for a photo
// that's still uploading, and save a caption that was typed but not saved,
// so nothing the golfer added is lost by moving on.
//
// And it's when the rest of the group is easiest to bring in: "Who'd you play
// with?" (PartnerPicker) tags playing partners. Tagged Dogleg golfers are
// told and can log their own score from this round; friends who aren't on
// Dogleg get the round and an invite. Picked partners are saved on the way
// out too. partnersReady is false while CourseSearch is still linking a round
// logged from a tag (that tags the other golfer back), so the picker reads
// the round's partners after that. Under Share, "Invite friends" shares
// the golfer's invite link (channel postround).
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

function PostRoundModal({ round: savedRound, onClose, partnersReady = true, fromClaim = false }) {
  const navigate = useNavigate()
  const { user, profile, loadProfile } = useAuth()
  const [round, setRound] = useState(savedRound)
  const [refreshing, setRefreshing] = useState(!isSet(savedRound?.dogleg_score))
  const [ratedRounds, setRatedRounds] = useState(null)
  const [showShare, setShowShare] = useState(false)
  const headingRef = useRef(null)
  const panelRef = useRef(null)
  // PartnerPicker's { needsSave(), save() }
  const partnersRef = useRef(null)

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
  // 'view' / 'done' while that button waits for the photo or the caption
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

  // View round / Done: first let a photo upload finish and save a typed
  // caption and picked playing partners, so the next page shows them. If
  // any fails, stay so the golfer sees why; tapping again then leaves
  // without retrying.
  const leave = async (path, which) => {
    if (leaving) return
    const waitForPhoto = photoUpload.busy
    const saveDraft = hasUnsavedCaption && failedDraftRef.current !== captionDraft
    const savePartners = partnersRef.current?.needsSave() === true
    if (waitForPhoto || saveDraft || savePartners) {
      setLeaving(which)
      const [photoResult, captionResult, partnersResult] = await Promise.all([
        photoUpload.whenIdle(),
        saveDraft ? saveCaption() : Promise.resolve(true),
        savePartners ? partnersRef.current.save() : Promise.resolve(true),
      ])
      setLeaving(null)
      if (photoResult === false || captionResult === false || partnersResult === false) return
    }
    navigate(path)
  }

  // The share card replaces this screen (and the picker with it), so picked
  // partners are saved first. If that fails, stay: the picker says why, and
  // a second tap opens the card anyway.
  const openShare = async () => {
    if (leaving) return
    if (partnersRef.current?.needsSave()) {
      setLeaving('share')
      const saved = await partnersRef.current.save()
      setLeaving(null)
      if (!saved) return
    }
    setShowShare(true)
  }

  // Escape / backdrop. Ignored while the Dogleg Score explainer is open on
  // top: Escape there should close only the explainer.
  const handleDismiss = () => {
    if (document.querySelectorAll('[role="dialog"]').length > 1) return
    // Closing with a caption typed but not saved: save it on the way out
    // (nothing waits for it; the round is posted either way)
    if (hasUnsavedCaption && !captionSavingRef.current && round?.id) {
      roundsService.updateRoundCaption(round.id, captionDraft)
    }
    // The same for picked playing partners
    if (partnersRef.current?.needsSave()) partnersRef.current.save()
    onClose()
  }

  if (!round) return null

  const shareRound = normalizeSavedRound(round)

  if (showShare) {
    // Shown instead of (not on top of) the payoff, so Escape closes just this
    return (
      <ShareModal
        round={shareRound}
        username={profile?.username || 'golfer'}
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
  // "⛳ Tee It Up: par on your weekly card. ..." (null when it can't count)
  const teeLine = weeklyCard ? postRoundTeeLine(weeklyCard, round) : null
  // The Playing Partners line, only for a round that can count: a link
  // needs both rounds to count, so a backdated or partial round can't score
  // it for anyone
  const partnerNote = weeklyCard && roundMayCount(round, new Date(), rulesOf(weeklyCard).posted_within_days)
    ? POST_ROUND_PARTNER_LINE
    : null

  let indexLine = null
  if (isSet(profile?.handicap_index)) {
    indexLine = `Your handicap index: ${formatHandicap(profile.handicap_index)}`
  } else if (ratedRounds !== null && ratedRounds < ROUNDS_FOR_AN_INDEX) {
    const more = ROUNDS_FOR_AN_INDEX - ratedRounds
    indexLine = `${more} more rated ${more === 1 ? 'round' : 'rounds'} until your handicap index.`
  }

  return (
    <ModalShell onClose={handleDismiss} maxWidth="max-w-md">
      <div ref={panelRef} onKeyDown={trapFocus} className="p-6 text-center">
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

        {/* The Dogleg Score — the payoff */}
        <div className="mt-5 min-h-[4.5rem] flex flex-col items-center justify-center gap-3">
          {isSet(round.dogleg_score) ? (
            <>
              {/* Scaled up: this is the big moment (tap it for the explainer) */}
              <div className="scale-125 my-1">
                <DoglegScoreChip score={round.dogleg_score} strokesVsUsual={round.strokes_vs_usual} size="lg" />
              </div>
              <StrokesVsUsual value={round.strokes_vs_usual} />
            </>
          ) : refreshing ? (
            <p className="text-sm text-gray-500 animate-pulse">Working out your Dogleg Score…</p>
          ) : (
            <p className="text-sm text-gray-600 bg-gray-50 rounded-lg px-4 py-3">
              <span aria-hidden="true">🐶 </span>{scoreNote}
            </p>
          )}
        </div>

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

        {/* Who'd you play with? (nothing shows until the database has it) */}
        {/* The note is the weekly card's Playing Partners hole, under the
            picker's heading (only when this round can count) */}
        <PartnerPicker
          ref={partnersRef}
          round={round}
          ready={partnersReady}
          className="mt-5"
          note={partnerNote}
        />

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
          </div>
        )}

        {/* Make it a post worth stopping for: a photo and a caption */}
        {offerPhoto && <input {...photoUpload.inputProps} />}
        {(offerPhoto || offerCaption) && (
          <div className="mt-5 space-y-4 text-left">
            {offerPhoto && (round.photo_url ? (
              <div>
                <RoundPhoto src={round.photo_url} fixedHeight className="h-40">
                  {photoUpload.busy && (
                    <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-sm font-medium">
                      {PHOTO_STATUS_TEXT[photoUpload.status]}
                    </div>
                  )}
                </RoundPhoto>
                <div className="flex items-center justify-between gap-2 mt-1">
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
              <AddPhotoTile
                tall
                onPick={photoUpload.openPicker}
                status={photoUpload.status}
                error={photoUpload.error}
                title="📸 Add a photo"
                hint="Show your friends the course"
              />
            ))}

            {offerCaption && (editingCaption ? (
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
            ))}
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 space-y-2">
          <button
            type="button"
            onClick={openShare}
            disabled={!!leaving}
            className="w-full py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-60"
          >
            {leaving === 'share' ? 'Saving…' : 'Share'}
          </button>
          {/* Bring the rest of the group onto Dogleg (nothing shows until
              the golfer has a username). Above View round / Done, so it is
              seen on the way to Done. */}
          <InviteButton
            variant="secondary"
            channel="postround"
            onShared={() => trackEvent('invite_share', { from: 'postround' })}
          />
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
              {leaving === 'done' ? 'Saving…' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  )
}

export default PostRoundModal
