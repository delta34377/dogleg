import { useId, useRef, useState } from 'react'
import ModalShell from './ModalShell'
import PartnerPicker from './PartnerPicker'

// "👥 Tag your group" from the 3-dot menu on your own round card
// (RoundCard.js): the same "Who'd you play with?" picker as the screen after
// posting, for a round posted earlier. Friends saved by name get their claim
// links there (ClaimLinks.js).
//
// The menu item shows only once database/claim_links.sql is in
// (useClaimsInstalled.js): with the older database, tagging an old round
// from here would still notify golfers about it. RoundCard downloads this
// file (and the picker) only when the sheet is opened.
//
// round: the card's round ({ id, short_code, course_name, club_name,
// is_private }). onSaved(list): the round's partners as saved, so the card
// can show them. Done saves a picked list on the way out (like the screen
// after posting); so does closing it any other way, except for a name
// still in the name box, which only Done adds.

function TagGroupSheet({ round, onSaved, onClose }) {
  const titleId = useId()
  const pickerRef = useRef(null)
  const [saving, setSaving] = useState(false)

  const pickerRound = {
    id: round.id,
    short_code: round.short_code || null,
    course_name: round.course_name || '',
    club_name: round.club_name || '',
    is_private: round.is_private === true,
  }

  const done = async () => {
    if (saving) return
    if (pickerRef.current?.needsSave()) {
      setSaving(true)
      const ok = await pickerRef.current.save()
      setSaving(false)
      // The picker says what went wrong; a second tap closes anyway
      if (!ok) return
    }
    onClose()
  }

  // Escape or a tap outside: save a picked list on the way out (nothing
  // waits for it), but not a name still in the name box: closing this way
  // is how golfers cancel
  const dismiss = () => {
    if (pickerRef.current?.needsSave({ draft: false })) pickerRef.current.save({ draft: false })
    onClose()
  }

  return (
    <ModalShell onClose={dismiss} labelledBy={titleId} maxWidth="max-w-md">
      <div className="p-5">
        <h2 id={titleId} className="text-lg font-bold text-gray-900">Tag your group</h2>
        <PartnerPicker ref={pickerRef} round={pickerRound} source="card" onSaved={onSaved} className="mt-3" />
        <button
          type="button"
          onClick={done}
          disabled={saving}
          className="mt-5 w-full min-h-[44px] rounded-lg bg-gray-900 hover:bg-gray-800 text-white font-semibold disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Done'}
        </button>
      </div>
    </ModalShell>
  )
}

export default TagGroupSheet
