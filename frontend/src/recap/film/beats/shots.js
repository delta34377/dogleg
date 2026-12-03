// B2 Every shot (6.5 s; 2 or more rounds). A counter of every stroke of the
// year, with each round drawn as a strip, one row per month (or per round in
// a one-month year). Rows reveal in date order with the counter.

import { COLORS } from '../theme'
import { inout, inoutTimeAt, out, seg } from '../ease'
import { fitText, paint } from '../text'
import { formatCount } from '../../format'
import { liteGeometry, rowGeometry } from '../rows'
import { COL_W, X0, caps, countUnit, countUp, drawWatermark, faded, heroWithUnit, sans, unitFor, unitXAt } from '../kit'

const REVEAL = [0.4, 4.4]
const GROW = 0.12

export function drawMark(ctx, m, g, color) {
  if (g <= 0) return
  const h = m.h * g
  if (m.type === 'bar') {
    ctx.fillStyle = color
    ctx.fillRect(m.x, m.yc - h, m.w, h * 2)
  } else if (m.type === 'tick') {
    ctx.fillStyle = color
    ctx.fillRect(m.x - m.lw / 2, m.yc - h, m.lw, h * 2)
  } else if (m.type === 'gate') {
    ctx.fillStyle = color
    for (let k = 0; k < 4; k++) ctx.fillRect(m.x + (k + 0.5) * m.p - m.lw / 2, m.yc - h, m.lw, h * 2)
    ctx.strokeStyle = color
    ctx.lineWidth = m.lw
    ctx.beginPath()
    ctx.moveTo(m.x + 0.1 * m.p, m.yc + h)
    ctx.lineTo(m.x + 3.9 * m.p, m.yc - h)
    ctx.stroke()
  }
}

const shots = {
  id: 'shots',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    // The unit never runs into a count on its way up (kit.countUnit)
    const unit = countUnit(env, d.shots, d.shotsText)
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
      heroWithUnit(ctx, prep, { text: formatCount(shown), unit: unitFor(shown, d.unit, d.unitOne), unitX: unitXAt(t, { ...p.unit, doneAt: REVEAL[1] }) })
    }

    p.geo.rows.forEach((row, i) => {
      if (p.labels[i]) caps(ctx, prep, p.labels[i], X0, row.labelY)
      ctx.fillStyle = COLORS.hair
      ctx.fillRect(X0, row.yc - 0.5, COL_W, 1)
    })
    if (p.lite) {
      p.geo.rows.forEach((row) => row.blocks.forEach((b) => {
        const at = p.blockAt(b.k)
        const g = out(seg(t, at, at + GROW))
        if (g > 0) {
          ctx.fillStyle = COLORS.cream85
          ctx.fillRect(b.x, b.yc - b.h * g, b.w, b.h * 2 * g)
        }
      }))
    } else {
      p.geo.rows.forEach((row) => row.marks.forEach((m) => {
        const at = p.passAt.get(m)
        drawMark(ctx, m, out(seg(t, at, at + GROW)), m.type === 'bar' && !m.gate ? COLORS.cream : COLORS.cream85)
      }))
    }
    faded(ctx, base, seg(t, 4.4, 4.9), () => {
      paint(ctx, d.footer, X0, p.footerY, { px: 15, family: sans(prep), color: COLORS.cream })
    })
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default shots
