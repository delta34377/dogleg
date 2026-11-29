import { useEffect, useRef } from 'react'
import { CAPTION_MAX_LENGTH } from '../utils/captionStarters'

// The caption box for your own round: right after posting
// (PostRoundModal.js) and from "Add caption" / "Edit caption" in the round's
// menu (RoundCard.js). The parent owns the text and does the saving, so it
// can also save a caption the golfer typed but didn't tap Save on.
//
// starters: caption ideas from utils/captionStarters.js. A tap FILLS the box
// (it doesn't save), so the golfer can still add to it or change it.
function CaptionEditor({
  value,
  onChange,
  onSave,
  onCancel = null,
  saving = false,
  error = null,
  canSave = true,        // false: nothing has changed yet
  starters = [],
  autoFocus = false,
  saveLabel = 'Save caption',
  placeholder = 'How did it go?',
}) {
  const boxRef = useRef(null)

  useEffect(() => {
    if (autoFocus) boxRef.current?.focus()
  }, [autoFocus])

  const pickStarter = (text) => {
    onChange(text)
    // Keyboard up with the cursor at the end, ready to add a word or two
    const box = boxRef.current
    if (box) {
      box.focus()
      requestAnimationFrame(() => {
        try {
          box.setSelectionRange(box.value.length, box.value.length)
        } catch {
          // Not every browser allows it; the cursor just stays put
        }
      })
    }
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    if (saving || !canSave) return
    onSave()
  }

  return (
    <form onSubmit={handleSubmit} className="text-left">
      <textarea
        ref={boxRef}
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, CAPTION_MAX_LENGTH))}
        maxLength={CAPTION_MAX_LENGTH}
        rows={2}
        placeholder={placeholder}
        aria-label="Caption"
        disabled={saving}
        className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 disabled:bg-gray-50"
      />
      {value.length > 250 && (
        <p className="text-right text-xs text-gray-500 tabular-nums -mt-0.5">{CAPTION_MAX_LENGTH - value.length}</p>
      )}

      {starters.length > 0 && (
        <div role="group" aria-label="Caption ideas" className="flex flex-wrap gap-1.5 mt-1.5">
          {starters.map(text => (
            <button
              key={text}
              type="button"
              onClick={() => pickStarter(text)}
              disabled={saving}
              aria-pressed={value === text}
              className={`inline-flex items-center h-8 px-3 rounded-full text-[13px] border transition active:scale-95 ${
                value === text
                  ? 'bg-green-50 border-green-300 text-green-800'
                  : 'bg-white border-gray-200 text-gray-700 hover:border-green-300 hover:bg-green-50'
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-600 mt-1.5" role="alert">{error}</p>}

      <div className="flex gap-2 mt-2">
        <button
          type="submit"
          disabled={saving || !canSave}
          className="flex-1 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Saving…' : saveLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

export default CaptionEditor
