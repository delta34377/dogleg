import { useId } from 'react'
import ModalShell from './ModalShell'
import { formatToPar, rulesOf } from '../utils/weeklyCard'

// "How your weekly card works": the pop-up behind the weekly card's "How
// the card works" link (it opens on top of the "This week" sheet). The copy
// is the spec's (docs/weekly_card.md, "Where it shows, and the copy").
// Every number in it comes from this week's card (card.rules, see
// rulesOf), so when the founder tunes a bar in dogleg_card_rules() it says
// the same as the card. Without a card it uses the default rules.
//
// It's a dialog named by its title. Focus moves into it when it opens and
// back to "How the card works" when it closes; inside the sheet, the
// sheet keeps Tab inside it while it's on top (WeeklySheet.js), and it's
// marked as part of the sheet (data-weekly-sheet), so leaving the Feed
// doesn't mistake it for one of the Feed's own pop-ups.

export const HOWTO_TITLE = 'How your weekly card works'

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many)

// "1", "1 or 2", "1, 2 or 3"
function orJoin(parts) {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`
}

// The marks a hole can really give, lowest first, as [mark, count] pairs.
// bars: [['par', 1], ['birdie', b], ['eagle', e]] (the database's
// thresholds). The database checks the top mark first, so a mark whose bar
// isn't below the next one up can never happen: a birdie bar of 1 means no
// par, and an eagle bar no higher than the birdie bar means no birdie.
function reachable(bars) {
  const out = []
  let ceiling = Infinity
  for (let i = bars.length - 1; i >= 0; i -= 1) {
    const [mark, n] = bars[i]
    if (n < ceiling) {
      out.unshift([mark, n])
      ceiling = n
    }
  }
  return out
}

// "(par, birdie)"
const marksText = (ladder) => `(${ladder.map(([mark]) => mark).join(', ')})`

// How many holes sign a card under winter rules, when the database sent it
// (an older weekly_card.sql doesn't), else null
function winterSignNeeded(card) {
  const n = Math.trunc(Number(card?.rules?.sign_needed_winter))
  return Number.isFinite(n) && n > 0 ? n : null
}

// The third paragraph: how many holes sign this week's card
function signLine(card, sign) {
  const base = `Play ${sign} ${plural(sign, 'hole')} to sign this week's card`
  if (card?.winter) return `${base} (winter rules, Dec–Feb).`
  const winter = winterSignNeeded(card)
  // Only promise fewer holes in winter when the database says so: the
  // founder can set the winter number to the same as the rest of the year
  if (winter === null) return `${base} (winter rules, Dec–Feb, may differ).`
  return winter < sign ? `${base} (fewer under winter rules, Dec–Feb).` : `${base}.`
}

// The paragraphs at the top, for this week's card
export function howtoParagraphs(card) {
  const rules = rulesOf(card)
  return [
    'Six holes, scored like golf. Do it once for par. Go further for a birdie (−1) or an eagle (−2). No bogeys: a hole you skip just stays blank.',
    'Eagles need company: only the three holes you play with someone else have them.',
    signLine(card, rules.sign_needed),
    `Finish ${formatToPar(rules.red_at)} or better and you're in the red: a red ring on your avatar all next week. ${formatToPar(rules.lights_out_at)} or better is Lights out, a gold ring.`,
    // (A scoring comment needs 6 letters, not counting @mentions or emoji)
    'Comments need a few words to count: "Nice shot" counts, "Nice!" on its own doesn\'t.',
    'Your golf score never touches your card: a 112 counts as much as a 72.',
    'New card every Monday. Missing a week costs nothing.',
  ]
}

// One line per hole: the hole (bold) and how it scores. Each count-based
// line is built from the bars, so a tune reads as English: a birdie bar of
// 1 drops the par ("comment on 1 friend's round (birdie)."), and a mark
// that can't happen under the tune is left out.
export function howtoRules(card) {
  const rules = rulesOf(card)
  const gallery = reachable([['par', 1], ['birdie', rules.gallery_birdie]])
  const answers = reachable([['par', 1], ['birdie', rules.answers_birdie], ['eagle', rules.answers_eagle]])
  const welcome = reachable([['par', 1], ['birdie', rules.welcome_birdie]])
  const partners = reachable([['par', 1], ['birdie', rules.partners_birdie], ['eagle', rules.partners_eagle]])
  // (the lowest bar is always 1; "many" is whether the highest is above it)
  const top = (ladder) => ladder[ladder.length - 1][1]
  const counts = (ladder) => orJoin(ladder.map(([, n]) => String(n)))

  const galleryRule = gallery
    .map(([mark, n], i) => (i === 0 ? `comment on ${n} friend's round (${mark})` : `${n} ${plural(n, 'friend')} (${mark})`))
    .join(', ')
  const answersMany = top(answers) > 1
  const welcomeMany = top(welcome) > 1
  const partnersMany = top(partners) > 1

  return [
    { hole: '1 Tee It Up', rule: 'post a round (par); a photo or a second day (birdie).' },
    { hole: '2 Gallery', rule: `${galleryRule}.` },
    {
      hole: '3 Back and Forth',
      rule: `${counts(answers)} ${answersMany ? 'golfers answer' : 'golfer answers'} your comments ${marksText(answers)}.`,
    },
    {
      hole: '4 Welcome Committee',
      rule: `say hi on ${counts(welcome)} new ${welcomeMany ? "golfers'" : "golfer's"} first rounds ${marksText(welcome)}.`,
    },
    {
      hole: '5 Playing Partners',
      rule: `${counts(partners)} Dogleg ${partnersMany ? 'friends log' : 'friend logs'} the same game ${marksText(partners)}.`,
    },
    { hole: '6 Bring a Friend', rule: 'a friend joins from your invite (par); their first round (hole-in-one).' },
  ]
}

// inSheet: opened from the "This week" sheet (WeeklyCardStrip's sheet mode)
function CardHowItWorks({ card = null, onClose, inSheet = false }) {
  const titleId = useId()
  return (
    <ModalShell
      onClose={onClose}
      maxWidth="max-w-sm"
      labelledBy={titleId}
      focusOnOpen
      panelProps={inSheet ? { 'data-weekly-sheet': '' } : undefined}
    >
      <div className="p-5">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 id={titleId} className="font-bold text-gray-900">{HOWTO_TITLE}</h3>
          <button
            type="button"
            onClick={onClose}
            className="-m-2 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-gray-600 text-xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="text-sm text-gray-600 space-y-2">
          {howtoParagraphs(card).map((line) => <p key={line}>{line}</p>)}
        </div>

        <ul className="mt-3 pt-3 border-t border-gray-100 space-y-1.5 text-xs text-gray-600" aria-label="The six holes">
          {howtoRules(card).map(({ hole, rule }) => (
            <li key={hole}>
              <span className="font-semibold text-gray-800">{hole}:</span> {rule}
            </li>
          ))}
        </ul>
      </div>
    </ModalShell>
  )
}

export default CardHowItWorks
