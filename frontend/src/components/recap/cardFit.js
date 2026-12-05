// How a tap-through card (StoryFallback: the simpler version and the
// stand-in story) fits the box between the story's bars. The card is laid
// out as always, at the box's width; when it is taller than the room in
// the box, the whole card is drawn smaller, from its top centre, by the
// room over its height (in thousandths, rounded down), so it fills the
// room's height to a fraction of a pixel. Down to FIT_FLOOR (below), nothing
// is cut by the box's edge and nothing needs a scroll (a tap moves on, so a
// line below the box went unseen, and a button cut by its edge looked
// broken). The size classes in StoryFallback (a phone on its side, short
// screens) still lay the card out first; this is what makes it fit at the
// sizes between and beyond them, unless it would need to be drawn smaller
// than FIT_FLOOR: then it scrolls (the busiest test year's Highlights on
// its side at 560x280 to 304 and 568x280 to 292; review of the share-safe
// rule, round 6: browser tabs are 50 to 110 px shorter than the phone's
// screen, and a busy Highlights card ran 36 px past its box at 568x320).
//
// The card's lines wrap at the box's width only, never at a width that
// follows the scale, so a window that grows a few pixels taller draws the
// same lines a little bigger (a wider or narrower one, or one that crosses
// a size class, lays them out again). Round 6 first laid the card out box /
// scale wide (smaller words, as wide as the box): a line that missed
// fitting by less than a pixel then un-wrapped at 0.999, and a 4 px taller
// window switched layouts and drew the card 20 to 42 px taller, with more
// wrapped lines (review of the share-safe rule, round 7).
//
// Below FIT_FLOOR the words would be too small to read: the card scrolls,
// and the story shows a "Scroll for more" cue under the box. A card is
// drawn FIT_SLACK px shorter than at the floor before it scrolls, so one at
// most that much too tall there fits without a scroll (a "Scroll for more"
// for 1 px, with nothing more to see, was the alternative; review of the
// share-safe rule, round 7), and one that scrolls is drawn at that same
// scale, so the words never change size where a growing window ends the
// scroll.

export const FIT_FLOOR = 0.6
export const FIT_SLACK = 4

export const FITS = Object.freeze({ scale: 1, scrolls: false, natural: 0, room: 0 })

// natural: the card's height (CSS px, fractions kept) as it is laid out;
// room: the box's height less its padding.
// -> { scale, scrolls, natural, room }: FITS when the card fits as it is
// (or a size is missing, as in tests without layout); else the room over
// its height in thousandths, rounded down so it is never a fraction of a
// pixel over; never less than the scale at which it is `slack` px shorter
// than at `floor`, where it scrolls (`scrolls`)
export function fitCard(natural, room, floor = FIT_FLOOR, slack = FIT_SLACK) {
  if (!(natural > 0) || !(room > 0) || natural <= room) return FITS
  // the largest scale, in thousandths, at which the card is no taller than px
  const milliFor = (px) => {
    let milli = Math.floor((px / natural) * 1000)
    while (milli > 0 && (milli / 1000) * natural > px) milli -= 1
    return milli
  }
  const lowest = Math.max(1, milliFor(floor * natural - slack))
  const milli = milliFor(room)
  if (milli >= lowest) return { scale: milli / 1000, scrolls: false, natural, room }
  return { scale: lowest / 1000, scrolls: true, natural, room }
}

export const sameFit = (a, b) => a.scale === b.scale && a.scrolls === b.scrolls
  && a.natural === b.natural && a.room === b.room

// The style of the card's wrapper for a fit: none when it fits (the page as
// it always was); else drawn smaller from its top centre, with its margins
// in place of the `auto` ones that centre it: half the room it leaves over
// it, and under it the other half less the height it no longer shows, so
// the box's scroll height is the room (a card that scrolls: its drawn
// height, from the top)
export function fitStyle(fit) {
  if (!fit || !(fit.scale < 1)) return undefined
  const spare = Math.max(0, (fit.room - fit.scale * fit.natural) / 2)
  return {
    marginTop: spare,
    marginBottom: spare - fit.natural * (1 - fit.scale),
    transform: `scale(${fit.scale})`,
    transformOrigin: '50% 0',
  }
}

// Measures the card in the page: the box (the stage) less its padding (and
// a scroll bar, where it takes room), plus `reserved` (the cue's row under
// the box, while it shows: the fit is always worked out for the box
// without it, so a card never fits differently after one that scrolled),
// and the wrapper's computed height, which neither its transform nor its
// margins change, so nothing is set on the page to measure it
export function readFit(stage, wrapper, { floor = FIT_FLOOR, reserved = 0 } = {}) {
  if (!stage || !wrapper || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return FITS
  const css = window.getComputedStyle(stage)
  const px = (v) => parseFloat(v) || 0
  const rect = stage.getBoundingClientRect()
  const borderY = px(css.borderTopWidth) + px(css.borderBottomWidth)
  const barY = Math.max(0, (stage.offsetHeight || 0) - (stage.clientHeight || 0) - borderY)
  const room = rect.height - borderY - barY - px(css.paddingTop) - px(css.paddingBottom) + (reserved > 0 ? reserved : 0)
  const natural = parseFloat(window.getComputedStyle(wrapper).height)
  return fitCard(natural, room, floor)
}
