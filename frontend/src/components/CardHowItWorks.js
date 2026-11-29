import ModalShell from './ModalShell'

// "How your weekly card works": the sheet behind the Feed strip's "How the
// card works" link. The copy is the spec's, word for word
// (docs/weekly_card.md, "Where it shows, and the copy").

export const HOWTO_TITLE = 'How your weekly card works'

export const HOWTO_PARAGRAPHS = [
  'Six holes, scored like golf. Do it once for par. Go further for a birdie (−1) or an eagle (−2). No bogeys: a hole you skip just stays blank.',
  'Eagles need company: only the three holes you play with someone else have them.',
  'Play 3 holes to sign your card (2 under winter rules, Dec–Feb).',
  "Finish −4 or better and you're in the red: a red ring on your avatar all next week. −6 or better is Lights out, a gold ring.",
  'Your golf score never touches your card: a 112 counts as much as a 72.',
  'New card every Monday. Missing a week costs nothing.',
]

// One line per hole: the hole (bold) and how it scores
export const HOWTO_RULES = [
  { hole: '1 Tee It Up', rule: 'post a round (par); a photo or a second day (birdie).' },
  { hole: '2 Gallery', rule: "comment on 1 friend's round (par), 3 friends (birdie)." },
  { hole: '3 Back and Forth', rule: '1, 2 or 3 golfers answer your comments (par, birdie, eagle).' },
  { hole: '4 Welcome Committee', rule: "say hi on 1 or 2 new golfers' first rounds (par, birdie)." },
  { hole: '5 Playing Partners', rule: '1, 2 or 3 Dogleg friends log the same game (par, birdie, eagle).' },
  { hole: '6 Bring a Friend', rule: 'a friend joins from your invite (par); their first round (hole-in-one).' },
]

function CardHowItWorks({ onClose }) {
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
          {HOWTO_PARAGRAPHS.map((line) => <p key={line}>{line}</p>)}
        </div>

        <ul className="mt-3 pt-3 border-t border-gray-100 space-y-1.5 text-xs text-gray-600" aria-label="The six holes">
          {HOWTO_RULES.map(({ hole, rule }) => (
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
