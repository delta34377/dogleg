import {
  HOLE_SQUARES, holeSquare, emojiGrid, groupChatHeadline, buildGroupChatText,
} from './emojiScorecard'

const PARS_18 = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4] // par 72
const SHARE_URL = 'https://dogleg.io/rounds/ABC123'

// An 18-hole round, hole by hole: 80 (40 + 40) on a par 72
const eighteen = {
  id: 'round-1',
  course_name: 'Bethpage Black',
  club_name: null,
  total: 80,
  par: 72,
  front9: 40,
  back9: 40,
  dogleg_score: 7.8,
  coursePars: PARS_18,
  //      par:  4  4  3  5  4  4  3  5  4
  holes: [4, 5, 3, 4, 5, 4, 4, 7, 4,
  //      par:  4  4  3  5  4  4  3  5  4
          4, 4, 4, 6, 4, 3, 4, 5, 6],
}

describe('holeSquare', () => {
  test('colours a hole by its score against par', () => {
    expect(holeSquare(2, 4)).toBe(HOLE_SQUARES.birdie) // eagle counts as birdie or better
    expect(holeSquare(3, 4)).toBe(HOLE_SQUARES.birdie)
    expect(holeSquare(4, 4)).toBe(HOLE_SQUARES.par)
    expect(holeSquare(5, 4)).toBe(HOLE_SQUARES.bogey)
    expect(holeSquare(6, 4)).toBe(HOLE_SQUARES.double)
    expect(holeSquare(9, 4)).toBe(HOLE_SQUARES.double)
    expect(holeSquare('5', '4')).toBe(HOLE_SQUARES.bogey) // numbers can arrive as text
  })

  test('a hole with no score or no par is a white square', () => {
    expect(holeSquare(null, 4)).toBe(HOLE_SQUARES.unknown)
    expect(holeSquare('', 4)).toBe(HOLE_SQUARES.unknown)
    expect(holeSquare(5, null)).toBe(HOLE_SQUARES.unknown)
    expect(holeSquare(5, undefined)).toBe(HOLE_SQUARES.unknown)
    expect(holeSquare(25, 4)).toBe(HOLE_SQUARES.unknown) // not a score the app allows
    expect(holeSquare('abc', 4)).toBe(HOLE_SQUARES.unknown)
  })
})

describe('emojiGrid', () => {
  test('one line per nine', () => {
    expect(emojiGrid(eighteen)).toEqual([
      '🟩🟨🟩🟦🟨🟩🟨🟥🟩',
      '🟩🟩🟨🟨🟩🟦🟨🟩🟥',
    ])
  })

  test('a front nine only gets one line', () => {
    const round = { ...eighteen, holes: [...eighteen.holes.slice(0, 9), ...Array(9).fill('')] }
    expect(emojiGrid(round)).toEqual(['🟩🟨🟩🟦🟨🟩🟨🟥🟩'])
  })

  test('a back nine only gets one line too', () => {
    const round = { ...eighteen, holes: [...Array(9).fill(null), ...eighteen.holes.slice(9)] }
    expect(emojiGrid(round)).toEqual(['🟩🟩🟨🟨🟩🟦🟨🟩🟥'])
  })

  test("a nine-hole course's card is read again for an 18 played there", () => {
    const nineCard = [4, 4, 3, 5, 4, 4, 3, 5, 4]
    const round = { ...eighteen, coursePars: [...nineCard, ...Array(9).fill(null)] }
    // The back nine is the same nine played again, so it has pars too
    expect(emojiGrid(round)).toEqual([
      '🟩🟨🟩🟦🟨🟩🟨🟥🟩',
      '🟩🟩🟨🟨🟩🟦🟨🟩🟥',
    ])
    // A card only nine long works the same way
    expect(emojiGrid({ ...round, coursePars: nineCard })).toHaveLength(2)
  })

  test('holes missing from the card, or skipped, are white squares', () => {
    const pars = [...PARS_18]
    pars[2] = null
    const holes = [...eighteen.holes]
    holes[4] = ''
    expect(emojiGrid({ ...eighteen, coursePars: pars, holes })[0]).toBe('🟩🟨⬜🟦⬜🟩🟨🟥🟩')
  })

  test('no grid without hole scores or without a scorecard', () => {
    expect(emojiGrid({ ...eighteen, holes: [] })).toEqual([])
    expect(emojiGrid({ ...eighteen, holes: Array(18).fill('') })).toEqual([])
    expect(emojiGrid({ ...eighteen, holes: undefined })).toEqual([])
    expect(emojiGrid({ ...eighteen, coursePars: null })).toEqual([])
    expect(emojiGrid({ ...eighteen, coursePars: Array(18).fill(null) })).toEqual([])
  })

  test('reads database rows too (scores_by_hole, course_pars)', () => {
    const row = { scores_by_hole: eighteen.holes, course_pars: PARS_18 }
    expect(emojiGrid(row)).toHaveLength(2)
  })
})

describe('groupChatHeadline', () => {
  test('course, score with vs par, and the Dogleg Score', () => {
    expect(groupChatHeadline(eighteen)).toBe('Dogleg · Bethpage Black · 80 (+8) · 🐶 7.8/10')
  })

  test("names the golfer when it's someone else's round", () => {
    expect(groupChatHeadline(eighteen, { golfer: 'mike' }))
      .toBe('Dogleg · @mike · Bethpage Black · 80 (+8) · 🐶 7.8/10')
  })

  test('a nine says so, against the par of that nine', () => {
    const round = {
      ...eighteen,
      total: 40,
      front9: 40,
      back9: null,
      holes: [...eighteen.holes.slice(0, 9), ...Array(9).fill('')],
    }
    expect(groupChatHeadline(round)).toBe('Dogleg · Bethpage Black · 40 (+4) · 9 holes · 🐶 7.8/10')
  })

  test('a nine entered as a total says so too', () => {
    const round = { ...eighteen, total: 45, front9: 45, back9: null, holes: [], coursePars: null, par: 72 }
    expect(groupChatHeadline(round)).toBe('Dogleg · Bethpage Black · 45 (+9) · 9 holes · 🐶 7.8/10')
  })

  test('leaves out what it does not know', () => {
    const round = { course_name: 'Pebble Creek', total_score: 90, dogleg_score: null }
    expect(groupChatHeadline(round)).toBe('Dogleg · Pebble Creek · 90')
    expect(groupChatHeadline({ total: 90 })).toBe('Dogleg · 90')
  })

  test('even par and under par', () => {
    expect(groupChatHeadline({ ...eighteen, total: 72, dogleg_score: 9.4, holes: [] })).toBe('Dogleg · Bethpage Black · 72 (E) · 🐶 9.4/10')
    expect(groupChatHeadline({ ...eighteen, total: 70, dogleg_score: 10, holes: [] })).toBe('Dogleg · Bethpage Black · 70 (-2) · 🐶 10.0/10')
  })

  test('a course name with line breaks stays on one line', () => {
    expect(groupChatHeadline({ course_name: 'Old\nTom   Morris', total: 80 })).toBe('Dogleg · Old Tom Morris · 80')
  })
})

describe('buildGroupChatText', () => {
  test('the whole message, ready to paste', () => {
    expect(buildGroupChatText({ round: eighteen, shareUrl: SHARE_URL })).toBe(
      'Dogleg · Bethpage Black · 80 (+8) · 🐶 7.8/10\n' +
      '🟩🟨🟩🟦🟨🟩🟨🟥🟩\n' +
      '🟩🟩🟨🟨🟩🟦🟨🟩🟥\n' +
      SHARE_URL
    )
  })

  test('no grid for a round without hole scores', () => {
    const round = { ...eighteen, holes: [] }
    expect(buildGroupChatText({ round, shareUrl: SHARE_URL })).toBe(
      `Dogleg · Bethpage Black · 80 (+8) · 🐶 7.8/10\n${SHARE_URL}`
    )
  })

  test('a nine-hole round gets one line of squares', () => {
    const round = { ...eighteen, total: 40, back9: null, holes: eighteen.holes.slice(0, 9) }
    const lines = buildGroupChatText({ round, shareUrl: SHARE_URL, golfer: 'mike' }).split('\n')
    expect(lines).toEqual([
      'Dogleg · @mike · Bethpage Black · 40 (+4) · 9 holes · 🐶 7.8/10',
      '🟩🟨🟩🟦🟨🟩🟨🟥🟩',
      SHARE_URL,
    ])
  })

  test('nothing to describe: just the link', () => {
    expect(buildGroupChatText({ round: null, shareUrl: SHARE_URL })).toBe(SHARE_URL)
  })
})
