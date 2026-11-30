import { render, screen, fireEvent, within } from '@testing-library/react'
import CardHowItWorks, { HOWTO_TITLE, howtoParagraphs, howtoRules } from './CardHowItWorks'
import { normalizeWeeklyCard } from '../services/cardService'

// The "How your weekly card works" sheet. Its numbers come from this week's
// card (get_weekly_card's rules), so a tune of dogleg_card_rules() must
// still read as true English: no "1 friends", no "1, 1 or 2", and no
// promise of fewer holes in winter that the database doesn't make.
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))

// A card as the app sees it (checked by the real normalizeWeeklyCard)
const card = (rules = {}, extra = {}) => normalizeWeeklyCard({
  enabled: true, week_start: '2026-11-16', winter: false, rules: { sign_needed: 3, red_at: -4, lights_out_at: -6, ...rules }, ...extra,
})

const SIGN_LINE = 2
const rulesText = (c) => howtoRules(c).map(({ hole, rule }) => `${hole}: ${rule}`)

describe('the hole lines', () => {
  test('the default rules: the spec\'s copy', () => {
    expect(rulesText(card())).toEqual([
      '1 Tee It Up: post a round (par); a photo or a second day (birdie).',
      "2 Gallery: comment on 1 friend's round (par), 3 friends (birdie).",
      '3 Back and Forth: 1, 2 or 3 golfers answer your comments (par, birdie, eagle).',
      "4 Welcome Committee: say hi on 1 or 2 new golfers' first rounds (par, birdie).",
      '5 Playing Partners: 1, 2 or 3 Dogleg friends log the same game (par, birdie, eagle).',
      '6 Bring a Friend: a friend joins from your invite (par); their first round (hole-in-one).',
    ])
    // (no card at all: the same, from the defaults)
    expect(rulesText(null)).toEqual(rulesText(card()))
  })

  test('every birdie bar tuned down to 1: no par (it can\'t happen), and no "1 friends"', () => {
    const low = card({ gallery_birdie: 1, answers_birdie: 1, answers_eagle: 2, welcome_birdie: 1, partners_birdie: 1, partners_eagle: 2 })
    expect(rulesText(low)).toEqual([
      '1 Tee It Up: post a round (par); a photo or a second day (birdie).',
      "2 Gallery: comment on 1 friend's round (birdie).",
      '3 Back and Forth: 1 or 2 golfers answer your comments (birdie, eagle).',
      "4 Welcome Committee: say hi on 1 new golfer's first rounds (birdie).",
      '5 Playing Partners: 1 or 2 Dogleg friends log the same game (birdie, eagle).',
      '6 Bring a Friend: a friend joins from your invite (par); their first round (hole-in-one).',
    ])
  })

  test('raised bars show their numbers', () => {
    const high = card({ gallery_birdie: 4, answers_birdie: 3, answers_eagle: 5, welcome_birdie: 3, partners_birdie: 3, partners_eagle: 4 })
    expect(rulesText(high).slice(1, 5)).toEqual([
      "2 Gallery: comment on 1 friend's round (par), 4 friends (birdie).",
      '3 Back and Forth: 1, 3 or 5 golfers answer your comments (par, birdie, eagle).',
      "4 Welcome Committee: say hi on 1 or 3 new golfers' first rounds (par, birdie).",
      '5 Playing Partners: 1, 3 or 4 Dogleg friends log the same game (par, birdie, eagle).',
    ])
  })

  test('an eagle bar no higher than the birdie bar: no birdie (the eagle is checked first)', () => {
    const flat = card({ answers_birdie: 3, answers_eagle: 3, partners_birdie: 2, partners_eagle: 1 })
    const lines = rulesText(flat)
    expect(lines[2]).toBe('3 Back and Forth: 1 or 3 golfers answer your comments (par, eagle).')
    expect(lines[4]).toBe('5 Playing Partners: 1 Dogleg friend logs the same game (eagle).')
  })
})

describe('the sign line', () => {
  test('a winter week: this week\'s number, under winter rules', () => {
    expect(howtoParagraphs(card({ sign_needed: 2 }, { winter: true }))[SIGN_LINE])
      .toBe("Play 2 holes to sign this week's card (winter rules, Dec–Feb).")
  })

  test('the database says winter needs fewer holes: it says fewer', () => {
    expect(howtoParagraphs(card({ sign_needed: 3, sign_needed_winter: 2 }))[SIGN_LINE])
      .toBe("Play 3 holes to sign this week's card (fewer under winter rules, Dec–Feb).")
  })

  test('the winter number tuned to the same (or 1 hole all year): no promise of fewer', () => {
    expect(howtoParagraphs(card({ sign_needed: 3, sign_needed_winter: 3 }))[SIGN_LINE])
      .toBe("Play 3 holes to sign this week's card.")
    expect(howtoParagraphs(card({ sign_needed: 1, sign_needed_winter: 1 }))[SIGN_LINE])
      .toBe("Play 1 hole to sign this week's card.")
  })

  test("an older SQL that doesn't send the winter number: it doesn't guess", () => {
    expect(howtoParagraphs(card({ sign_needed: 3 }))[SIGN_LINE])
      .toBe("Play 3 holes to sign this week's card (winter rules, Dec–Feb, may differ).")
  })
})

test('the sheet draws the paragraphs and the lines, and closes', () => {
  const onClose = jest.fn()
  render(<CardHowItWorks card={card({ gallery_birdie: 1, sign_needed_winter: 2 })} onClose={onClose} />)
  // A dialog named by its title, with focus moved into it
  const sheet = screen.getByRole('dialog', { name: HOWTO_TITLE })
  expect(sheet).toHaveFocus()
  expect(within(sheet).getByText(HOWTO_TITLE)).toBeInTheDocument()
  expect(within(sheet).getByText("Play 3 holes to sign this week's card (fewer under winter rules, Dec–Feb).")).toBeInTheDocument()
  expect(within(sheet).getByText("comment on 1 friend's round (birdie).")).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalled()
})

test('closing it puts focus back where it was; the page scrolls again', () => {
  const opener = document.createElement('button')
  document.body.appendChild(opener)
  opener.focus()
  const { unmount } = render(<CardHowItWorks card={card()} onClose={() => {}} />)
  expect(document.body.style.overflow).toBe('hidden')
  unmount()
  expect(opener).toHaveFocus()
  expect(document.body.style.overflow).toBe('')
  opener.remove()
})
