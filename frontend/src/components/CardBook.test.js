import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import CardBook, { CardTitle, LastWeekChip } from './CardBook'
import { normalizeCardBook } from '../services/cardService'
import { MINUS } from '../utils/weeklyCard'

// The Card Book on profiles. Purely presentational: each test hands it a
// book (checked by the real normalizeCardBook) and reads what's drawn.
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn() } }))

const M = MINUS

function rawBook(extra = {}) {
  return {
    enabled: true,
    is_me: true,
    season: 2026,
    signed: 9,
    red: 5,
    lights_out: 1,
    best: { to_par: -7, week_start: '2026-12-07' },
    title: 'regular',
    past_titles: [{ season: 2025, title: 'regular' }],
    tags: [
      { month: 11, tier: 'signed', winter: false },
      { month: 12, tier: 'red', winter: true },
      { month: 8, tier: 'lights_out', winter: false },
    ],
    full_bag: false,
    card_pr: { to_par: -9, week_start: '2026-08-10' },
    aces: 2,
    welcomes: 31,
    foursomes: 1,
    lights_out_total: 3,
    last_week: { to_par: -4, tier: 'red' },
    ace_names: ['jake', 'sam'],
    next_title: { key: 'club_captain', at: 10, to_go: 5 },
    this_week: { thru: 3, to_par: -2, tier: 'signed' },
    ...extra,
  }
}

// Someone else's book: the database leaves out ace_names, next_title and this_week
const othersBook = (extra = {}) => rawBook({ is_me: false, ace_names: undefined, next_title: undefined, this_week: undefined, ...extra })

const book = (raw) => normalizeCardBook(raw)

function renderBook(props) {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CardBook {...props} />
    </MemoryRouter>,
  )
}

const section = () => screen.queryByRole('region', { name: /Card Book/ })

afterEach(() => {
  window.location.hash = ''
})

test('your own book: the season, your progress, tags, collectibles, PR, past titles and your aces', () => {
  renderBook({ book: book(rawBook()), own: true })

  const region = section()
  expect(region).toHaveAttribute('id', 'card-book')
  expect(within(region).getByRole('heading', { name: 'Card Book · 2026' })).toHaveTextContent('⛳ Card Book · 2026')
  expect(within(region).getByRole('link', { name: `This week: ${M}2 thru 3` })).toHaveAttribute('href', '/')
  expect(within(region).getByText(`9 cards signed · 5 in the red · best ${M}7 (Dec 7–13)`)).toBeInTheDocument()
  expect(within(region).getByText('Club Captain at 10 in the red: 5 to go')).toBeInTheDocument()
  expect(within(region).getByText('⛳ Hole-in-one ×2 · 👋 31 welcomes · 🤝 Full foursome ×1 · ★ Lights out ×3')).toBeInTheDocument()
  expect(within(region).getByText(`Card PR: ${M}9 (Aug 10–16)`)).toBeInTheDocument()
  expect(within(region).getByText('2025: Regular')).toBeInTheDocument()
  expect(within(region).getByText('Hole-in-ones: @jake, @sam')).toBeInTheDocument()
})

test("someone else's book: the totals only, no names or progress", () => {
  renderBook({ book: book(othersBook()) })

  const region = section()
  expect(within(region).getByText(`9 cards signed · 5 in the red · best ${M}7 (Dec 7–13)`)).toBeInTheDocument()
  expect(within(region).getByText(/Hole-in-one ×2/)).toBeInTheDocument()
  expect(within(region).queryByText(/Hole-in-ones:/)).not.toBeInTheDocument()
  expect(within(region).queryByText(/to go/)).not.toBeInTheDocument()
  expect(within(region).queryByRole('link')).not.toBeInTheDocument()
})

test('even if the names came along, only your own book shows them', () => {
  renderBook({ book: book(rawBook()), own: false })
  expect(screen.queryByText(/Hole-in-ones:/)).not.toBeInTheDocument()
  expect(screen.queryByText(/to go/)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /This week/ })).not.toBeInTheDocument()
})

test('bag tags in month order, coloured by the best tier, with ❄️ on the winter months', () => {
  renderBook({ book: book(rawBook()), own: true })
  const tags = within(screen.getByRole('list', { name: 'Bag tags 2026' })).getAllByRole('listitem')
  expect(tags.map((t) => t.textContent)).toEqual([
    'Aug, best card: Lights out',
    'Nov, best card: Card signed',
    'Dec ❄️, best card: In the red',
  ])
  expect(screen.getByText('Aug')).toHaveClass('bg-amber-50', 'border-amber-300', 'text-amber-800')
  expect(screen.getByText('Nov')).toHaveClass('bg-white', 'border-gray-300', 'text-gray-700')
  expect(screen.getByText('Dec ❄️')).toHaveClass('bg-red-50', 'border-red-300', 'text-red-700')
  expect(screen.queryByText(/Full Bag/)).not.toBeInTheDocument()
})

test('January and February are winter months too', () => {
  renderBook({ book: book(rawBook({ tags: [{ month: 1, tier: 'signed' }, { month: 2, tier: 'signed' }, { month: 3, tier: 'signed' }] })) })
  expect(screen.getByText('Jan ❄️')).toBeInTheDocument()
  expect(screen.getByText('Feb ❄️')).toBeInTheDocument()
  expect(screen.getByText('Mar')).toBeInTheDocument()
})

test('twelve tags: a Full Bag chip', () => {
  const tags = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, tier: 'signed' }))
  renderBook({ book: book(rawBook({ tags, full_bag: true })) })
  const list = within(screen.getByRole('list', { name: 'Bag tags 2026' })).getAllByRole('listitem')
  expect(list).toHaveLength(13)
  expect(screen.getByText('Full Bag 2026')).toBeInTheDocument()
})

test('an empty season never says "0 cards": only what there is', () => {
  renderBook({
    book: book(othersBook({
      signed: 0, red: 0, lights_out: 0, best: null, title: null, tags: [],
      aces: 0, welcomes: 0, foursomes: 0, lights_out_total: 0, card_pr: null,
      past_titles: [{ season: 2025, title: 'club_captain' }],
    })),
  })
  const region = section()
  expect(within(region).getByRole('heading', { name: 'Card Book · 2026' })).toBeInTheDocument()
  expect(within(region).getByText('2025: Club Captain')).toBeInTheDocument()
  expect(region).not.toHaveTextContent(/\b0 /)
  expect(region).not.toHaveTextContent(/cards? signed/)
  expect(within(region).queryByRole('list')).not.toBeInTheDocument()
})

test('nothing drawn with no book, or no cards, no past titles and no card PR', () => {
  const { rerender } = renderBook({ book: null, own: true })
  expect(section()).not.toBeInTheDocument()

  rerender(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CardBook own book={book(rawBook({ signed: 0, past_titles: [], card_pr: null, tags: [], welcomes: 4 }))} />
    </MemoryRouter>,
  )
  expect(section()).not.toBeInTheDocument()
})

test('own book: scrolls into view when the link was /profile#card-book', () => {
  const scrollIntoView = jest.fn()
  window.HTMLElement.prototype.scrollIntoView = scrollIntoView
  window.location.hash = '#card-book'
  renderBook({ book: book(rawBook()), own: true })
  expect(scrollIntoView).toHaveBeenCalledTimes(1)
  delete window.HTMLElement.prototype.scrollIntoView
})

test("no scrolling without the hash, or on someone else's book", () => {
  const scrollIntoView = jest.fn()
  window.HTMLElement.prototype.scrollIntoView = scrollIntoView
  renderBook({ book: book(rawBook()), own: true })
  window.location.hash = '#card-book'
  renderBook({ book: book(othersBook()) })
  expect(scrollIntoView).not.toHaveBeenCalled()
  delete window.HTMLElement.prototype.scrollIntoView
})

test('the card style: its own card on a profile, inset inside your own header', () => {
  const { unmount } = renderBook({ book: book(othersBook()) })
  expect(section()).toHaveClass('bg-white', 'rounded-xl')
  unmount()
  renderBook({ book: book(rawBook()), own: true })
  expect(section()).toHaveClass('border-t')
  expect(section()).not.toHaveClass('rounded-xl')
})

describe('CardTitle and LastWeekChip', () => {
  test('the season title pill, only once earned', () => {
    const { rerender } = render(<CardTitle book={book(rawBook({ title: 'club_captain' }))} />)
    expect(screen.getByText('Club Captain · 2026')).toHaveClass('bg-green-50', 'text-green-800', 'border-green-100', 'text-xs')
    rerender(<CardTitle book={book(rawBook({ title: null }))} />)
    expect(screen.queryByText(/· 2026/)).not.toBeInTheDocument()
    rerender(<CardTitle book={null} />)
    expect(screen.queryByText(/· 2026/)).not.toBeInTheDocument()
  })

  test('the last-week chip after a red or gold week only', () => {
    const { rerender } = render(<LastWeekChip book={book(rawBook())} />)
    const red = screen.getByText(`${M}4 last week`)
    expect(red).toHaveClass('bg-red-50', 'text-red-700', 'rounded-full', 'text-xs')
    expect(red).toHaveAttribute('title', `Under par on last week's Dogleg card (${M}4)`)

    rerender(<LastWeekChip book={book(rawBook({ last_week: { to_par: -7, tier: 'lights_out' } }))} />)
    expect(screen.getByText(`★ ${M}7 last week`)).toHaveClass('bg-amber-50', 'text-amber-800')

    rerender(<LastWeekChip book={book(rawBook({ last_week: null }))} />)
    expect(screen.queryByText(/last week/)).not.toBeInTheDocument()
  })
})
