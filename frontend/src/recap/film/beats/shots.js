// B2 Every shot (6.5 s; 2 or more rounds). A counter of every stroke of the
// year, with each round drawn as a run of bars (one per hole, as tall as its
// score) standing on its month's track, one row per month (or per round in a
// one-month year). Rows reveal in date order with the counter.

import { COLORS } from '../theme'
import { inout, inoutTimeAt, out, seg } from '../ease'
import { fitText, paint } from '../text'
import { formatCount } from '../../format'
import { liteGeometry, rowGeometry } from '../rows'
import { COL_W, X0, caps, countUnit, countUp, drawWatermark, faded, fillRound, heroWithUnit, sans, unitFor, unitXAt } from '../kit'

const REVEAL = [0.4, 4.4]
const GROW = 0.12

// A mark stands on its row's floor (yc + A), 2h tall when grown (g = 1)
export function drawMark(ctx, m, g, color, floor) {
  if (g <= 0) return
  const h = 2 * m.h * g
  if (m.type === 'bar') {
    ctx.fillStyle = color
    ctx.fillRect(m.x, floor - h, m.w, h)
  } else if (m.type === 'tick') {
    ctx.fillStyle = color
    ctx.fillRect(m.x - m.lw / 2, floor - h, m.lw, h)
  } else if (m.type === 'gate') {
    ctx.fillStyle = color
    for (let k = 0; k < 4; k++) ctx.fillRect(m.x + (k + 0.5) * m.p - m.lw / 2, floor - h, m.lw, h)
    ctx.strokeStyle = color
    ctx.lineWidth = m.lw
    ctx.beginPath()
    ctx.moveTo(m.x + 0.1 * m.p, floor)
    ctx.lineTo(m.x + 3.9 * m.p, floor - h)
    ctx.stroke()
  }
}

const shots = {
  id: 'shots',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    // The unit never runs into a count on its way up (kit.countUnit)
    const unit = countUnit(env, d.shots, d.shotsText, { unit: d.unit })
    if (d.mode === 'lite') {
      const geo = liteGeometry(d.rows)
      const count = Math.max(1, geo.count)
      return {
        unit,
        lite: true,
        geo,
        labels: geo.rows.map((r) => r.label),
        blockAt: (k) => inoutTimeAt((k + 0.5) / count, REVEAL[0], REVEAL[1]),
        footerY: Math.min(524, geo.bottom + 28),
      }
    }
    const geo = rowGeometry(d.rows)
    const total = Math.max(1, geo.totalStrokes)
    const passAt = new Map()
    geo.rows.forEach((row) => row.marks.forEach((m) => {
      passAt.set(m, inoutTimeAt(m.s0 / total, REVEAL[0], REVEAL[1]))
    }))
    const labels = geo.rows.map((r) => (r.label ? fitText(env.measure, String(r.label).toUpperCase(), COL_W - 30, { px: 13, minPx: 13, family: f, weight: 500 }).text : null))
    return { unit, lite: false, geo, passAt, labels, footerY: Math.min(524, geo.bottom + 28) }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.shots
    const base = ctx.globalAlpha
    const k = inout(seg(t, REVEAL[0], REVEAL[1]))
    const shown = t >= REVEAL[1] ? d.shots : countUp(d.shots, k)
    // Nothing until the first stroke counts: "0 shots" would read as a fact;
    // then 1 ("1 shot"), 2, 3 ... on the eased clock, so even thousands start low
    if (shown >= 1) {
      heroWithUnit(ctx, prep, { text: formatCount(shown), unit: unitFor(shown, d.unit, d.unitOne), px: p.unit.px, unitX: unitXAt(t, { ...p.unit, doneAt: REVEAL[1] }) })
    }

    // Each month's track: a pale band the bars stand in, its floor a line
    const A = p.geo.A
    p.geo.rows.forEach((row, i) => {
      if (p.labels[i]) caps(ctx, prep, p.labels[i], X0, row.labelY)
      fillRound(ctx, X0, row.yc - A - 1, COL_W, 2 * A + 2, Math.min(4, A), COLORS.mist)
      ctx.fillStyle = COLORS.leaf
      ctx.fillRect(X0, row.yc + A, COL_W, 1)
    })
    if (p.lite) {
      p.geo.rows.forEach((row) => row.blocks.forEach((b) => {
        const at = p.blockAt(b.k)
        const g = out(seg(t, at, at + GROW))
        if (g > 0) fillRound(ctx, b.x, b.yc + b.h - b.h * 2 * g, b.w, b.h * 2 * g, Math.min(3, b.w / 2), COLORS.green)
      }))
    } else {
      p.geo.rows.forEach((row) => row.marks.forEach((m) => {
        const at = p.passAt.get(m)
        drawMark(ctx, m, out(seg(t, at, at + GROW)), m.type === 'bar' && !m.gate ? COLORS.green : COLORS.bright, m.yc + A)
      }))
    }
    faded(ctx, base, seg(t, 4.4, 4.9), () => {
      paint(ctx, d.footer, X0, p.footerY, { px: 15, family: sans(prep), weight: 600, color: COLORS.ink })
    })
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default shots
