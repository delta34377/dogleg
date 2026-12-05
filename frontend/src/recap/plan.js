// planFilm(film, { audience, reducedMotion, exclude }) -> Plan
// notInVideo(appPlan, sharePlan) -> Set<BeatId>
//
// Chooses the beats of one audience's film (the audience filter already ran:
// recap/audience.js), and gives each beat its variant, duration, timing, the
// facts it shows (for the no-repeat rule), its caption (screen readers and
// "Show as text") and `data`: the beat's view model, with every string final.
// The beat modules (film/beats/*.js) only lay out and draw `data`.
//
// Pure. Shapes: Plan and Beat in recap/contracts.js.

import {
  BEAT_DURATIONS, BEAT_ORDER, CANNOT_EXCLUDE, CAPS, DROP_ORDER, MAP_MAX_DUR, PHOTOS, WIPE, XF,
} from './contracts'
import {
  BRAND, CELL, CTA_LINE, EYEBROW_BEST, EYEBROW_NINE, IN, OUT, PARS_UNIT, PAR_UNIT, SHOTS_UNIT, SHOT_UNIT, SITE,
  PHOTOS_TITLE, UNIT_FIRST, UNIT_INDEX, captionBest, captionBirdies, captionBirdiesLite,
  captionCover, captionCoursesLite, captionCoursesOne, captionCoursesTiles, captionEnd, captionHandicap,
  captionMap, captionPars, captionShots, cellLabelOne, chartMonthLabel, coursesTitle, coverSubtitle, downArrow,
  farthestParts, farthestText, handicapLine, handle, holeCapsLabel, holeOfYearLine, includingAces, lowLabel, monthRowLabel,
  moreCell, mostParsLine, oneCountLine, oneHolesLine, parYardsLine, privateHoleLine, replayCaption, roundLabel, shotsFooter,
  soFarLine, statesLine, tileCount, underParCell, underParUnit, watermarkLeft, within25Line,
} from './copy'
import { dayLabel, dayLong, formatCount, formatIndex, monthLong, monthOf, monthShort } from './format'
import { stateName } from './states'
import { drawnStrokes } from './derive'
import { planTour } from './mapTour'
import { photoPool, photosCaption, photosTiming, pickPhotos } from './photos'
import { printedInviteLink } from '../utils/invite'

const r2 = (v) => Math.round(v * 1000) / 1000

function cannotExclude(ids) {
  const err = new Error(`The film can't play without: ${ids.join(', ')}`)
  err.name = 'CannotExclude'
  err.beatIds = ids
  return err
}

const watermark = (film) => ({ left: watermarkLeft(film.username, film.year), right: BRAND })

// ---- The best round's scorecard (B3) ------------------------------------------------

// A hole's mark in golf notation, from the round's own score and par there:
// circle a birdie, double circle an eagle or better, square a bogey,
// double square a double bogey or worse (film/notation.js). `notation` is
// the best round's (BestInfo): 'marks', or 'none' for a private round in
// the shared film and a round without its pars. Founder, 2026-12-04:
// bogeys too, whatever the round's score (the marks used to stop at
// birdies past +9 on an 18, +5 on a nine; the big to-par and the par
// totals still do: derive.js toParFor)
export function noteFor(score, par, notation) {
  if (notation !== 'marks' || !Number.isInteger(score) || !Number.isInteger(par)) return null
  const d = score - par
  if (d <= -2) return 'double-circle'
  if (d === -1) return 'circle'
  if (d === 1) return 'square'
  if (d >= 2) return 'double-square'
  return null
}

// The card's two nines. `parTotals`: the par total next to OUT / IN, only
// when the round's to-par is shown anyway (never a way to work out a
// hidden to-par: past +9 on an 18, +5 on a nine, there is none;
// derive.js toParFor)
export function cardBlocks(scores, pars, { notation = 'none', parTotals = false } = {}) {
  const blocks = []
  const halves = [[0, OUT], [9, IN]]
  let printed = 0
  for (const [from, label] of halves) {
    const slots = Array.from({ length: 9 }, (_, i) => from + i)
    if (!slots.some((i) => Number.isInteger(scores?.[i]))) continue
    const holes = []
    for (const i of slots) {
      const score = Number.isInteger(scores[i]) ? scores[i] : null
      const par = Array.isArray(pars) && Number.isInteger(pars[i]) ? pars[i] : null
      holes.push({
        slot: i + 1,
        number: String(i + 1),
        par: par === null ? null : String(par),
        score: score === null ? null : String(score),
        note: noteFor(score, par, notation),
        order: score === null ? null : printed,
      })
      if (score !== null) printed += 1
    }
    const scored = slots.filter((i) => Number.isInteger(scores[i]))
    const parsKnown = Array.isArray(pars) && slots.every((i) => Number.isInteger(pars[i]))
    blocks.push({
      label,
      holes,
      total: String(scored.reduce((a, i) => a + scores[i], 0)),
      parTotal: parTotals && parsKnown ? String(slots.reduce((a, i) => a + pars[i], 0)) : null,
      totalAfter: printed - 1,
    })
  }
  return { blocks, printed }
}

// ---- B1 Cover -------------------------------------------------------------------

function planCover(film) {
  const subtitle = coverSubtitle(film)
  const facts = [`year:${film.year}`]
  if (!film.lite && film.firstSeason) facts.push('tenure:first')
  return {
    id: 'cover',
    variant: 'default',
    settle: 1.4,
    facts,
    heroFact: `year:${film.year}`,
    caption: captionCover(film.year, subtitle, film.username),
    data: { year: String(film.year), subtitle, handle: handle(film.username), brand: BRAND },
  }
}

// ---- B2 Every shot -----------------------------------------------------------------
//
// The season as towers of rounds (the old rows of per-hole bars, one per
// month, read as another golf app's sound-wave strips; the founder asked
// for a film that looks less like that app's).
// One column per month from the first month played to the last (a month
// with no golf in between keeps its place, empty), each round a block
// stacked on its month, as tall as its strokes, the biggest at the bottom.
// A one-month year: one column per round in date order (a few rounds per
// column past 12). No per-hole scores and no course names: the blocks are
// the rounds' totals, by month (Privacy 3.6: "your shots, rounds and holes,
// by month").

const byStrokes = (a, b) => b - a

export function shotColumns(film) {
  const rounds = film.rounds
  const months = [...new Set(rounds.map((r) => r.month))].sort((a, b) => a - b)
  if (months.length >= 2) {
    const columns = []
    for (let m = months[0]; m <= months[months.length - 1]; m++) {
      const here = rounds.filter((r) => r.month === m).map(drawnStrokes).sort(byStrokes)
      columns.push({ label: monthRowLabel(m), month: m, fact: here.length ? `month:${m}` : null, rounds: here })
    }
    return { mode: 'months', months: months.length, columns }
  }
  const per = Math.ceil(rounds.length / 12)
  const columns = []
  for (let i = 0; i < rounds.length; i += per) {
    columns.push({ label: null, month: months[0], fact: i === 0 ? `month:${months[0]}` : null, rounds: rounds.slice(i, i + per).map(drawnStrokes) })
  }
  return { mode: 'rounds', months: 1, columns }
}

// The lite film knows each month's number of rounds, not their strokes:
// every block is the same height (the year's strokes over its rounds)
function liteColumns(film) {
  const played = film.monthRounds.map((n, i) => (n > 0 ? i + 1 : null)).filter(Boolean)
  if (!played.length) return null
  const each = film.totals.rounds > 0 ? film.totals.shots / film.totals.rounds : 1
  const columns = []
  for (let m = played[0]; m <= played[played.length - 1]; m++) {
    const n = film.monthRounds[m - 1]
    columns.push({ label: monthRowLabel(m), month: m, fact: n > 0 ? `month:${m}` : null, rounds: Array.from({ length: n }, () => each) })
  }
  return { mode: 'lite', months: played.length, columns }
}

function planShots(film) {
  if (film.lite ? film.totals.rounds < 2 : film.rounds.length < 2) return null
  const shape = film.lite ? liteColumns(film) : shotColumns(film)
  if (!shape) return null
  const facts = [`shots:${film.totals.shots}`, `rounds:${film.totals.rounds}`, `holes:${film.totals.holes}`]
  shape.columns.forEach((c) => { if (c.fact && !facts.includes(c.fact)) facts.push(c.fact) })
  return {
    id: 'shots',
    variant: shape.mode,
    settle: 4.9,
    facts,
    heroFact: `shots:${film.totals.shots}`,
    caption: captionShots(film.totals.shots, film.totals.rounds, film.totals.holes),
    data: {
      mode: shape.mode,
      shots: film.totals.shots,
      shotsText: formatCount(film.totals.shots),
      unit: SHOTS_UNIT,
      unitOne: SHOT_UNIT,
      footer: shotsFooter(film.totals.rounds, shape.months, shape.mode === 'rounds' ? monthLong(shape.columns[0].month) : null),
      columns: shape.columns.map(({ label, rounds }) => ({ label, rounds })),
      watermark: watermark(film),
    },
  }
}

// ---- B3 Best round ------------------------------------------------------------------

function planBest(film) {
  const b = film.best
  if (!b || !b.hero) return null
  const hero = b.hero
  const course = hero.displayName || null
  const date = hero.on ? dayLabel(hero.on) : null
  const card = b.hasCard && !film.lite ? cardBlocks(hero.scores, hero.pars, { notation: b.notation, parTotals: b.toPar !== null }) : null
  const facts = [`score:${hero.id}`]
  if (course) facts.push(`course:${hero.id}`)
  if (date) facts.push(`date:${hero.id}`)
  if (card) facts.push(`card:${hero.id}`)
  if (b.toPar) facts.push(`topar:${hero.id}`)
  if (b.tag) facts.push(`tag:${b.tag}`)
  if (b.dogChip) facts.push(`dog:${hero.id}`)
  let settle = 2.2
  if (card) {
    const lastPrint = 1.5 + 0.17 * Math.max(0, card.printed - 1) + 0.12
    settle = Math.max(5.1, lastPrint + 0.35)
  }
  return {
    id: 'best',
    variant: card ? 'card' : 'nocard',
    settle,
    private: hero.private === true,
    facts,
    heroFact: `score:${hero.id}`,
    caption: captionBest({
      eyebrow: b.eyebrow, score: hero.score, toPar: b.toPar, tag: b.tag, course, dateLong: hero.on ? dayLong(hero.on) : null,
    }),
    data: {
      eyebrow: b.eyebrow,
      score: String(hero.score),
      toPar: b.toPar,
      tag: b.tag,
      course,
      date,
      chip: b.dogChip,
      outIn: !card && b.outIn ? { out: `${OUT} ${hero.f9}`, in: `${IN} ${hero.b9}` } : null,
      card: card ? card.blocks : null,
      watermark: watermark(film),
    },
  }
}

// ---- B4 Birdies / Pars ----------------------------------------------------------------

// The birdie cells' clock (founder feedback round 1: a whole grid landed
// in 2.4 s, the count ran with it, and the finished grid held 1.8 s). Up
// to 13 cells land 0.34 s apart (under 3 a second; the 13th by 5.2 s);
// with 14 or more, the first six keep that pace and every one after the
// sixth lands at one faster pace, so the last starts by 4.9 s and has
// landed by 5.4 s (0.325 s apart at 14 cells, 0.19 s at 20). The
// hole-of-the-year line is fully in 0.7 s after the last cell, and the
// finished grid holds at least 3 s before the cross-fade: the beat is
// 6.5 s (2 cells) to 9.5 s (14 or more).
export const BIRDIE_PACE = Object.freeze({ first: 0.6, step: 0.34, slow: 6, span: 4.3, hold: 3.0, minDur: 6.5 })

export function birdieTiming(cells) {
  const n = Math.max(1, Math.floor(cells) || 1)
  const { first, step, slow, span, hold, minDur } = BIRDIE_PACE
  const slowGaps = Math.min(n - 1, slow - 1)
  const fastGaps = n - 1 - slowGaps
  const fast = fastGaps > 0 ? Math.min(step, (span - slowGaps * step) / fastGaps) : step
  const starts = Array.from({ length: n }, (_, k) => r2(first + Math.min(k, slowGaps) * step + Math.max(0, k - slowGaps) * fast))
  const lastEnd = starts[n - 1] + 0.5
  const ringAt = lastEnd + 0.15
  const lineAt = lastEnd + 0.3
  const settle = lineAt + 0.4
  const dur = Math.max(minDur, Math.ceil((settle + hold + XF) * 10 - 1e-6) / 10)
  return { step, fast, starts, lastEnd, ringAt, lineAt, settle, dur }
}

// The unit for each count on the way up, one per cell landing: the cells
// landed so far, as B4 names them ("1 birdie", "2 birdies", then "3
// birdies & eagles" once an eagle has landed); the "+N more" cell adds the
// rest. `hidePrivate` (the share film, when the year mixes kinds): a private
// round's cell counts as a birdie on the way up, so the moment the unit
// changes never tells which private hole was the eagle (Privacy 3.6: a
// private round's birdies show by hole number only); the true unit comes
// with the last cell. (A year of one kind names that kind all the way: it
// says nothing about any one cell.)
export function countUnits(cells, { hidePrivate = false } = {}) {
  const c = { birdies: 0, eagles: 0, aces: 0 }
  const out = []
  for (const cell of cells) {
    if (cell.more) break
    const kind = hidePrivate && cell.private ? 'birdie' : cell.kind
    if (kind === 'ace') c.aces += 1
    else if (kind === 'eagle') c.eagles += 1
    else c.birdies += 1
    out.push(underParUnit(c))
  }
  return out
}

// The `one` layout's second line: par and yards, without repeating what the
// hole-of-year line already says ("Birdie on a par 4", then not "Par 4")
function oneLine2(line, hero) {
  const yards = Number.isInteger(hero.yards) ? hero.yards : null
  if (!new RegExp(`\\bpar ${hero.par}\\b`).test(line || '')) return parYardsLine(hero.par, yards)
  return yards !== null && !/yard/.test(line) ? `${yards} yards` : null
}

function planBirdies(film) {
  if (film.lite) {
    const c = film.holes.counts
    if (!(c.birdies >= 1)) return null
    return {
      id: 'birdies',
      variant: 'lite',
      settle: 2.6,
      facts: [`underpar:${c.birdies}`],
      heroFact: `underpar:${c.birdies}`,
      caption: captionBirdiesLite(c.birdies),
      data: {
        n: c.birdies,
        nText: formatCount(c.birdies),
        unit: c.birdies === 1 ? 'birdie' : 'birdies',
        circles: Math.min(c.birdies, 12),
        watermark: watermark(film),
      },
    }
  }
  const { underPar, counts, heroIndex, parsRows, mostParsInRound } = film.holes
  const n = underPar.length
  if (n >= 1) {
    const hero = underPar[heroIndex ?? 0]
    // Shared, a private hole of the year says what it was, never its par
    // ("Birdie", not "Birdie on a par 4"; final pass round 3)
    const bare = film.audience === 'share' && hero.private === true
    const line = bare ? privateHoleLine(hero) : holeOfYearLine(hero)
    const unit = underParUnit(counts)
    const including = includingAces(counts)
    const facts = [`underpar:${n}`]
    if (n === 1) {
      // Shared, one private hole: "1 birdie" already says what it was, so
      // no line under it ("1 birdie ... Birdie" read twice; final pass
      // round 4); an albatross still says so (its unit is "eagle")
      const shown = bare && !(hero.kind === 'eagle' && hero.albatross === true) ? null : line
      facts.push(`hole:${hero.roundId}:${hero.slot}`)
      if (shown) facts.push(`holeline:${shown}`)
      return {
        id: 'birdies',
        variant: 'one',
        settle: 3.8,
        private: hero.private === true && !!(hero.clubShort || hero.month),
        facts,
        heroFact: `underpar:${n}`,
        caption: captionBirdies({ n, unit, line: shown }),
        data: {
          n,
          nText: '1',
          unit,
          including,
          label: holeCapsLabel(hero.hole, hero.clubShort),
          hole: String(hero.hole),
          kind: hero.kind,
          albatross: hero.albatross === true,
          line1: shown,
          line2: bare ? null : oneLine2(line, hero),
          line3: hero.month ? monthLong(hero.month) : null,
          yards: Number.isInteger(hero.yards) ? hero.yards : null,
          watermark: watermark(film),
        },
      }
    }
    // Shared, a private birdie in a year of birdies only: the line would be
    // "Birdie" under "2 birdies" (and "2 birdies. Birdie." read out), so
    // there is none; "Eagle", "Albatross" and "Hole in one" still say what
    // it was (final pass round 5)
    const gridLine = bare && hero.kind === 'birdie' && unit === 'birdies' ? null : line
    const variant = n <= 6 ? 'few' : 'grid'
    // More than 20: 19 cells and '+N more'. The hole of the year is always
    // one of the 19 (the first 18 and it, still in round order), so the
    // line under the grid never describes a hole that isn't drawn (final
    // pass round 3: an ace after the 19th birdie of the year went into
    // '+N more'); it is marked by identity, not by its place in `drawn`
    const drawn = n <= 20 ? underPar
      : (heroIndex ?? 0) < 19 ? underPar.slice(0, 19)
        : [...underPar.slice(0, 18), hero]
    const cells = drawn.map((h) => ({
      hole: String(h.hole),
      club: h.clubShort || null,
      month: n <= 12 && h.month ? monthShort(h.month) : null,
      hero: h === hero,
      kind: h.kind,
      private: h.private === true,
    }))
    if (n > 20) cells.push({ more: moreCell(n - 19) })
    drawn.forEach((h) => facts.push(`hole:${h.roundId}:${h.slot}`))
    if (gridLine) facts.push(`holeline:${gridLine}`)
    const yardsSuffix = gridLine && variant === 'few' && Number.isInteger(hero.yards) && !/yard/.test(gridLine) ? ` · ${hero.yards} yards` : null
    const timing = birdieTiming(cells.length)
    // (a year of more than one kind: "birdies & eagles")
    const mixedKinds = [counts.birdies, counts.eagles, counts.aces].filter((k) => k > 0).length > 1
    return {
      id: 'birdies',
      variant,
      dur: timing.dur,
      settle: r2(timing.settle),
      private: cells.some((c) => c.private && (c.club || c.month)),
      facts,
      heroFact: `underpar:${n}`,
      caption: captionBirdies({ n, unit, line: gridLine }),
      data: {
        n,
        nText: formatCount(n),
        unit,
        units: countUnits(cells, { hidePrivate: film.audience === 'share' && mixedKinds }),
        including,
        cells,
        line: gridLine,
        yardsSuffix,
        watermark: watermark(film),
      },
    }
  }
  if (counts.pars >= 5 && parsRows.length) {
    // One club down three rows reads as a list, not a grid (and, shared, as
    // "where he plays lately"): ROUND n on every row then. Shared,
    // a private round's row has no name, so with one of them every row is
    // ROUND n (a club's name over ROUND 4 read oddly; final pass round 3)
    const perLabel = new Map()
    parsRows.forEach((p) => { if (p.label) perLabel.set(p.label, (perLabel.get(p.label) || 0) + 1) })
    const named = ![...perLabel.values()].some((k) => k >= 3)
      && !(film.audience === 'share' && parsRows.some((p) => p.private))
    const rows = parsRows.map((p) => ({ label: (named && p.label) || roundLabel(p.roundNo), pars: Math.min(18, p.pars), private: p.private === true }))
    return {
      id: 'birdies',
      variant: 'pars',
      settle: 3.8,
      private: named && parsRows.some((p) => p.private && p.label),
      facts: [`pars:${counts.pars}`, ...parsRows.map((p) => `parsrow:${p.roundId}`)],
      heroFact: `pars:${counts.pars}`,
      caption: captionPars(counts.pars),
      data: {
        p: counts.pars,
        pText: formatCount(counts.pars),
        unit: PARS_UNIT,
        unitOne: PAR_UNIT,
        mostLine: mostParsInRound ? mostParsLine(mostParsInRound) : null,
        rows: rows.map(({ label, pars }) => ({ label, pars })),
        watermark: watermark(film),
      },
    }
  }
  return null
}

// ---- B5 Courses --------------------------------------------------------------------------

// The list's rows come in 0.15 s apart, each bar growing in 0.5 s
export function tilesTiming(tiles) {
  let lastEnd = 0.5
  tiles.forEach((t, k) => {
    lastEnd = Math.max(lastEnd, 0.5 + 0.15 * k + 0.5)
  })
  const captionAt = Math.max(2.6, lastEnd + 0.2)
  return { lastEnd, captionAt, settle: captionAt + 0.4 }
}

export function oneTiming(h) {
  if (!h) return { lastBarEnd: 1.0, lineAt: 1.2, countAt: 1.4, settle: 1.8 }
  const lastBarEnd = 0.7 + 0.08 * (h - 1) + 0.3
  return { lastBarEnd, lineAt: lastBarEnd + 0.2, countAt: lastBarEnd + 0.4, settle: lastBarEnd + 0.8 }
}

const skylineView = (s) => (s ? { kind: s.kind, values: s.values.slice(), holes: s.holes } : null)

function planCourses(film) {
  if (film.lite) {
    if (!(film.clubsTotal >= 2)) return null
    return {
      id: 'courses',
      variant: 'lite',
      settle: 1.0,
      facts: [`clubs:${film.clubsTotal}`],
      heroFact: `clubs:${film.clubsTotal}`,
      caption: captionCoursesLite(film.clubsTotal),
      data: { title: coursesTitle(film.clubsTotal), n: film.clubsTotal, watermark: watermark(film) },
    }
  }
  const n = film.clubsTotal
  if (n >= 2) {
    const visible = film.clubs.filter((c) => !c.privateOnly || film.audience !== 'share')
    const shownClubs = n > 12 ? visible.slice(0, 11) : visible.slice(0, 12)
    // Share, every club private-only: no tile, no state, only the title on an
    // empty frame for 6 s. Leave the part out (the end card still counts them)
    if (shownClubs.length === 0) return null
    // One row of the list per club: its name, its rounds ("14 rounds") and,
    // as a number, the length of its bar (the club's holes are no longer
    // drawn here, only on the one-club card)
    const tiles = shownClubs.map((c) => ({
      name: c.short || null,
      count: tileCount(c.rounds),
      rounds: c.rounds,
    }))
    if (n > 12) tiles.push({ more: moreCell(n - 11) })
    const facts = [`clubs:${n}`]
    shownClubs.forEach((c) => {
      facts.push(`club:${c.clubKey}`, `clubrounds:${c.clubKey}:${c.rounds}`)
    })
    if (film.states.onlyCode) facts.push(`state:${film.states.onlyCode}`)
    else if (film.states.count >= 2) facts.push(`states:${film.states.count}`)
    const timing = tilesTiming(tiles)
    return {
      id: 'courses',
      variant: 'tiles',
      settle: r2(timing.settle),
      private: shownClubs.some((c) => c.privateOnly),
      facts,
      heroFact: `clubs:${n}`,
      caption: captionCoursesTiles({
        n,
        states: film.states,
        named: shownClubs.filter((c) => c.short).map((c) => ({ name: c.short, k: c.rounds })),
      }),
      data: {
        n,
        title: coursesTitle(n),
        statesLine: statesLine(film.states),
        tiles,
        watermark: watermark(film),
      },
    }
  }
  if (n === 1 && film.clubs.length >= 1) {
    const c = film.clubs[0]
    const nameShown = !!c.short
    const stateText = c.state && !c.abroad ? stateName(c.state) : null
    const title = nameShown ? c.short : stateText
    if (!title) return null
    if (nameShown && !c.skyline && !stateText) return null
    const titleIsState = !nameShown
    const sky = c.skyline
    const h = sky ? sky.values.length : null
    const yards = sky && sky.kind === 'yards' ? sky.totalYards : null
    const facts = [titleIsState ? `state:${c.state}` : `club:${c.clubKey}`]
    if (stateText && !titleIsState) facts.push(`state:${c.state}`)
    if (sky) facts.push(`skyline:${sky.courseKey}`)
    const count = oneCountLine(c.rounds)
    if (count) facts.push(`clubrounds:${c.clubKey}:${c.rounds}`)
    return {
      id: 'courses',
      variant: 'one',
      settle: r2(oneTiming(h).settle),
      private: c.privateOnly === true,
      facts,
      heroFact: facts[0],
      caption: captionCoursesOne({ title, stateCode: stateText ? c.state : null, titleIsState, h, yards }),
      data: {
        title,
        titleIsState,
        stateLine: stateText && !titleIsState ? `In ${stateText}` : null,
        skyline: skylineView(sky),
        numbers: sky ? sky.values.map((_, i) => String(i + 1)) : [],
        line: sky ? oneHolesLine(h, yards) : null,
        count,
        watermark: watermark(film),
      },
    }
  }
  return null
}

// ---- Map ---------------------------------------------------------------------------------

function planMap(film) {
  const m = film.map
  if (!m || film.lite) return null
  const byKey = new Map(m.pins.map((p) => [p.clubKey, p]))
  const stops = m.stops.map((s) => {
    const p = byKey.get(s.clubKey)
    return {
      lat: p.lat,
      lng: p.lng,
      clubKey: s.clubKey,
      caption: m.captions && s.short && s.on ? replayCaption(dayLabel(s.on), s.short) : null,
    }
  })
  const endLine = m.farthest
    ? farthestText(m.farthest)
    : m.within25 ? within25Line(m.within25.k, m.within25.ofShort) : null
  const endParts = m.farthest ? farthestParts(m.farthest) : null
  // The clubs the end line names: the map names them first after the most
  // played, where they have room (beats/map.js)
  const endKeys = m.farthest ? [m.farthest.fromKey, m.farthest.clubKey].filter(Boolean)
    : m.within25 ? [m.pins[0].clubKey] : []
  const facts = [`map:${m.pins.length}`, ...m.pins.map((p) => `pin:${p.clubKey}`)]
  if (m.captions) m.stops.forEach((s) => facts.push(`stop:${s.roundId}`))
  if (m.farthest) facts.push(`farthest:${m.farthest.clubKey}`)
  else if (m.within25) facts.push(`within:${m.within25.k}`)
  // The camera (mapTour.js): the whole map, then each arc in a view where it
  // reads, then the whole map again for the end line; it sets the length
  const tour = planTour(m.pins, stops, m.scope, { xf: XF, minDur: BEAT_DURATIONS.map[m.scope] || 8.0, maxDur: MAP_MAX_DUR })
  return {
    id: 'map',
    variant: m.scope,
    dur: tour.dur,
    settle: r2(tour.endAt + 0.4),
    private: m.private === true,
    facts,
    heroFact: `map:${m.pins.length}`,
    caption: captionMap({ states: film.states, farthest: m.farthest, within25: m.farthest ? null : m.within25 }),
    data: {
      scope: m.scope,
      title: coursesTitle(film.clubsTotal),
      pins: m.pins.map((p) => ({
        clubKey: p.clubKey,
        lat: p.lat,
        lng: p.lng,
        label: m.labels ? p.short : null,
        state: p.state || null,
        big: m.mostPlayedKey === p.clubKey,
      })),
      stops,
      tour,
      endLine,
      endParts,
      endKeys,
      watermark: watermark(film),
    },
  }
}

// ---- B6 Handicap ----------------------------------------------------------------------------

const dayNumber = (s) => {
  const [y, mo, d] = String(s).split('-').map(Number)
  return Date.UTC(y, mo - 1, d) / 86400000
}

const monthNumber = (ym) => {
  const [y, m] = String(ym).split('-').map(Number)
  return y * 12 + (m - 1)
}
const pointMonth = (p) => (p.on ? monthOf(p.on) : Number(String(p.month).slice(5, 7)) || null)

// Where each chart point sits across the box, 0 (first) to 1 (last). The
// app film places points by day (SPEC 2.7). The share film knows only each
// point's month (audience.js): a month's points are spread evenly across
// it, and the 1 January start sits at the year's left edge, so nothing a
// viewer measures off the video gives back the day of a round (or its
// weekday). Months are absolute, so a January film day after the year
// still sits after December.
export function chartXs(series) {
  const n = series.length
  if (n < 2) return series.map(() => 0)
  if (series.every((p) => typeof p.on === 'string')) {
    const d0 = dayNumber(series[0].on)
    const span = Math.max(1, dayNumber(series[n - 1].on) - d0)
    return series.map((p) => (dayNumber(p.on) - d0) / span)
  }
  const perMonth = new Map()
  series.forEach((p) => { if (!p.start) perMonth.set(p.month, (perMonth.get(p.month) || 0) + 1) })
  const seen = new Map()
  const pos = series.map((p) => {
    const m = monthNumber(p.month)
    if (p.start) return m
    const j = seen.get(p.month) || 0
    seen.set(p.month, j + 1)
    return m + (j + 0.5) / perMonth.get(p.month)
  })
  if (!pos.every(Number.isFinite)) return series.map((_, i) => i / (n - 1))
  const span = Math.max(1e-6, pos[n - 1] - pos[0])
  return pos.map((v) => (v - pos[0]) / span)
}

function planHandicap(film) {
  const h = film.handicap
  if (!h || !h.kind || h.end === null) return null
  const chart = h.chart === true && !film.lite && h.series.length >= 2
  const facts = [`index:${formatIndex(h.end)}`]
  if ((h.kind === 'down' || h.kind === 'up') && h.delta !== null) facts.push(`delta:${h.delta.toFixed(1)}`)
  if (chart) facts.push('series')
  const showLow = chart && h.showLow
  if (showLow) facts.push(`low:${formatIndex(h.low)}`)
  const line = handicapLine(h)
  if (h.kind === 'first' && Number.isInteger(h.firstRounds)) facts.push(`built:${h.firstRounds}`)
  let chartData = null
  if (chart) {
    const xs = chartXs(h.series)
    let lowIdx = 0
    h.series.forEach((p, i) => { if (p.index < h.series[lowIdx].index) lowIdx = i })
    chartData = {
      points: h.series.map((p, i) => ({ x: xs[i], index: p.index })),
      lowIdx,
      startLabel: formatIndex(h.start),
      endLabel: formatIndex(h.end),
      firstMonth: chartMonthLabel(pointMonth(h.series[0])),
      lastMonth: chartMonthLabel(pointMonth(h.series[h.series.length - 1])),
      lowLabel: showLow ? lowLabel(h.low) : null,
    }
  }
  return {
    id: 'handicap',
    variant: h.kind,
    dur: chart ? BEAT_DURATIONS.handicap.chart : BEAT_DURATIONS.handicap.short,
    settle: chart ? 3.8 : 2.0,
    facts,
    heroFact: `index:${formatIndex(h.end)}`,
    caption: captionHandicap(h),
    data: {
      kind: h.kind,
      big: formatIndex(h.end),
      unit: h.kind === 'first' ? UNIT_FIRST : UNIT_INDEX,
      line,
      lineAccent: h.kind === 'down',
      chart: chartData,
      watermark: watermark(film),
    },
  }
}

// ---- B7 End card -----------------------------------------------------------------------------

// The stat cells, up to six, in reading order: { label, value, extra } and,
// for a count, `count` and the singular `labelOne` (withCounts). Where they
// go is the end card's (film/beats/end.js endTiles: tiles filling the room
// between the header card and the link). The season print band that sat
// there (every round, every stroke) read as TV static and is gone (founder
// feedback round 1).
export function endCells(film, beats) {
  const has = (id) => beats.find((b) => b.id === id)
  const cells = []
  const add = (label, value, extra = null) => cells.push({ label, value, extra })
  const rounds = film.totals.rounds
  const best = has('best')
  if (best) {
    const eyebrow = best.data.eyebrow
    add(eyebrow === EYEBROW_BEST ? CELL.BEST_ROUND : eyebrow === EYEBROW_NINE ? CELL.BEST_NINE : CELL.MY_ROUND, best.data.score)
  }
  if (rounds >= 2) add(CELL.HOLES, formatCount(film.totals.holes))
  const c = film.holes.counts
  const under = film.lite ? c.birdies : film.holes.underPar.length
  // (v2: the unit B4 says, e.g. BIRDIES & EAGLES; lite: v1's birdie count)
  if (under >= 1) add(film.lite ? (under === 1 ? CELL.BIRDIE : CELL.BIRDIES) : underParCell(c), formatCount(under))
  else if (c.pars >= 5) add(CELL.PARS, formatCount(c.pars))
  if (film.clubsTotal >= 2) add(CELL.COURSES, formatCount(film.clubsTotal))
  const hcp = has('handicap')
  if (hcp) {
    const h = film.handicap
    add(CELL.HANDICAP, formatIndex(h.end), h.kind === 'down' && h.delta !== null ? downArrow(h.delta) : null)
  }
  if (rounds >= 2) add(CELL.SHOTS, formatCount(film.totals.shots))
  // One round with no best-round beat (the lite film's 12-hole round, say):
  // its holes and strokes, so the poster is never a header over an empty
  // band (a single round is its own best: its numbers may show)
  if (rounds === 1 && !best) {
    if (film.totals.holes > 0) add(CELL.HOLES, formatCount(film.totals.holes))
    if (film.totals.shots > 0) add(CELL.SHOTS, formatCount(film.totals.shots))
  }
  if (rounds >= 3 && cells.length < 4) add(CELL.ROUNDS, formatCount(rounds))
  // (the golfer's own film only: a Dogleg Score moves with a private
  // round's day or course, so the shared film has none. shareSafe.js
  // already drops every chip and score; this is a second lock)
  if (film.audience !== 'share' && cells.length < 2 && best && best.data.chip) {
    const dog = film.best.hero.dog
    if (Number.isFinite(dog)) add(CELL.DOGLEG_SCORE, dog.toFixed(1))
  }
  return cells.slice(0, 6)
}

// Which cells count up (their numbers run 1, 2, 3 ... to the total, the
// label singular at 1): whole counts of 2 or more whose label has a
// singular. Scores, indexes and BIRDIES & EAGLES fade in whole.
const COUNTED = new Set([CELL.HOLES, CELL.BIRDIES, 'EAGLES', 'HOLES IN ONE', CELL.PARS, CELL.COURSES, CELL.SHOTS, CELL.ROUNDS])
function withCounts(cells) {
  return cells.map((c) => {
    const n = Number(String(c.value).replace(/,/g, ''))
    const counts = COUNTED.has(c.label) && Number.isInteger(n) && n >= 2 && cellLabelOne(c.label)
    return counts ? { ...c, count: n, labelOne: cellLabelOne(c.label) } : { ...c, count: null, labelOne: null }
  })
}

function planEnd(film, beats) {
  const cells = withCounts(endCells(film, beats))
  const link = printedInviteLink(film.username, 'recap') || SITE
  return {
    id: 'end',
    variant: 'default',
    settle: 2.5,
    facts: [`end:${film.year}`],
    heroFact: `end:${film.year}`,
    caption: captionEnd(film.year, printedInviteLink(film.username, 'recap')),
    data: {
      year: String(film.year),
      handle: handle(film.username),
      brand: BRAND,
      soFar: film.complete ? null : soFarLine(film.year),
      cells,
      cta: { line1: CTA_LINE, line2: link },
    },
  }
}

// ---- My year in photos -------------------------------------------------------------------------
//
// The golfer's round photos as a scrapbook page (film/beats/photos.js), just
// before the end card: small prints around the page, oldest first, and the
// best round's photo as the big print in the middle with its score, "Best
// round" and its day (the best round part's own words). No course name is
// ever drawn, so "Course names" changes nothing here. The film it is
// planned from decides which photos may show (recap/photos.js): the share
// film has only photos of rounds that aren't private, none with "Photos"
// off. How many photos (`n`, at most PHOTOS.max) comes from fitPhotos.

function planPhotos(film, pool, n) {
  const picked = pickPhotos(pool, { max: n })
  if (!picked) return null
  const b = film.best
  const bestId = pool.bestId && picked.some((r) => r.id === pool.bestId) ? pool.bestId : null
  const hero = bestId ? b.hero : null
  const best = hero ? {
    score: String(hero.score), label: b.eyebrow, date: hero.on ? dayLabel(hero.on) : null, dateLong: hero.on ? dayLong(hero.on) : null,
  } : null
  const timing = photosTiming(picked.length, !!best)
  // (`monthName`: the caption's words; the page writes `month`)
  const items = picked.map((r) => ({ id: r.id, url: r.photo, month: monthShort(r.month), monthName: monthLong(r.month), best: r.id === bestId }))
  const facts = [`photos:${items.length}`, ...picked.map((r) => `photo:${r.id}`)]
  return {
    id: 'photos',
    variant: 'pile',
    dur: timing.dur,
    settle: timing.settle,
    private: picked.some((r) => r.private === true),
    facts,
    heroFact: `photos:${items.length}`,
    // (the photos it will show; prepare says it again from the photos that
    // loaded, photosCaption, and FilmView uses that one)
    caption: photosCaption(items, best),
    data: {
      title: PHOTOS_TITLE,
      items,
      best,
      timing,
      watermark: watermark(film),
    },
  }
}

// The photos part goes in just before the end card, after every other part
// is planned (and after DROP_ORDER, which it is not in): it never pushes
// another part out or makes one shorter, and without it the film is exactly
// as it was. Up to PHOTOS.max photos (photos.js pickPhotos). The longest
// film there can be still has room for all nine (contracts.js CAPS: 51.85 s
// without the part, 57.35 s with it), so the fewer-photos steps below never
// run with today's lengths: they only keep the cap should a part grow
// later. With fewer than PHOTOS.min photos that fit, no part.
// Returns the beats with the part, or null.
function fitPhotos(film, beats, cap, endDur) {
  const pool = photoPool(film)
  if (!pool) return null
  for (let n = Math.min(PHOTOS.max, pool.rounds.length); n >= PHOTOS.min; n--) {
    const photos = planPhotos(film, pool, n)
    if (!photos) return null
    const list = [...beats, photos]
    if (retime([...list, { dur: endDur }]) <= cap + 1e-9) return list
  }
  return null
}

// ---- The planner ------------------------------------------------------------------------------

const BUILDERS = {
  cover: planCover,
  shots: planShots,
  best: planBest,
  birdies: planBirdies,
  courses: planCourses,
  map: planMap,
  handicap: planHandicap,
}

function durationOf(b) {
  if (b.dur) return b.dur
  return BEAT_DURATIONS[b.id][b.variant]
}

function retime(beats) {
  let t = 0
  beats.forEach((b, i) => {
    b.start = i === 0 ? 0 : r2(t)
    t = b.start + b.dur - XF
  })
  const last = beats[beats.length - 1]
  return last ? r2(last.start + last.dur) : 0
}

export function planFilm(film, { audience = 'app', reducedMotion = false, exclude = [] } = {}) {
  const blocked = (exclude || []).filter((id) => CANNOT_EXCLUDE.includes(id))
  if (blocked.length) throw cannotExclude(blocked)
  const skip = new Set(exclude || [])
  const aud = audience === 'share' ? 'share' : 'app'
  // The privacy boundary: a share plan (video, poster, preview) can only be
  // made from a film that went through forAudience(film, 'share', toggles)
  if (aud === 'share' && film.audience !== 'share') {
    const err = new Error('A share plan needs the share film (forAudience)')
    err.name = 'NotShareFilm'
    throw err
  }

  let beats = []
  for (const id of BEAT_ORDER) {
    // (the photos part is fitted last, into the room left: fitPhotos)
    if (id === 'end' || id === 'photos' || skip.has(id)) continue
    const b = BUILDERS[id](film, aud)
    if (!b) continue
    b.dur = durationOf(b)
    beats.push(b)
  }
  // B2's line ("8 rounds in 5 months") is fully in from 4.9 s; the best
  // round's wipe holds the part at full alpha until WIPE into B3. With
  // another part next (the lite film's share has no best round and goes on
  // to the handicap) it faded out WIPE sooner, after about 1.25 s: the part
  // then runs WIPE longer, so the line reads as long either way (review of
  // the share-safe rule, round 1). (The best round part is never dropped.)
  const shotsAt = beats.findIndex((b) => b.id === 'shots')
  if (shotsAt >= 0 && beats[shotsAt + 1]?.id !== 'best') beats[shotsAt].dur = r2(beats[shotsAt].dur + WIPE)
  const endDur = BEAT_DURATIONS.end.default
  const cap = CAPS[aud]
  let total = retime([...beats, { dur: endDur }])
  for (const id of DROP_ORDER) {
    if (total <= cap + 1e-9) break
    if (beats.some((b) => b.id === id)) {
      beats = beats.filter((b) => b.id !== id)
      total = retime([...beats, { dur: endDur }])
    }
  }
  if (!skip.has('photos')) {
    const withPhotos = fitPhotos(film, beats, cap, endDur)
    if (withPhotos) beats = withPhotos
  }
  const end = planEnd(film, beats)
  end.dur = endDur
  beats.push(end)
  total = retime(beats)

  beats = beats.map((b) => ({
    id: b.id,
    variant: b.variant,
    start: b.start,
    dur: b.dur,
    settle: r2(b.settle),
    facts: b.facts,
    heroFact: b.heroFact,
    caption: b.caption,
    appOnly: false,
    private: aud === 'app' ? b.private === true : false,
    data: b.data,
  }))

  const toggles = aud === 'share' ? (film.toggles || null) : null
  return {
    audience: aud,
    year: film.year,
    lite: film.lite === true,
    reducedMotion: reducedMotion === true,
    beats,
    total,
    captions: beats.map((b) => b.caption),
    toggles,
    signature: JSON.stringify({
      audience: aud,
      lite: film.lite === true,
      beats: beats.map((b) => `${b.id}:${b.variant}`),
      toggles,
    }),
  }
}

// What the handicap beat says: its kind, number, line and the chart's
// labels. The shared one can say something else (audience.js shareHandicap:
// without a 1 January index it is a first handicap), and the golfer must
// not find that out from the video (final pass round 4).
// What the shared chart simply leaves out is not counted, as elsewhere in
// the film (the course names a switch takes off a beat are no chip either):
// its points (the shared chart's month-end points are the same season at a
// coarser step, with the same labels) and the season low (the shared film
// has none, final pass round 5; counting it would mark nearly every chart
// with a low). A shared chart that states another start, end or month
// still counts.
const handicapSays = (b) => JSON.stringify([
  b.variant, b.caption, b.data.big, b.data.unit, b.data.line,
  b.data.chart ? [b.data.chart.startLabel, b.data.chart.endLabel, b.data.chart.firstMonth, b.data.chart.lastMonth] : null,
])

// What the end card says: its cells (label, number, the small ↓ change).
// The shared one can differ: a first handicap without the app film's
// "↓7.0", no HANDICAP cell with "Your handicap" off, no Dogleg Score
// (final pass round 5; since the share-safe rule, never one), only the
// courses with public rounds
const endSays = (b) => JSON.stringify((b.data.cells || []).map((c) => [c.label, c.value, c.extra ?? null]))

// What the best round says: its eyebrow, score, to-par, milestone tag,
// date and Dogleg Score chip. The shared one's tag is only what its score
// says (shareSafe.js: never a badge's "First time under 80", "Personal
// best" or "Course best"), so the golfer is told when the video says
// another one; a public best round keeps its date in every share, so a
// shared best round without the app's date (another round, or one shared
// with its score alone) is told too. The shared one never has a Dogleg
// Score chip, so a best round part that shows one in the app is marked
// too: the end card's DOGLEG SCORE cell already was, and a golfer who
// checks the marks should learn that the video leaves it out (review of
// the share-safe rule, round 1). The course a switch takes off doesn't
// count
const bestSays = (b) => JSON.stringify([b.data.eyebrow, b.data.score, b.data.toPar, b.data.tag, b.data.date, b.data.chip ?? null])

// What the photos part shows: which photos (and their months), and the big
// print's score, words and day. A shared part of other photos (a private
// round's left out, fewer photos in a shorter video) is told
const photosSays = (b) => JSON.stringify([b.data.items.map((i) => [i.id, i.month, i.best]), b.data.best])

// App beats the golfer won't see in the video, or will see differently:
// app-only, a private detail (the photos part: a private round's photo),
// not in the share plan at all (the photos part with "Photos" off), drawn
// another way there (another variant: a year of more than 150 rounds shares the
// lite film's shots part, every block the year's average, where the app
// stacks its newest 150 rounds; review of the share-safe rule, round 1),
// or a handicap beat, a best round or an end card that says something
// else there
export function notInVideo(appPlan, sharePlan) {
  const shared = new Map((sharePlan?.beats || []).map((b) => [b.id, b]))
  const out = new Set()
  for (const b of appPlan?.beats || []) {
    const s = shared.get(b.id)
    if (b.appOnly || b.private || !s) out.add(b.id)
    else if (b.variant !== s.variant) out.add(b.id)
    else if (b.id === 'handicap' && handicapSays(b) !== handicapSays(s)) out.add(b.id)
    else if (b.id === 'best' && bestSays(b) !== bestSays(s)) out.add(b.id)
    else if (b.id === 'end' && endSays(b) !== endSays(s)) out.add(b.id)
    else if (b.id === 'photos' && photosSays(b) !== photosSays(s)) out.add(b.id)
  }
  return out
}

export default planFilm
