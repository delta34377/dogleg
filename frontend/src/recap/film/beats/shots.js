// B2 Every shot (6.5 s; 2 or more rounds). A counter of every stroke of the
// year over the season drawn as towers of rounds: one column per month
// (per round in a one-month year), each round a green block as tall as its
// strokes, stacked from the ground up. The blocks drop into place month by
// month as the counter runs, so the count and the towers finish together.
// Under them the months' initials (or names, with room) and one line:
// '11 rounds in 9 months'.

import { COLORS } from '../theme'
import { inout, inoutTimeAt, out, seg } from '../ease'
import { paint, trackedWidth } from '../text'
import { formatCount } from '../../format'
import { towerGeometry } from '../rows'
import { X0, caps, countUnit, countUp, drawWatermark, faded, fillRound, heroWithUnit, sans, unitFor, unitXFollow } from '../kit'

const REVEAL = [0.4, 4.4]
// How long a block takes to drop into place, and from how high
const DROP = 0.2
const DROP_U = 14
// The month labels under the ground line, and the line under them
const LABEL_DY = 22
export const FOOTER_Y = 522

// A month's label: its three letters when they fit the column with air,
// else its initial
export function monthLabels(env, columns, pitch) {
  const f = env.fonts.sans
  const fits = columns.every((c) => !c.label || trackedWidth(env.measure, c.label, 13, f, 600) <= pitch - 8)
  return columns.map((c) => (c.label ? (fits ? c.label : c.label.slice(0, 1)) : null))
}

const shots = {
  id: 'shots',
  prepare(beat, env) {
    const d = beat.data
    // The unit never runs into a count on its way up (kit.countUnit)
    const unit = countUnit(env, d.shots, d.shotsText, { unit: d.unit })
    const geo = towerGeometry(d.columns)
    const total = Math.max(1, geo.totalStrokes)
    const landAt = new Map()
    geo.columns.forEach((col) => col.blocks.forEach((b) => {
      // A block lands as the counter passes the middle of its strokes
      landAt.set(b, inoutTimeAt((b.s0 + b.strokes / 2) / total, REVEAL[0], REVEAL[1]))
    }))
    return { unit, geo, landAt, labels: monthLabels(env, d.columns, geo.pitch) }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.shots
    const base = ctx.globalAlpha
    const geo = p.geo
    const shownAt = (tt) => (tt >= REVEAL[1] ? d.shots : countUp(d.shots, inout(seg(tt, REVEAL[0], REVEAL[1]))))
    const shown = shownAt(t)
    // Nothing until the first stroke counts: "0 shots" would read as a fact;
    // then 1 ("1 shot"), 2, 3 ... on the eased clock, so even thousands start low
    if (shown >= 1) {
      heroWithUnit(ctx, prep, { text: formatCount(shown), unit: unitFor(shown, d.unit, d.unitOne), px: p.unit.px, unitX: unitXFollow(t, { ...p.unit, doneAt: REVEAL[1] }, shownAt) })
    }

    // The ground and the months under it
    faded(ctx, base, seg(t, 0.1, 0.4), () => {
      fillRound(ctx, geo.x0, geo.floor + 1, geo.width, 2, 1, COLORS.line)
      geo.columns.forEach((col, i) => {
        if (p.labels[i]) caps(ctx, prep, p.labels[i], col.cx, geo.floor + LABEL_DY, COLORS.ink3, { align: 'center', em: p.labels[i].length > 1 ? 0.12 : 0 })
      })
    })
    // The rounds drop onto their towers, one after another
    geo.columns.forEach((col) => col.blocks.forEach((b) => {
      const at = p.landAt.get(b)
      const g = seg(t, at, at + DROP)
      if (g <= 0) return
      const lift = DROP_U * (1 - out(g))
      faded(ctx, base, Math.min(1, g * 2), () => {
        fillRound(ctx, b.x, b.y - lift, b.w, b.h, Math.min(4, b.h / 2, b.w / 4), COLORS.green)
      })
    }))
    faded(ctx, base, seg(t, 4.4, 4.9), () => {
      paint(ctx, d.footer, X0, FOOTER_Y, { px: 15, family: sans(prep), weight: 600, color: COLORS.ink })
    })
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default shots
