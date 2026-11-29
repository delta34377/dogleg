import { holeByNumber } from '../utils/weeklyCard'

// One hole of the weekly card, drawn the way a golf scorecard marks a
// score: the hole number, plain for par, circled for a birdie, double
// circled for an eagle (amber for the friend hole's hole-in-one), and faint
// while the hole is still blank. Used at 18px in the Feed strip's collapsed
// row and at 24px in its expanded rows (docs/weekly_card.md).
//
// Screen readers hear "Hole 2, Gallery: birdie" instead of a bare number.

const SIZES = {
  sm: 'w-[18px] h-[18px] text-[10px]',
  md: 'w-6 h-6 text-xs',
}

// Written out in full so Tailwind keeps every class
const MARK_STYLES = {
  none: 'text-gray-300',
  par: 'text-gray-800 font-semibold',
  birdie: 'text-red-600 font-semibold border border-red-500',
  eagle: 'text-red-600 font-semibold border border-red-500 ring-1 ring-red-500 ring-offset-1',
  ace: 'text-amber-600 font-semibold border border-amber-600 ring-1 ring-amber-600 ring-offset-1',
}

const MARK_WORDS = { par: 'par', birdie: 'birdie', eagle: 'eagle', ace: 'hole-in-one' }

// "Hole 2, Gallery: birdie" (a blank hole is "blank")
export function holeMarkLabel(number, mark, name) {
  const holeName = name || holeByNumber(number)?.name
  return `Hole ${number}${holeName ? `, ${holeName}` : ''}: ${MARK_WORDS[mark] || 'blank'}`
}

function HoleMark({ number, mark = null, size = 'sm', name, className = '' }) {
  const label = holeMarkLabel(number, mark, name)
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center flex-shrink-0 rounded-full leading-none tabular-nums select-none ${
        SIZES[size] || SIZES.sm
      } ${MARK_STYLES[mark] || MARK_STYLES.none} ${className}`.trim()}
    >
      {number}
    </span>
  )
}

export default HoleMark
