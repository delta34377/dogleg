// How a tap-through card (StoryFallback: the simpler version and the
// stand-in story) fits the box between the story's bars. The card is laid
// out as always; when it is taller than the room in the box, the whole
// card is drawn smaller, from its top centre, by the largest scale at
// which it fits. It is laid out for that scale first: its wrapper box /
// scale wide and its own max width divided by the scale (`--fit`), so the
// drawn card is as wide as it was and only its words are smaller, and its
// lines and chips wrap as little as they can. Nothing is cut by the box's
// edge and nothing needs a scroll (a tap moves on, so a line below the box
// went unseen, and a button cut by its edge looked broken). The size
// classes in StoryFallback (a phone on its side, short screens) still lay
// the card out first; this is what makes it fit at every size between and
// beyond them, whatever the year holds (review of the share-safe rule,
// round 6: browser tabs are 50 to 110 px shorter than the phone's screen,
// and a busy Highlights card ran 36 px past its box at 568x320).
//
// Below FIT_FLOOR the words would be too small to read: the card stays at
// the floor and scrolls, and the story shows a "Scroll for more" cue. Every
// test season, one with every Highlights chip and long badge labels
// included, fits above the floor from 320x440 upright and from
// 560x280 on its side (the harness sweeps those sizes in 4 px steps).

export const FIT_FLOOR = 0.6

export const FITS = Object.freeze({ scale: 1, scrolls: false, natural: 0, box: 0, room: 0 })

// heightAt(scale): the card's height (CSS px, fractions kept) when laid out
// for that scale (heightAt(1): as it is); room: the box's height less its
// padding; box: its width less its padding (both carried for the style).
// -> { scale, scrolls, natural, box, room }: FITS when the card fits as it
// is (or a size is missing, as in tests without layout); else the largest
// scale, in thousandths, at which the card laid out for it is no taller
// than the room (`natural`: that height), and never less than `floor`,
// where the card scrolls (`scrolls`). A card laid out for a smaller scale
// is wider and never taller, so the search halves the range between the
// scale for the card as it is and 1; only scales whose height was measured
// are ever returned.
export function fitCard(heightAt, room, box, floor = FIT_FLOOR) {
  const asIs = heightAt(1)
  if (!(asIs > 0) || !(room > 0) || !(box > 0) || asIs <= room) return FITS
  const at = (milli) => {
    const scale = milli / 1000
    const natural = heightAt(scale)
    return { scale, natural, ok: natural > 0 && scale * natural <= room }
  }
  const floorMilli = Math.ceil(floor * 1000)
  let lo = Math.max(floorMilli, Math.floor((room / asIs) * 1000))
  let best = at(lo)
  if (!best.ok && lo > floorMilli) {
    lo = floorMilli
    best = at(lo)
  }
  if (!best.ok) return { scale: best.scale, scrolls: true, natural: best.natural, box, room }
  let hi = 1000 // as it is: too tall
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    const probe = at(mid)
    if (probe.ok) {
      lo = mid
      best = probe
    } else {
      hi = mid
    }
  }
  return { scale: best.scale, scrolls: false, natural: best.natural, box, room }
}

export const sameFit = (a, b) => a.scale === b.scale && a.scrolls === b.scrolls
  && a.natural === b.natural && a.box === b.box && a.room === b.room

// How the wrapper is laid out for a scale: box / scale wide, and `--fit`,
// which divides the card's own max width (StoryFallback: max-w-[calc(24rem/
// var(--fit,1))] and its phone-on-its-side twin)
const layoutFor = (scale, box) => ({ '--fit': scale, width: box / scale })

// The style of the card's wrapper for a fit: none when it fits (the page as
// it always was); else laid out for the scale, centred on the box, drawn
// smaller from its top centre, with its margins in place of the `auto`
// ones that centre it: half the room it leaves over it, and under it the
// other half less the height it no longer shows, so the box's scroll
// height is the room (at the floor: the card's drawn height, from the top)
export function fitStyle(fit) {
  if (!fit || !(fit.scale < 1)) return undefined
  const layout = layoutFor(fit.scale, fit.box)
  const spare = Math.max(0, (fit.room - fit.scale * fit.natural) / 2)
  return {
    ...layout,
    marginLeft: (fit.box - layout.width) / 2,
    marginTop: spare,
    marginBottom: spare - fit.natural * (1 - fit.scale),
    transform: `scale(${fit.scale})`,
    transformOrigin: '50% 0',
  }
}

// Measures the card in the page: the box (the stage) less its padding (and
// a scroll bar, where it takes room), and the wrapper's computed height
// (which a transform never changes, with its fraction) laid out for each
// scale tried; the wrapper's own style is put back as it was, so nothing
// is painted in between. The card as it is is measured with the wrapper's
// style taken away, not set: a card that fits is never touched, so it is
// drawn exactly as before (even setting `--fit` to 1 and taking it away
// again moved some of the card's edges by a fraction of a pixel)
export function readFit(stage, wrapper, floor = FIT_FLOOR) {
  if (!stage || !wrapper || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return FITS
  const css = window.getComputedStyle(stage)
  const px = (v) => parseFloat(v) || 0
  const rect = stage.getBoundingClientRect()
  const borderY = px(css.borderTopWidth) + px(css.borderBottomWidth)
  const borderX = px(css.borderLeftWidth) + px(css.borderRightWidth)
  const barX = Math.max(0, (stage.offsetWidth || 0) - (stage.clientWidth || 0) - borderX)
  const barY = Math.max(0, (stage.offsetHeight || 0) - (stage.clientHeight || 0) - borderY)
  const room = rect.height - borderY - barY - px(css.paddingTop) - px(css.paddingBottom)
  const box = rect.width - borderX - barX - px(css.paddingLeft) - px(css.paddingRight)
  const saved = wrapper.style.cssText
  const heightAt = (scale) => {
    if (scale === 1) {
      if (wrapper.hasAttribute('style')) wrapper.removeAttribute('style')
    } else {
      const layout = layoutFor(scale, box)
      wrapper.style.setProperty('--fit', String(layout['--fit']))
      wrapper.style.width = `${layout.width}px`
    }
    return parseFloat(window.getComputedStyle(wrapper).height)
  }
  try {
    return fitCard(heightAt, room, box, floor)
  } finally {
    if (saved) wrapper.style.cssText = saved
    else wrapper.removeAttribute('style')
  }
}
