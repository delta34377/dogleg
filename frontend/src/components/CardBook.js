import { useEffect, useId, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  TIER_LABELS, bagTagLabel, bookAceNamesLine, bookCardPrLine, bookCollectiblesLine, bookHasContent,
  bookNextTitleLine, bookPastTitlesLine, bookSeasonLine, bookThisWeekText, lastWeekChipText, ringLabel,
  titlePillText,
} from '../utils/weeklyCard'

// The Card Book: a small section on both profiles that collects a golfer's
// signed weekly cards (docs/weekly_card.md, "Rewards and the profile"):
//   ⛳ Card Book · 2026                         This week: −2 thru 3 ›  (yours)
//   9 cards signed · 5 in the red · best −7 (Dec 7–13)
//   Club Captain at 10 in the red: 5 to go                              (yours)
//   [Nov] [Dec ❄️] ...  one luggage tag per month earned
//   ⛳ Hole-in-one ×2 · 👋 31 welcomes · 🤝 Full foursome ×1 · ★ Lights out ×3
//   Card PR: −9 (Aug 10–16)
//   2025: Regular
//   Hole-in-ones: @jake, @sam                                           (yours)
//
// Everything here is about what golfers do socially, never their golf score.
// Other people's books only ever show positive totals: nothing reads
// "0 cards", and the section isn't drawn at all until there's something in
// it. Purely presentational: the page reads the book with
// cardService.getCardBook and passes it in.
//
// Also exported: CardTitle (the season title pill under the name) and
// LastWeekChip ("−4 last week" next to the name).

// Bag tag colours by the month's best tier (written out for Tailwind)
const TAG_STYLES = {
  signed: 'bg-white border-gray-300 text-gray-700',
  red: 'bg-red-50 border-red-300 text-red-700',
  lights_out: 'bg-amber-50 border-amber-300 text-amber-800',
}

const TAG_CLASS = 'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap'

// The little hole a luggage tag hangs from
const Eyelet = () => <span className="w-1.5 h-1.5 rounded-full border border-current opacity-60" aria-hidden="true" />

function BagTag({ tag }) {
  return (
    <span className={`${TAG_CLASS} ${TAG_STYLES[tag.tier] || TAG_STYLES.signed}`}>
      <Eyelet />
      {bagTagLabel(tag.month)}
      <span className="sr-only">, best card: {TIER_LABELS[tag.tier] || TIER_LABELS.signed}</span>
    </span>
  )
}

// "Regular · 2026": the season title pill, only once a title is earned this
// season
export function CardTitle({ book, className = '' }) {
  const label = titlePillText(book?.title, book?.season)
  if (!label) return null
  return (
    <span
      className={`inline-flex items-center text-xs bg-green-50 text-green-800 border border-green-100 rounded-full px-2 py-0.5 whitespace-nowrap ${className}`.trim()}
    >
      {label}
    </span>
  )
}

// "−4 last week" (red) or "★ −7 last week" (gold), only after a red or gold week
export function LastWeekChip({ book, className = '' }) {
  const lastWeek = book?.last_week
  const label = lastWeekChipText(lastWeek)
  if (!label) return null
  const colours = lastWeek.tier === 'lights_out' ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-700'
  return (
    <span
      className={`inline-flex items-center text-xs font-medium rounded-full px-2 py-0.5 whitespace-nowrap tabular-nums ${colours} ${className}`.trim()}
      title={ringLabel(lastWeek)}
    >
      {label}
    </span>
  )
}

// variant: 'card' (its own white card: someone else's profile, between the
// header and the stats) or 'inset' (inside your own profile's header block,
// under the year-in-review link). Without one: inset for your own book.
function CardBook({ book, own = false, variant, className = '' }) {
  const sectionRef = useRef(null)
  const scrolledRef = useRef(false)
  const titleId = useId()
  const show = bookHasContent(book)

  // "Your Card Book →" on the Feed strip links to /profile#card-book: bring
  // the section into view once it's drawn
  useEffect(() => {
    if (!own || !show || scrolledRef.current) return
    let hash = ''
    try {
      hash = window.location.hash
    } catch {
      // no window (never in the browser)
    }
    if (hash !== '#card-book') return
    scrolledRef.current = true
    sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [own, show])

  if (!show) return null

  const look = variant || (own ? 'inset' : 'card')
  const frame = look === 'inset'
    ? 'mt-4 pt-3 border-t border-gray-100'
    : 'mb-3 sm:mb-4 bg-white rounded-xl shadow-sm border border-gray-100 p-3 sm:p-4'

  const seasonLine = bookSeasonLine(book)
  const nextTitle = own ? bookNextTitleLine(book.next_title) : null
  const thisWeek = own ? bookThisWeekText(book.this_week) : null
  const tags = Array.isArray(book.tags) ? book.tags : []
  const collectibles = bookCollectiblesLine(book)
  const cardPr = bookCardPrLine(book.card_pr)
  const pastTitles = bookPastTitlesLine(book.past_titles)
  const aceNames = own ? bookAceNamesLine(book.ace_names) : null

  return (
    <section
      id="card-book"
      ref={sectionRef}
      aria-labelledby={titleId}
      className={`scroll-mt-20 ${frame} ${className}`.trim()}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={titleId} className="text-sm font-semibold text-gray-900">
          <span aria-hidden="true">⛳ </span>Card Book{book.season ? ` · ${book.season}` : ''}
        </h2>
        {thisWeek && (
          <Link
            to="/"
            className="flex-shrink-0 text-xs font-medium text-green-700 hover:underline whitespace-nowrap tabular-nums"
          >
            {thisWeek}<span aria-hidden="true"> ›</span>
          </Link>
        )}
      </div>

      {seasonLine && <p className="mt-0.5 text-xs text-gray-600 tabular-nums">{seasonLine}</p>}
      {nextTitle && <p className="mt-0.5 text-xs text-gray-500">{nextTitle}</p>}

      {(tags.length > 0 || book.full_bag) && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`Bag tags${book.season ? ` ${book.season}` : ''}`}>
          {tags.map((tag) => (
            <li key={tag.month}><BagTag tag={tag} /></li>
          ))}
          {book.full_bag && (
            <li>
              <span className={`${TAG_CLASS} bg-green-50 border-green-300 text-green-800 font-semibold`}>
                <Eyelet />
                Full Bag{book.season ? ` ${book.season}` : ''}
              </span>
            </li>
          )}
        </ul>
      )}

      {(collectibles || cardPr || pastTitles || aceNames) && (
        <div className="mt-2 space-y-0.5 text-xs text-gray-600">
          {collectibles && <p>{collectibles}</p>}
          {cardPr && <p className="tabular-nums">{cardPr}</p>}
          {pastTitles && <p className="text-gray-500">{pastTitles}</p>}
          {aceNames && <p className="text-gray-500 break-words">{aceNames}</p>}
        </div>
      )}
    </section>
  )
}

export default CardBook
