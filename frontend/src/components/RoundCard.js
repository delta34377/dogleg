import { Fragment, useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getInitials } from '../utils/avatarUtils'
import {
  suggestStarters, commentPlaceholder, splitMentions, withReplyMention, isValidUsername,
  COMMENT_MAX_LENGTH,
} from '../utils/commentStarters'
import { trackEvent } from '../utils/track'
import { getDisplayName } from '../utils/courseNameUtils'
import {
  calculateVsPar, getScoreColor, formatTeeDetails, formatDate, formatTimeAgo,
} from '../utils/roundHelpers'
import { parseLocalDate } from '../utils/dateFormat'
import { suggestCaptions } from '../utils/captionStarters'
import { roundsService } from '../services/roundsService'
import DoglegScoreChip from './DoglegScoreChip'
import Scorecard from './Scorecard'
import ScoreBreakdown from './ScoreBreakdown'
import AchievementBadges from './AchievementBadges'
import CardRing from './CardRing'
import { partnersService } from '../services/partnersService'
import CaptionEditor from './CaptionEditor'
import { useRoundPhotoUpload, AddPhotoTile, PHOTO_STATUS_TEXT } from './RoundPhotoPicker'

// The one round card. Feed, MyRounds, SingleRound, and UserProfile used to
// each carry a hand-copied version of this markup ("EXACT SAME AS X"); they
// now all render this component and only own their data fetching.
//
// Expects a normalized round: { id, course_id, city, state, total, date, tee,
// holes, coursePars, front9, back9, par, dogleg_score, strokes_vs_usual,
// achievements, reactions, comments, userReacted, user_id } plus
// comment/caption and photo/photo_url tolerated in either spelling.
//
// readOnly: the public view of a shared round for signed-out visitors. It
// shows the reaction counts and comments but no buttons to react, comment or
// delete, and no links into pages that need an account.
//
// onGuestAction (only with readOnly): the public view also gets the reaction
// bar and the comment box, but nothing is saved. A tap hands the page
// { kind: 'reaction', reaction } or { kind: 'comment', text } instead, and
// SingleRound remembers it and asks the visitor to join (utils/pendingAction.js).
// The typed words stay in the box in case they close that sheet.
//
// onRoundUpdated(roundId, patch): pages that pass it let the golfer add a
// photo or caption to their OWN rounds after posting (the 3-dot menu, and a
// dashed "add a photo" tile on recent rounds without one). The card saves
// it, then hands the page the changed fields, in both spellings
// ({ photo_url, photo } or { caption, comment }), to merge into its copy of
// the round so the card updates in place.
//
// round.partners (optional, from partnersService.getRoundPartners; the list
// pages load them in one batch): who the golfer played with, shown as
// "👥 with @mike 88, @jen and Jake" under the course name. A golfer tagged on
// someone else's round who hasn't logged their own score yet also gets
// "Log your score from this round", which opens Add Round filled in from it.

// A photo-less round of yours from the last two weeks gets the dashed tile.
// After that the moment (and the camera roll) has moved on, so older rounds
// stay tidy; the menu still has "Add photo".
export const PHOTO_PROMPT_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000

// Played within the last PHOTO_PROMPT_DAYS calendar days (or tomorrow, which
// the score limits allow). Exported for the tests.
export function isRecentRound(dateValue, now = new Date()) {
  const played = parseLocalDate(dateValue)
  if (!played || isNaN(played)) return false
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
  // Math.round: a day with a clock change is 23 or 25 hours long
  const daysAgo = Math.round((startOfDay(now) - startOfDay(played)) / DAY_MS)
  return daysAgo >= -1 && daysAgo <= PHOTO_PROMPT_DAYS
}

// Rounds whose tile the golfer waved away with "Not now", kept in this
// browser only (a convenience, so losing it just brings the tile back)
const HIDDEN_PHOTO_TILES_KEY = 'dogleg_photo_tile_hidden'
const HIDDEN_PHOTO_TILES_MAX = 50

function readHiddenPhotoTiles() {
  try {
    const list = JSON.parse(window.localStorage.getItem(HIDDEN_PHOTO_TILES_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function rememberHiddenPhotoTile(roundId) {
  try {
    const list = readHiddenPhotoTiles().filter(id => id !== roundId)
    list.push(roundId)
    window.localStorage.setItem(HIDDEN_PHOTO_TILES_KEY, JSON.stringify(list.slice(-HIDDEN_PHOTO_TILES_MAX)))
  } catch {
    // Private mode or storage blocked: the tile is still hidden until reload
  }
}

const CAPTION_SAVE_ERROR = "We couldn't save your caption. Try again."

export const REACTION_EMOJIS = {
  fire: '🔥',
  clap: '👏',
  dart: '🎯',
  goat: '🐐',
  vomit: '🤮',
  clown: '🤡',
  skull: '💀',
  laugh: '😂',
}

// Collapsed by default: the top three reactions with counts plus an
// add button; the full emoji tray (ReactionTray, drawn by the card across
// its full width) opens on demand. Cards with fewer than three reacted
// types are padded with starter emojis so there's always something to
// one-tap.
const QUICK_REACTIONS = ['fire', 'clap', 'laugh']

function ReactionBar({ reactions, userReacted, onToggle, trayOpen, onToggleTray }) {
  const active = Object.entries(reactions || {})
    .filter(([key, count]) => count > 0 && REACTION_EMOJIS[key])
    .sort((a, b) => b[1] - a[1])
  const shown = active.slice(0, 3)
  for (const key of QUICK_REACTIONS) {
    if (shown.length >= 3) break
    if (!shown.some(([k]) => k === key)) shown.push([key, 0])
  }
  const overflow = active.slice(3).reduce((sum, [, count]) => sum + count, 0)
  const reacted = userReacted || []

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map(([key, count]) => (
        <button
          key={key}
          onClick={() => onToggle(key)}
          title={key}
          className={`relative inline-flex items-center gap-1 h-9 px-2.5 rounded-full text-sm border transition-colors before:absolute before:-inset-1 before:content-[''] ${
            reacted.includes(key)
              ? 'bg-green-50 border-green-200'
              : 'bg-gray-50 border-transparent hover:border-gray-200'
          }`}
        >
          <span className="text-base leading-none">{REACTION_EMOJIS[key]}</span>
          {count > 0 && (
            <span className="text-xs font-semibold text-gray-700 tabular-nums">{count}</span>
          )}
        </button>
      ))}

      {overflow > 0 && (
        <span className="text-xs text-gray-400 tabular-nums">+{overflow}</span>
      )}

      <button
        onClick={onToggleTray}
        aria-label={trayOpen ? 'Hide reactions' : 'Add reaction'}
        aria-expanded={trayOpen}
        className={`relative inline-flex items-center justify-center w-9 h-9 rounded-full border transition-colors before:absolute before:-inset-1 before:content-[''] ${
          trayOpen
            ? 'bg-gray-100 border-gray-200 text-gray-600'
            : 'bg-gray-50 border-transparent text-gray-400 hover:border-gray-200 hover:text-gray-600'
        }`}
      >
        <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <circle cx="10.5" cy="10.5" r="7.5" />
          <path strokeLinecap="round" d="M7.8 12.2a3.8 3.8 0 005.4 0" />
          <path strokeLinecap="round" d="M8.2 8.4h.01M12.8 8.4h.01" />
          <path strokeLinecap="round" d="M18.5 15.5v6M15.5 18.5h6" />
        </svg>
      </button>
    </div>
  )
}

// All eight reactions in one evenly spaced row across the card (it used to
// wrap into uneven rows in the space left next to Share). Picking one
// closes the tray, like a reaction picker in a messaging app.
function ReactionTray({ userReacted, onPick }) {
  const reacted = userReacted || []
  return (
    <div
      role="group"
      aria-label="All reactions"
      className="mt-2 grid grid-cols-8 gap-0.5 p-1 rounded-2xl bg-gray-50 border border-gray-100 animate-fade-in"
    >
      {Object.entries(REACTION_EMOJIS).map(([key, emoji]) => (
        <button
          key={key}
          type="button"
          onClick={() => onPick(key)}
          title={key}
          aria-pressed={reacted.includes(key)}
          className={`flex items-center justify-center h-11 rounded-xl text-xl min-[360px]:text-[22px] leading-none transition-transform active:scale-90 ${
            reacted.includes(key) ? 'bg-green-100' : 'hover:bg-white'
          }`}
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}

// Read-only version of the reaction bar: just the counts, nothing to tap
function ReactionCounts({ reactions }) {
  const active = Object.entries(reactions || {})
    .filter(([key, count]) => count > 0 && REACTION_EMOJIS[key])
    .sort((a, b) => b[1] - a[1])

  if (active.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Reactions">
      {active.map(([key, count]) => (
        <span
          key={key}
          title={key}
          className="inline-flex items-center gap-1 h-9 px-2.5 rounded-full text-sm bg-gray-50"
        >
          <span className="text-base leading-none">{REACTION_EMOJIS[key]}</span>
          <span className="text-xs font-semibold text-gray-700 tabular-nums">{count}</span>
        </span>
      ))}
    </div>
  )
}

// A comment's text with @mentions turned into profile links. The pieces come
// from splitMentions and are drawn as React elements, never as HTML, so
// nothing typed into a comment can become markup on someone's screen.
function CommentText({ text }) {
  if (typeof text !== 'string') return null
  return splitMentions(text).map((part, i) => (
    part.type === 'mention' ? (
      <Link
        key={i}
        to={`/profile/${part.username}`}
        className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
      >
        {part.value}
      </Link>
    ) : (
      <Fragment key={i}>{part.value}</Fragment>
    )
  ))
}

// The comments under a card, and the box to add one. To make that first
// comment effortless on someone else's round:
//  - one-tap starters ("Heater 🔥", "Great pic 📸", picked by
//    utils/commentStarters.js) show while the box is in use, and on a
//    friend's round nobody has commented on yet (never once a round has 3+
//    comments). A tap puts the words in the box, ready to send or tweak: it
//    never posts by itself, so the feed doesn't fill up with identical,
//    bot-like comments.
//  - the empty box asks by name: "Be the first to tell @mike how that 84 went"
//  - each comment from someone else has Reply, which starts "@name " in the box
//  - @names in comments link to that golfer's profile
// The public view (readOnly) gets none of this: it shows the comments
// exactly as before, with no box and no links. A guest (readOnly with
// onGuestAction, see the top) gets the box and the starters back, still
// with no links; onAddComment then only reports what they wanted to say.
function CommentsSection({ round, onAddComment, readOnly = false, guest = false, isOwn = false, currentUserId = null, authorUsername = null }) {
  const navigate = useNavigate()
  const [showAllComments, setShowAllComments] = useState(false)
  const [newComment, setNewComment] = useState('')
  // The box has been focused. The starters then stay up until the golfer
  // types or posts, rather than vanishing the moment the box loses focus:
  // on phones the box loses focus before a tap on a chip lands, which
  // would swallow the tap.
  const [boxUsed, setBoxUsed] = useState(false)
  const inputRef = useRef(null)
  // Set by Reply, so the cursor lands after "@name " once the box updates
  const caretToEndRef = useRef(false)

  useEffect(() => {
    if (!caretToEndRef.current) return
    caretToEndRef.current = false
    const input = inputRef.current
    if (!input || document.activeElement !== input) return
    try {
      input.setSelectionRange(input.value.length, input.value.length)
    } catch {
      // Some input types don't allow it; the cursor just stays put
    }
  }, [newComment])

  const comments = round.comments || []
  const visibleComments = showAllComments ? comments : comments.slice(-3)

  // Nothing to show and no comment box: skip the grey panel entirely
  const hasBox = !readOnly || guest
  if (!hasBox && comments.length === 0) return null

  const starters = !hasBox || isOwn ? [] : suggestStarters(round, { isOwn })
  const showStarters = starters.length > 0 && newComment.trim() === '' && comments.length < 3 &&
    (boxUsed || comments.length === 0)
  const placeholder = commentPlaceholder(round, { isOwn, authorUsername })

  // The parent pages save the comment and add it to the card. A parent that
  // reports failure by returning false gets the golfer's words back in the
  // box (or the starters back) so nothing they wrote is silently lost.
  const handleSubmit = async (e) => {
    e.preventDefault()
    const text = newComment
    if (!text.trim()) return
    setNewComment('')
    setBoxUsed(false)
    let saved
    try {
      saved = await onAddComment(round.id, text)
    } catch (error) {
      console.error('Could not post the comment:', error)
      saved = false
    }
    if (saved === false) setNewComment(current => current || text)
  }

  // A starter goes into the box (ready to send or edit), with the keyboard
  // up and the cursor at the end. focus() runs inside the tap, which phones
  // need to open the keyboard.
  const applyStarter = (text) => {
    // Which starters get used (our own fixed words, nothing personal)
    trackEvent('comment_starter', { starter: text })
    caretToEndRef.current = true
    setNewComment(`${text} `.slice(0, COMMENT_MAX_LENGTH))
    setBoxUsed(true)
    inputRef.current?.focus()
  }

  // Reply: "@name " in front of whatever is in the box, and the keyboard up.
  // focus() runs inside the tap itself, which phones need to open the keyboard.
  const replyTo = (username) => {
    const next = withReplyMention(newComment, username)
    if (next !== newComment) {
      caretToEndRef.current = true
      setNewComment(next)
    }
    inputRef.current?.focus()
  }

  return (
    <div className={comments.length > 0 ? 'pt-2' : 'pt-0.5'}>
      <div className={`bg-gray-50 rounded-lg ${comments.length > 0 ? 'p-3' : 'p-2'}`}>
        {comments.length > 3 && !showAllComments && (
          <button
            onClick={() => setShowAllComments(true)}
            className="text-sm text-blue-600 hover:text-blue-700 mb-2 min-h-[32px]"
          >
            View {comments.length - 3} more comment{comments.length - 3 !== 1 ? 's' : ''}
          </button>
        )}

        {visibleComments.length > 0 && (
          <div className={`space-y-2 ${hasBox ? 'mb-3' : ''}`}>
            {visibleComments.map(comment => (
              <div key={comment.id} className="bg-white rounded-lg p-2">
                <div className="flex gap-2">
                  <div className="flex-1">
                    {/* Profiles need an account, so no profile links in readOnly */}
                    {!readOnly && comment.author_username && comment.author_username !== 'Anonymous' ? (
                      <button
                        onClick={() => navigate(`/profile/${comment.author_username}`)}
                        className="font-semibold text-sm text-blue-600 hover:text-blue-800 hover:underline"
                      >
                        {comment.author}
                      </button>
                    ) : (
                      <span className="font-semibold text-sm text-blue-600">{comment.author}</span>
                    )}
                    <span className="text-gray-500 text-xs ml-2">· {formatTimeAgo(comment.date)}</span>
                    {!readOnly && comment.user_id !== currentUserId && isValidUsername(comment.author_username) && (
                      <button
                        type="button"
                        onClick={() => replyTo(comment.author_username)}
                        aria-label={`Reply to ${comment.author_username}`}
                        className="ml-1 px-1.5 py-1 -my-1 text-xs font-medium text-gray-500 hover:text-gray-800"
                      >
                        Reply
                      </button>
                    )}
                    {/* Mention links only for signed-in viewers (profiles need an account) */}
                    <p className="text-sm mt-0.5">
                      {readOnly ? comment.text : <CommentText text={comment.text} />}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* The public view gets at most 50 comments; say so if there are more */}
        {readOnly && round.comment_count > comments.length && (
          <p className="text-xs text-gray-500 mt-2">
            Showing {comments.length} of {round.comment_count} comments
          </p>
        )}

        {showStarters && (
          <div role="group" aria-label="Quick comments" className="flex flex-wrap gap-1.5 mb-2 animate-fade-in">
            {starters.map(text => (
              <button
                key={text}
                type="button"
                onClick={() => applyStarter(text)}
                className="inline-flex items-center h-8 px-3 rounded-full text-[13px] bg-white border border-gray-200 text-gray-700 hover:border-green-300 hover:bg-green-50 active:scale-95 transition"
              >
                {text}
              </button>
            ))}
          </div>
        )}

        {hasBox && (
          <form onSubmit={handleSubmit} className="flex gap-2">
            <div className="flex-1 relative">
              <input
                ref={inputRef}
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value.slice(0, COMMENT_MAX_LENGTH))}
                onFocus={() => setBoxUsed(true)}
                placeholder={placeholder}
                aria-label="Add a comment"
                maxLength={COMMENT_MAX_LENGTH}
                className="w-full px-3 py-2.5 border rounded-full text-sm text-ellipsis focus:outline-none focus:ring-2 focus:ring-green-500"
              />
              {newComment.length > 250 && (
                <span className="absolute right-3 top-2.5 text-xs text-gray-500 tabular-nums">
                  {COMMENT_MAX_LENGTH - newComment.length}
                </span>
              )}
            </div>
            {newComment.trim() && (
              <button
                type="submit"
                className="px-4 py-2 bg-green-600 text-white rounded-full hover:bg-green-700 text-sm font-medium"
              >
                Post
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  )
}

// "👥 with @mike 88, you and Jake": Dogleg golfers link to their profile,
// and their score (when the round they logged from this game is one you can
// see) links to that round. Friends who aren't on Dogleg are plain names.
// The public view (readOnly) has no links, since profiles need an account.
// Exported for the tests.
export function PartnersLine({ partners, currentUserId = null, readOnly = false, roundId = null }) {
  // Tagged on someone else's round? "Remove me" takes you off it for good
  // (remove_me_from_round); the line then just leaves you out.
  const [removedMe, setRemovedMe] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState(false)
  const list = Array.isArray(partners)
    ? partners.filter(p => p && (p.partner_id ? p.username : p.partner_name))
      .filter(p => !(removedMe && p.partner_id && p.partner_id === currentUserId))
    : []
  if (list.length === 0) return null
  const tagged = !readOnly && !!roundId && !!currentUserId && list.some(p => p.partner_id === currentUserId)

  const removeMe = async () => {
    if (removing) return
    setRemoving(true)
    setRemoveError(false)
    const { error } = await partnersService.removeMeFromRound(roundId)
    setRemoving(false)
    if (error) setRemoveError(true)
    else setRemovedMe(true)
  }

  const nameClass = 'font-medium text-gray-800'
  return (
    <p className="text-xs text-gray-600 mt-1 leading-relaxed">
      <span aria-hidden="true">👥 </span>with{' '}
      {list.map((p, i) => {
        const separator = i === 0 ? '' : i === list.length - 1 ? ' and ' : ', '
        const isMe = !!p.partner_id && p.partner_id === currentUserId
        let who
        if (!p.partner_id) {
          who = <span className={nameClass}>{p.partner_name}</span>
        } else if (isMe) {
          who = <span className={nameClass}>you</span>
        } else if (readOnly) {
          who = <span className={nameClass}>@{p.username}</span>
        } else {
          who = (
            <Link to={`/profile/${encodeURIComponent(p.username)}`} className={`${nameClass} hover:text-green-700 hover:underline`}>
              @{p.username}
            </Link>
          )
        }

        const hasScore = !!p.partner_id && !!p.partner_round_id &&
          p.partner_score !== null && p.partner_score !== undefined
        let score = null
        if (hasScore) {
          const scoreClass = 'ml-1 px-1.5 py-px rounded bg-gray-100 font-semibold text-gray-700 tabular-nums'
          score = readOnly ? (
            <span className={scoreClass}>{p.partner_score}</span>
          ) : (
            <Link
              to={`/rounds/${encodeURIComponent(p.partner_round_id)}`}
              aria-label={`${isMe ? 'Your' : `${p.username}'s`} round: ${p.partner_score}`}
              className={`${scoreClass} hover:bg-green-50 hover:text-green-800`}
            >
              {p.partner_score}
            </Link>
          )
        }

        return (
          <Fragment key={p.partner_id ? `u:${p.partner_id}` : `n:${String(p.partner_name).toLowerCase()}`}>
            {separator}{who}{score}
          </Fragment>
        )
      })}
      {tagged && (
        <button
          type="button"
          onClick={removeMe}
          disabled={removing}
          className="ml-2 text-gray-400 hover:text-gray-700 underline disabled:opacity-60"
        >
          {removing ? 'Removing...' : 'Remove me'}
        </button>
      )}
      {removeError && <span className="ml-1 text-red-600" role="alert">Couldn't remove you. Try again.</span>}
    </p>
  )
}

// Score · Vs par · Dogleg Score — the visual anchor of the card. The course
// name is context; these numbers are the content.
function StatStrip({ round, vsPar, isOwn }) {
  const isNineHole =
    round.holes_played === 9 || (!!round.front9 !== !!round.back9 && (round.front9 || round.back9))

  return (
    <div className="mt-3 flex items-stretch rounded-lg bg-gray-50 px-3 sm:px-4 py-2.5 overflow-x-auto">
      <div className="pr-4 sm:pr-6 shrink-0">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Score</div>
        <div className="text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums leading-tight">
          {round.total}
          {isNineHole && (
            <span className="ml-1 align-middle text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              9 holes
            </span>
          )}
        </div>
      </div>

      {vsPar && (
        <div className="border-l border-gray-200 px-4 sm:px-6 shrink-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Vs par</div>
          <div className={`text-2xl sm:text-3xl font-bold tabular-nums leading-tight ${getScoreColor(vsPar)}`}>
            {vsPar}
          </div>
        </div>
      )}

      {round.dogleg_score !== null && round.dogleg_score !== undefined && (
        <div className="border-l border-gray-200 pl-4 sm:pl-6 min-w-0 flex flex-col">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Dogleg Score</div>
          <div className="flex-1 flex items-center mt-0.5">
            <DoglegScoreChip
              score={round.dogleg_score}
              strokesVsUsual={round.strokes_vs_usual}
              isOwn={isOwn}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function RoundCard({
  round,
  author = null,          // profile of the poster (identity row)
  showAuthor = false,     // feed & single round show it; own pages don't
  currentUserId = null,
  topBadge = null,        // e.g. the feed's discovery indicator
  headerAction = null,    // e.g. a FollowButton
  onToggleReaction,
  onAddComment,
  onShare = null,         // renders the Share button when provided
  onDelete = null,        // renders the 3-dot menu (with Delete) when provided
  onRoundUpdated = null,  // own rounds: add/change photo, caption (see top)
  readOnly = false,       // public view: counts and comments only (see top)
  onGuestAction = null,   // public view: taps to react or comment (see top)
}) {
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [trayOpen, setTrayOpen] = useState(false)
  const menuRef = useRef(null)

  // A signed-out visitor who may tap to react or comment (see top)
  const guest = readOnly && typeof onGuestAction === 'function'
  // A guest's comment isn't posted; false keeps their words in the box
  const guestComment = (roundId, text) => {
    onGuestAction({ kind: 'comment', text })
    return false
  }
  const react = (key) => (guest ? onGuestAction({ kind: 'reaction', reaction: key }) : onToggleReaction(round.id, key))

  // Photo and caption editing, only on your own rounds in the signed-in app
  const isOwn = round.user_id === currentUserId
  const canEdit = !readOnly && !!currentUserId && isOwn && typeof onRoundUpdated === 'function'

  const photoUpload = useRoundPhotoUpload({
    roundId: round.id,
    source: 'card',
    onSaved: (url) => onRoundUpdated?.(round.id, { photo_url: url, photo: url }),
  })
  const [photoTileHidden, setPhotoTileHidden] = useState(false)

  const [editingCaption, setEditingCaption] = useState(false)
  const [captionDraft, setCaptionDraft] = useState('')
  const [captionSaving, setCaptionSaving] = useState(false)
  const [captionError, setCaptionError] = useState(null)
  const captionSavingRef = useRef(false)

  useEffect(() => {
    if (!menuOpen) return
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [menuOpen])

  const vsPar = calculateVsPar(round)
  const displayName = getDisplayName(round)
  const note = round.comment || round.caption
  const photo = round.photo || round.photo_url
  const hasHoles = round.holes && round.holes.some(h => h !== '' && h !== null && h !== undefined)

  const showMenu = !readOnly && (!!onDelete || canEdit)
  // (the stored "Not now" list is only read for cards that would show the tile)
  const showPhotoTile = canEdit && !photo && !photoTileHidden && isRecentRound(round.date) &&
    !readHiddenPhotoTiles().includes(round.id)

  const startCaptionEdit = () => {
    setCaptionDraft(note || '')
    setCaptionError(null)
    setEditingCaption(true)
  }

  const saveCaption = async () => {
    if (captionSavingRef.current) return
    captionSavingRef.current = true
    setCaptionSaving(true)
    setCaptionError(null)
    const text = captionDraft.trim()
    let result
    try {
      result = await roundsService.updateRoundCaption(round.id, text)
    } catch (error) {
      result = { data: null, error }
    }
    captionSavingRef.current = false
    setCaptionSaving(false)
    if (result?.error || !result?.data) {
      console.error('Could not save the caption:', result?.error)
      setCaptionError(CAPTION_SAVE_ERROR)
      return
    }
    const saved = result.data.caption ?? text
    // Whether a caption idea was used as-is (our own fixed words, never the
    // golfer's text)
    trackEvent('round_caption_saved', { source: 'card', starter: suggestCaptions(round).includes(saved) })
    onRoundUpdated?.(round.id, { caption: saved, comment: saved })
    setEditingCaption(false)
  }

  const hidePhotoTile = () => {
    rememberHiddenPhotoTile(round.id)
    setPhotoTileHidden(true)
  }

  // Each menu item closes the menu. "Add photo" opens the picker inside the
  // same tap (phones only open it from a tap); the hidden input lives outside
  // the menu, so closing the menu doesn't remove it mid-pick.
  const menuAction = (action) => (e) => {
    e.preventDefault()
    e.stopPropagation()
    action()
    setMenuOpen(false)
  }

  // Pages behind the login wall aren't linked from the public view
  const canOpenProfile = !readOnly && !!author?.username
  const canOpenCourse = !readOnly && !!round.course_id
  const hasReactions = Object.values(round.reactions || {}).some(count => count > 0)

  const metaParts = []
  if (!showAuthor) metaParts.push(formatDate(round.date))
  if (round.tee) metaParts.push(formatTeeDetails(round.tee))

  // Tagged on someone else's round and not logged yours from it yet
  const myTag = !readOnly && !!currentUserId && !isOwn && Array.isArray(round.partners)
    ? round.partners.find(p => p?.partner_id === currentUserId)
    : null
  const canLogFromTag = !!myTag && !myTag.partner_round_id

  return (
    <article className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden animate-fade-up">
      {/* Identity row — who played, when */}
      {showAuthor && (
        <div className="px-3 sm:px-4 pt-3 pb-1 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => canOpenProfile && navigate(`/profile/${author.username}`)}
            disabled={!canOpenProfile}
            className={`flex items-center gap-2.5 min-w-0 text-left ${canOpenProfile ? 'hover:opacity-80' : 'cursor-default'}`}
          >
            {/* The weekly card's ring: red after a week in the red, gold
                after Lights out (round.card_flair, which only the Feed
                sets). Without one the avatar is exactly as before. */}
            <CardRing flair={round.card_flair}>
              <div className="w-9 h-9 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                {author?.avatar_url ? (
                  <img
                    src={author.avatar_url}
                    alt={author?.username}
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <span className="text-green-700 font-semibold text-sm">
                    {getInitials(author) || '?'}
                  </span>
                )}
              </div>
            </CardRing>
            <div className="min-w-0">
              <div className="font-semibold text-sm text-gray-900 truncate">
                {author?.username || 'Golfer'}
              </div>
              <div className="text-xs text-gray-500">{formatDate(round.date)}</div>
            </div>
          </button>
          {headerAction}
        </div>
      )}

      {topBadge && <div className="px-3 sm:px-4 pt-2">{topBadge}</div>}

      {/* Course context + the stat strip */}
      <div className={`px-3 sm:px-4 ${showAuthor ? 'pt-2' : 'pt-3 sm:pt-4'} pb-3 sm:pb-4`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <h3
              className={`font-bold text-base sm:text-lg text-gray-900 leading-snug ${
                canOpenCourse ? 'cursor-pointer hover:text-green-700' : ''
              }`}
              onClick={() => canOpenCourse && navigate(`/courses/${round.course_id}`)}
            >
              {displayName}
            </h3>
            <p className="text-gray-500 text-sm truncate">
              {[round.city, round.state].filter(Boolean).join(', ')}
            </p>
            {metaParts.length > 0 && (
              <div className="text-xs text-gray-500 mt-0.5 truncate">
                {metaParts.join(' • ')}
              </div>
            )}
            <PartnersLine partners={round.partners} currentUserId={currentUserId} readOnly={readOnly} roundId={round.id} />
            {canLogFromTag && (
              <button
                type="button"
                onClick={() => navigate(`/add?with=${encodeURIComponent(round.id)}`)}
                className="mt-1.5 inline-flex items-center gap-1 min-h-[32px] px-3 rounded-full bg-green-50 text-xs font-semibold text-green-800 hover:bg-green-100"
              >
                <span aria-hidden="true">⛳</span> Log your score from this round →
              </button>
            )}
          </div>

          {showMenu && (
            <div className="relative -mr-1.5 -mt-1.5" ref={menuRef}>
              <button
                onClick={(e) => { e.stopPropagation(); setMenuOpen(open => !open) }}
                className="p-3 hover:bg-gray-100 rounded-full transition-colors"
                aria-label="Round options"
                aria-expanded={menuOpen}
              >
                <svg className="w-5 h-5 text-gray-500" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
                </svg>
              </button>
              {menuOpen && (
                <div
                  className="absolute right-0 mt-1 w-48 bg-white rounded-xl shadow-lg z-10 border border-gray-200 overflow-hidden animate-fade-in"
                  onClick={(e) => e.stopPropagation()}
                >
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={menuAction(photoUpload.openPicker)}
                        disabled={photoUpload.busy}
                        className="w-full text-left px-4 py-3 text-sm text-gray-800 hover:bg-gray-50 transition-colors disabled:opacity-50"
                      >
                        <span aria-hidden="true">📸 </span>{photo ? 'Change photo' : 'Add photo'}
                      </button>
                      <button
                        type="button"
                        onClick={menuAction(startCaptionEdit)}
                        className="w-full text-left px-4 py-3 text-sm text-gray-800 hover:bg-gray-50 transition-colors border-t border-gray-100"
                      >
                        <span aria-hidden="true">💬 </span>{note ? 'Edit caption' : 'Add caption'}
                      </button>
                    </>
                  )}
                  {onDelete && (
                    <button
                      onClick={menuAction(() => onDelete(round.id))}
                      className={`w-full text-left px-4 py-3 text-sm text-red-600 hover:bg-red-50 transition-colors ${
                        canEdit ? 'border-t border-gray-100' : ''
                      }`}
                    >
                      Delete Round
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* The photo picker for "Add photo" and the tile (outside the menu,
              so it stays put while the picker is open) */}
          {canEdit && <input {...photoUpload.inputProps} />}
        </div>

        <StatStrip round={round} vsPar={vsPar} isOwn={isOwn} />

        <ScoreBreakdown front9={round.front9} back9={round.back9} />

        {round.achievements?.length > 0 && (
          <div className="mt-2.5">
            <AchievementBadges achievements={round.achievements} />
          </div>
        )}
      </div>

      {/* Photo — 4:3 on phones (a square eats the whole viewport), video on desktop */}
      {photo ? (
        <div className="px-2 sm:px-4">
          <div className="relative aspect-[4/3] md:aspect-video rounded-lg overflow-hidden bg-gray-100">
            <img
              src={photo}
              alt="From this round"
              loading="lazy"
              className="w-full h-full object-cover"
            />
            {/* Changing it: the old photo stays until the new one is saved */}
            {canEdit && photoUpload.busy && (
              <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-sm font-medium">
                {PHOTO_STATUS_TEXT[photoUpload.status]}
              </div>
            )}
          </div>
          {canEdit && photoUpload.error && (
            <p className="text-xs text-red-600 mt-1" role="alert">{photoUpload.error}</p>
          )}
        </div>
      ) : showPhotoTile ? (
        // Your own recent round without a photo: ask for one where it would go
        <div className={`px-2 sm:px-4 ${hasHoles ? 'mb-2' : ''}`}>
          <div className="relative">
            <AddPhotoTile
              onPick={photoUpload.openPicker}
              status={photoUpload.status}
              error={photoUpload.error}
              title="📸 Add a photo from this round"
              hint="Show your friends the course"
            />
            {!photoUpload.busy && (
              <button
                type="button"
                onClick={hidePhotoTile}
                aria-label="Not now"
                title="Not now"
                className="absolute top-1 right-1 w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 hover:bg-white/80"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            )}
          </div>
        </div>
      ) : canEdit && (photoUpload.busy || photoUpload.error) ? (
        // Picked from the menu on a round that has no tile
        <div className="px-2 sm:px-4 pb-1">
          {photoUpload.busy ? (
            <p role="status" className="text-sm text-gray-600 animate-pulse">{PHOTO_STATUS_TEXT[photoUpload.status]}</p>
          ) : (
            <p role="alert" className="text-xs text-red-600">{photoUpload.error}</p>
          )}
        </div>
      ) : null}

      {hasHoles && (
        <div className="px-2 sm:px-4">
          <Scorecard round={round} />
        </div>
      )}

      {editingCaption && canEdit ? (
        <div className={`px-2 sm:px-4 ${hasHoles || photo ? 'mt-2 sm:mt-3' : ''} pb-1`}>
          <CaptionEditor
            value={captionDraft}
            onChange={setCaptionDraft}
            onSave={saveCaption}
            onCancel={() => setEditingCaption(false)}
            saving={captionSaving}
            error={captionError}
            canSave={captionDraft.trim() !== (note || '').trim()}
            // Ideas only for a round without a caption (they'd replace one)
            starters={note ? [] : suggestCaptions(round)}
            autoFocus
          />
        </div>
      ) : note && (
        <div className={`px-2 sm:px-4 ${hasHoles || photo ? 'mt-2 sm:mt-3' : ''} pb-1`}>
          <div className="bg-amber-50 border-l-4 border-amber-300 p-3 rounded">
            <p className="text-sm">💬 {note}</p>
          </div>
        </div>
      )}

      {/* Social row */}
      <div className="px-2 sm:px-4 pb-2 sm:pb-4">
        {/* In readOnly mode the row is only drawn when there's something in it */}
        {(!readOnly || guest || hasReactions || onShare) && (
          <div className="flex items-start justify-between gap-2 pt-2.5 mt-1.5 border-t border-gray-100">
            <div className="flex-1 min-w-0">
              {readOnly && !guest ? (
                <ReactionCounts reactions={round.reactions} />
              ) : (
                <ReactionBar
                  reactions={round.reactions}
                  userReacted={round.userReacted}
                  onToggle={react}
                  trayOpen={trayOpen}
                  onToggleTray={() => setTrayOpen(open => !open)}
                />
              )}
            </div>
            {onShare && (
              <button
                type="button"
                onClick={() => onShare(round)}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 shrink-0 rounded-full text-sm text-gray-500 hover:text-gray-800 hover:bg-gray-50"
              >
                <span aria-hidden="true">🔗</span>
                <span className="max-[359px]:sr-only">Share</span>
              </button>
            )}
          </div>
        )}

        {(!readOnly || guest) && trayOpen && (
          <ReactionTray
            userReacted={round.userReacted}
            onPick={(key) => {
              react(key)
              setTrayOpen(false)
            }}
          />
        )}

        <CommentsSection
          round={round}
          onAddComment={guest ? guestComment : onAddComment}
          readOnly={readOnly}
          guest={guest}
          isOwn={isOwn}
          currentUserId={currentUserId}
          authorUsername={author?.username || round.profiles?.username || null}
        />
      </div>
    </article>
  )
}

export default RoundCard
