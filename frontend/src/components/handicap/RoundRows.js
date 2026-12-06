import CoursePicker from './CoursePicker'
import { MAX_ROUNDS, emptyRow, holesFor } from '../../utils/handicapRounds'

// Most golfers' recent rounds are at their home course, so picking a course
// (or its tees) on one round fills it in on the rounds below that nobody
// has typed in yet, and "Add another round" starts from the round above.
// Those rows are marked autoCourse: until a date or score goes in they
// still count as blank (skipped), and "Change" picks another course.
const untouched = (row) => !row.date && String(row.score ?? '').trim() === '' && (!row.course || row.autoCourse)

// The Date box's classes (2026-12-06). On an iPhone the empty Date box was
// drawn wider than its half of the row and ran into the Score box. Safari
// on iPhone sizes a date box its own way and ignores "as wide as the
// column" unless the box's built-in look is switched off. So:
// - DATE_IPHONE_FIX switches that look off, on iPhone and iPad only (the
//   "supports-[-webkit-touch-callout:none]" part is true only there), so
//   Android and desktop are left as they were. Add Round's date box
//   (ScoreEntry.js) switches it off everywhere;
// - BOX_HEIGHT gives the Date and Score boxes one fixed height (46px, what
//   the Score box already was): with its look switched off, an empty date
//   box can collapse on iPhone. "align-top" keeps the row the same height
//   whether the date is empty or picked;
// - a picked date stays on one line, and if it is ever too long it is cut
//   off inside its own box, not drawn over the Score box (overflow-hidden,
//   whitespace-nowrap);
// - phones under 360 wide get less side padding (max-[359px]:px-1), so the
//   date fits.
// The tests can't measure a layout and don't run in an iPhone's browser:
// they only check these classes are still on the box. After changing them,
// look at /handicap on a real iPhone.
const DATE_IPHONE_FIX = 'supports-[-webkit-touch-callout:none]:appearance-none'
const BOX_HEIGHT = 'h-[46px]'

// The rows of rounds on the handicap calculator and "Add your recent
// rounds": course and tees, date played, gross score. Phones first: every
// box and button is at least 44px tall, the score box brings up the number
// keyboard, and the date is the phone's own date picker.
//
// rows / onChange: the list (utils/handicapRounds.js describes a row).
// onChange gets an updater function, like a useState setter, so two
// changes in a row (a course, then its tees) never undo each other.
// errors: { [row key]: message }. dateMin / dateMax: the date box's limits.
// savedKeys: rows already saved (shown as saved, locked).
// (See untouched above for how a picked course carries to the rows below.)

function RoundRows({ rows, onChange, errors = {}, dateMin, dateMax, disabled = false, maxRows = MAX_ROUNDS, savedKeys = null }) {
  const update = (key, changes) => onChange((prev) => prev.map((row) => (row.key === key ? { ...row, ...changes } : row)))
  const remove = (key) => onChange((prev) => prev.filter((row) => row.key !== key))
  const add = () => onChange((prev) => {
    if (prev.length >= maxRows) return prev
    const last = prev[prev.length - 1]
    const from = last?.course ? { course: last.course, tees: last.tees || [], teeId: last.teeId || '', autoCourse: true } : {}
    return [...prev, { ...emptyRow(), ...from }]
  })
  // This round's course (or tees), and the same on the untouched rounds below
  const pickFor = (key, changes) => onChange((prev) => {
    const at = prev.findIndex((row) => row.key === key)
    return prev.map((row, j) => {
      if (j === at) return { ...row, ...changes, autoCourse: false }
      if (j > at && untouched(row) && (!savedKeys || !savedKeys.has(row.key))) return { ...row, ...changes, autoCourse: true }
      return row
    })
  })

  return (
    <div className="space-y-3">
      {rows.map((row, i) => {
        const error = errors[row.key]
        const saved = savedKeys?.has(row.key)
        const rowDisabled = disabled || saved
        const errorId = `${row.key}-error`
        const holes = row.course ? holesFor(row.course) : 18
        return (
          <div
            key={row.key}
            role="group"
            aria-labelledby={`${row.key}-title`}
            aria-describedby={error ? errorId : undefined}
            className={`rounded-xl border p-3 sm:p-4 ${error ? 'border-red-300 bg-red-50/40' : saved ? 'border-green-200 bg-green-50' : 'border-gray-200 bg-white'}`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <p id={`${row.key}-title`} className="text-sm font-semibold text-gray-800">
                Round {i + 1}{saved ? ' · saved ✓' : ''}
              </p>
              {rows.length > 1 && !saved && (
                <button
                  type="button"
                  onClick={() => remove(row.key)}
                  disabled={disabled}
                  className="min-h-[40px] px-3 text-sm text-gray-500 hover:text-red-700"
                  aria-label={`Remove round ${i + 1}`}
                >
                  Remove
                </button>
              )}
            </div>

            <CoursePicker
              idPrefix={row.key}
              course={row.course}
              teeId={row.teeId}
              tees={row.tees || []}
              disabled={rowDisabled}
              // one set of tees: picked for you
              onPick={(course, tees) => pickFor(row.key, { course, tees, teeId: tees.length === 1 ? tees[0].tee_id : '' })}
              onTee={(teeId) => pickFor(row.key, { course: row.course, tees: row.tees || [], teeId })}
              onClear={() => update(row.key, { course: null, tees: [], teeId: '', autoCourse: false })}
            />

            <div className="grid grid-cols-2 gap-3 mt-3">
              <div className="min-w-0">
                <label htmlFor={`${row.key}-date`} className="block text-sm font-medium text-gray-700 mb-1">Date played</label>
                <input
                  id={`${row.key}-date`}
                  type="date"
                  value={row.date}
                  min={dateMin}
                  max={dateMax}
                  disabled={rowDisabled}
                  onChange={(e) => update(row.key, { date: e.target.value })}
                  // iPhone: see "The Date box's classes" at the top of this file
                  className={`w-full min-w-0 max-w-full box-border ${BOX_HEIGHT} align-top ${DATE_IPHONE_FIX} overflow-hidden whitespace-nowrap px-2 max-[359px]:px-1 py-2 text-base border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-green-500`}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor={`${row.key}-score`} className="block text-sm font-medium text-gray-700 mb-1">
                  {holes === 9 ? 'Score (9 holes)' : 'Score'}
                </label>
                <input
                  id={`${row.key}-score`}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={3}
                  autoComplete="off"
                  placeholder={holes === 9 ? '45' : '88'}
                  value={row.score}
                  disabled={rowDisabled}
                  onChange={(e) => update(row.key, { score: e.target.value.replace(/[^0-9]/g, '') })}
                  className={`w-full ${BOX_HEIGHT} px-3 py-2 text-lg font-semibold text-center border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500`}
                />
              </div>
            </div>

            {error && <p id={errorId} className="text-sm text-red-700 mt-2" role="alert">{error}</p>}
          </div>
        )
      })}

      {rows.length < maxRows && (
        <button
          type="button"
          onClick={add}
          disabled={disabled}
          className="w-full min-h-[44px] rounded-lg border border-dashed border-green-500 text-green-700 font-medium hover:bg-green-50"
        >
          + Add another round
        </button>
      )}
    </div>
  )
}

export default RoundRows
