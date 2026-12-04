// Text and shape helpers for the film canvas. Sizes are logical units (u);
// drawFilm sets the scale transform, so a 13 u font is 13 px at scale 1.

export const fontString = (px, family, weight = 400) => `${weight} ${px}px ${family}`

export function setFont(ctx, px, family, weight = 400) {
  ctx.font = fontString(px, family, weight)
}

export function measure(ctx, text, px, family, weight = 400) {
  setFont(ctx, px, family, weight)
  const m = ctx.measureText(String(text))
  return m && Number.isFinite(m.width) ? m.width : 0
}

// Fill one line of text
export function paint(ctx, text, x, y, { px, family, weight = 400, color, align = 'left' }) {
  if (text === null || text === undefined || text === '') return
  setFont(ctx, px, family, weight)
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(String(text), x, y)
}

// Shrink to fit maxW, down to minPx; past that, cut with an ellipsis
export function fitText(ctx, text, maxW, { px, minPx = px, family, weight = 400 }) {
  const s = String(text ?? '')
  for (let size = px; size >= minPx; size -= 1) {
    if (measure(ctx, s, size, family, weight) <= maxW) return { text: s, px: size, width: measure(ctx, s, size, family, weight) }
  }
  let cut = s
  while (cut.length > 1 && measure(ctx, `${cut.trimEnd()}…`, minPx, family, weight) > maxW) cut = cut.slice(0, -1)
  const out = cut.length < s.length ? `${cut.trimEnd()}…` : cut
  return { text: out, px: minPx, width: measure(ctx, out, minPx, family, weight) }
}

// Greedy word wrap into at most maxLines lines; `fits` is false when the
// text needed more (the last line then ends with an ellipsis)
export function wrapText(ctx, text, maxW, maxLines, { px, family, weight = 400 }) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  let i = 0
  for (; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]
    if (!line || measure(ctx, next, px, family, weight) <= maxW) {
      line = next
      continue
    }
    lines.push(line)
    line = words[i]
    if (lines.length === maxLines) break
  }
  if (lines.length < maxLines && line) {
    lines.push(line)
    line = ''
    i = words.length
  }
  const fits = i >= words.length && lines.every((l) => measure(ctx, l, px, family, weight) <= maxW)
  if (!fits && lines.length) {
    const last = lines.length - 1
    lines[last] = fitText(ctx, `${lines[last]} ${words.slice(i).join(' ')}`.trim(), maxW, { px, minPx: px, family, weight }).text
  }
  return { lines, fits }
}

// One line when it fits maxW, else the two lines whose longer line is the
// shortest (a greedy wrap of "First time under 80" left "80" alone on the
// second line). `fits` is false when no break gives two lines that fit
export function wrapBalanced(ctx, text, maxW, { px, family, weight = 400 }) {
  const s = String(text ?? '').trim()
  if (measure(ctx, s, px, family, weight) <= maxW) return { lines: [s], fits: true }
  const words = s.split(/\s+/).filter(Boolean)
  let best = null
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    const w = Math.max(...lines.map((l) => measure(ctx, l, px, family, weight)))
    if (w <= maxW && (!best || w < best.w)) best = { lines, w }
  }
  return best ? { lines: best.lines, fits: true } : { lines: [s], fits: false }
}

export const hasLetterSpacing = (ctx) => {
  try {
    return 'letterSpacing' in ctx
  } catch {
    return false
  }
}

// Tracked caps (0.12 em): ctx.letterSpacing when the browser has it, else
// one character at a time
export function trackedWidth(ctx, text, px, family, weight = 400, em = 0.12) {
  const s = String(text)
  let w = 0
  for (const ch of s) w += measure(ctx, ch, px, family, weight)
  return w + px * em * Math.max(0, [...s].length - 1)
}

export function drawTracked(ctx, text, x, y, { px, family, weight = 400, color, align = 'left', em = 0.12 }) {
  const s = String(text ?? '')
  if (!s) return
  const spacing = px * em
  ctx.fillStyle = color
  ctx.textBaseline = 'alphabetic'
  if (hasLetterSpacing(ctx)) {
    // letterSpacing is canvas state: scope it with save/restore (assigning
    // the old value back doesn't reliably reset it in every browser)
    ctx.save()
    try {
      setFont(ctx, px, family, weight)
      ctx.letterSpacing = `${spacing}px`
      ctx.textAlign = align
      // letterSpacing also adds space after the last character: shift by it
      // when right- or centre-aligned so the visible text lands where asked
      const shift = align === 'right' ? spacing : align === 'center' ? spacing / 2 : 0
      ctx.fillText(s, x + shift, y)
    } finally {
      ctx.restore()
    }
    return
  }
  const total = trackedWidth(ctx, s, px, family, weight, em)
  let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x
  setFont(ctx, px, family, weight)
  ctx.textAlign = 'left'
  for (const ch of s) {
    ctx.fillText(ch, cx, y)
    cx += measure(ctx, ch, px, family, weight) + spacing
  }
}

// A rounded rectangle path from lines and arcs (never ctx.roundRect, which
// iOS 15 lacks)
export function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0)
  ctx.lineTo(x + w, y + h - rr)
  ctx.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2)
  ctx.lineTo(x + rr, y + h)
  ctx.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI)
  ctx.lineTo(x, y + rr)
  ctx.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5)
  ctx.closePath()
}
