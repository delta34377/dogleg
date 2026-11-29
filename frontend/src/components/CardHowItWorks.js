import ModalShell from './ModalShell'
import { formatToPar, rulesOf } from '../utils/weeklyCard'

// "How your weekly card works": the sheet behind the Feed strip's "How the
// card works" link. The copy is the spec's (docs/weekly_card.md, "Where it
// shows, and the copy"). Every number in it comes from this week's card
// (card.rules, see rulesOf), so when the founder tunes a bar in
// dogleg_card_rules() the sheet says the same as the strip. Without a card
// it uses the default rules.

export const HOWTO_TITLE = 'How your weekly card works'

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many)

// The paragraphs at the top, for this week's card
export function howtoParagraphs(card) {
  const rules = rulesOf(card)
  const sign = rules.sign_needed
  const signHoles = `${sign} ${plural(sign, 'hole')}`
  return [
    'Six holes, scored like golf. Do it once for par. Go further for a birdie (−1) or an eagle (−2). No bogeys: a hole you skip just stays blank.',
    'Eagles need company: only the three holes you play with someone else have them.',
    // (Only this week's number is known here: the card says how many holes
    // sign it under the rules that apply right now)
    card?.winter
      ? `Play ${signHoles} to sign this week's card (winter rules, Dec–Feb).`
      : `Play ${signHoles} to sign this week's card (fewer under winter rules, Dec–Feb).`,
    `Finish ${formatToPar(rules.red_at)} or better and you're in the red: a red ring on your avatar all next week. ${formatToPar(rules.lights_out_at)} or better is Lights out, a gold ring.`,
    // (A scoring comment needs 6 letters, not counting @mentions or emoji)
    'Comments need a few words to count: "Nice shot" counts, "Nice!" on its own doesn\'t.',
    'Your golf score never touches your card: a 112 counts as much as a 72.',
    'New card every Monday. Missing a week costs nothing.',
  ]
}

// One line per hole: the hole (bold) and how it scores
export function howtoRules(card) {
  const rules = rulesOf(card)
  return [
    { hole: '1 Tee It Up', rule: 'post a round (par); a photo or a second day (birdie).' },
    { hole: '2 Gallery', rule: `comment on 1 friend's round (par), ${rules.gallery_birdie} friends (birdie).` },
    { hole: '3 Back and Forth', rule: `1, ${rules.answers_birdie} or ${rules.answers_eagle} golfers answer your comments (par, birdie, eagle).` },
    { hole: '4 Welcome Committee', rule: `say hi on 1 or ${rules.welcome_birdie} new golfers' first rounds (par, birdie).` },
    { hole: '5 Playing Partners', rule: `1, ${rules.partners_birdie} or ${rules.partners_eagle} Dogleg friends log the same game (par, birdie, eagle).` },
    { hole: '6 Bring a Friend', rule: 'a friend joins from your invite (par); their first round (hole-in-one).' },
  ]
}

function CardHowItWorks({ card = null, onClose }) {
  return (
    <ModalShell onClose={onClose} maxWidth="max-w-sm">
      <div className="p-5">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="font-bold text-gray-900">{HOWTO_TITLE}</h3>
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
