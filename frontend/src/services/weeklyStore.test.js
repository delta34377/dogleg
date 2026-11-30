import { act, render, screen } from '@testing-library/react'
import {
  forgetWeeklyStores, loadWeeklyCard, loadWeeklyCup, resetWeeklyStores, useWeeklyCard, useWeeklyCup,
} from './weeklyStore'
import { cardService } from './cardService'
import { leaderboardService } from './leaderboardService'
import { CARD_UPDATED_EVENT } from '../utils/weeklyCard'

// The one copy of this week's card and Cup that the top-bar chip, its sheet
// and the Feed's "This week" card all show. The services are fakes; each
// test checks how often the database is asked and whose answer is shown.
jest.mock('./cardService', () => ({
  cardService: { getWeeklyCard: jest.fn(), forgetCard: jest.fn(), getRememberedCard: jest.fn() },
}))
jest.mock('./leaderboardService', () => ({
  leaderboardService: { getWeeklyCup: jest.fn() },
  browserTimeZone: () => 'Europe/London',
}))

const card = (id) => ({ week_start: '2026-11-30', holes: [], id })
const reply = (data) => ({ data, error: null })
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

// What a component sees for a golfer
function Show({ who }) {
  const { status, card: c } = useWeeklyCard(who)
  const { status: cupStatus, cup } = useWeeklyCup(who)
  return (
    <p>
      <span data-testid="card">{status}:{c ? c.id : 'none'}</span>
      <span data-testid="cup">{cupStatus}:{cup ? cup.id : 'none'}</span>
    </p>
  )
}
const shown = () => screen.getByTestId('card').textContent
const shownCup = () => screen.getByTestId('cup').textContent

beforeEach(() => {
  resetWeeklyStores()
  cardService.getWeeklyCard.mockResolvedValue(reply(card('A1')))
  // (undefined: no ordering information, so each read's own answer is used)
  cardService.getRememberedCard.mockReturnValue(undefined)
  leaderboardService.getWeeklyCup.mockResolvedValue(reply({ id: 'cup1' }))
})

test('one read however many places ask, and it is remembered for the progress toast', async () => {
  render(<Show who="a" />)
  expect(shown()).toBe('idle:none')
  act(() => {
    loadWeeklyCard('a')
    loadWeeklyCard('a')
    loadWeeklyCard('a', { key: 0 })
  })
  await flush()
  expect(shown()).toBe('ready:A1')
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  expect(cardService.getWeeklyCard).toHaveBeenCalledWith({ remember: true })
})

test('a higher refresh number reads again; the same one never does (a card drawn again costs nothing)', async () => {
  render(<Show who="a" />)
  act(() => loadWeeklyCard('a'))
  await flush()

  cardService.getWeeklyCard.mockResolvedValue(reply(card('A2')))
  act(() => {
    loadWeeklyCard('a', { key: 1 })
    loadWeeklyCard('a', { key: 1 })
    loadWeeklyCard('a', { key: 0 })
  })
  await flush()
  expect(shown()).toBe('ready:A2')
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)
})

test('a failed refresh keeps the card; a failed first read shows nothing and is not retried until a refresh', async () => {
  render(<Show who="a" />)
  cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: false, message: 'offline' } })
  act(() => loadWeeklyCard('a'))
  await flush()
  expect(shown()).toBe('failed:none')
  act(() => loadWeeklyCard('a'))
  await flush()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)

  cardService.getWeeklyCard.mockResolvedValue(reply(card('A1')))
  act(() => loadWeeklyCard('a', { key: 1 }))
  await flush()
  expect(shown()).toBe('ready:A1')

  cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: false, message: 'offline' } })
  act(() => loadWeeklyCard('a', { key: 2 }))
  await flush()
  expect(shown()).toBe('ready:A1')
})

test("a failed first read (on another page) is tried once more when the Feed's list first shows, and only once", async () => {
  render(<Show who="a" />)
  cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: false, message: 'offline' } })
  // The top-bar chip's first read, on /stats: it fails
  act(() => loadWeeklyCard('a'))
  await flush()
  expect(shown()).toBe('failed:none')

  // Then the Feed's list shows for the first time (its refresh number is 0)
  cardService.getWeeklyCard.mockResolvedValue(reply(card('A1')))
  act(() => loadWeeklyCard('a', { key: 0 }))
  await flush()
  expect(shown()).toBe('ready:A1')
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)

  // Failing again: one more try for that refresh number, no more
  act(() => resetWeeklyStores())
  cardService.getWeeklyCard.mockClear()
  cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: false, message: 'offline' } })
  act(() => loadWeeklyCard('a'))
  await flush()
  act(() => loadWeeklyCard('a', { key: 0 }))
  await flush()
  act(() => loadWeeklyCard('a', { key: 0 }))
  await flush()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)
  expect(shown()).toBe('failed:none')
})

test('the function missing from the database: nothing shown, and nothing asked again', async () => {
  render(<Show who="a" />)
  cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: true } })
  act(() => loadWeeklyCard('a'))
  await flush()
  expect(shown()).toBe('missing:none')
  act(() => loadWeeklyCard('a', { key: 5, force: true }))
  await flush()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
})

test("another golfer never sees the last one's card, even when the last one's read lands late", async () => {
  let finishA
  cardService.getWeeklyCard.mockReturnValueOnce(new Promise((resolve) => { finishA = resolve }))
  const { rerender } = render(<Show who="a" />)
  act(() => loadWeeklyCard('a'))

  // A signs out, B signs in before A's read comes back
  rerender(<Show who="b" />)
  cardService.getWeeklyCard.mockResolvedValue(reply(card('B1')))
  act(() => loadWeeklyCard('b'))
  expect(cardService.forgetCard).toHaveBeenCalled()
  await flush()
  // (forgotten before B's own read started, so only B's read can be kept)
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)
  expect(cardService.forgetCard.mock.invocationCallOrder.at(-1))
    .toBeLessThan(cardService.getWeeklyCard.mock.invocationCallOrder[1])
  expect(shown()).toBe('ready:B1')
  // A's read lands after B's: it is dropped
  await act(async () => finishA(reply(card('A1'))))
  await flush()
  expect(shown()).toBe('ready:B1')

  // And A's copy is never handed to B (nor B's to A)
  rerender(<Show who="a" />)
  expect(shown()).toBe('idle:none')
})

test('the shell closing (a sign-out) forgets both copies, so the next sign-in reads afresh', async () => {
  render(<Show who="a" />)
  act(() => {
    loadWeeklyCard('a')
    loadWeeklyCup('a')
  })
  await flush()
  expect(shown()).toBe('ready:A1')
  expect(shownCup()).toBe('ready:cup1')

  cardService.forgetCard.mockClear()
  act(() => forgetWeeklyStores())
  expect(shown()).toBe('idle:none')
  expect(shownCup()).toBe('idle:none')
  // ...and cardService forgets the card it kept for the toast
  expect(cardService.forgetCard).toHaveBeenCalledTimes(1)
  act(() => loadWeeklyCard('a'))
  await flush()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)
})

test("'dogleg:card-updated' (a comment's check, the post-round screen) replaces the card", async () => {
  render(<Show who="a" />)
  act(() => loadWeeklyCard('a'))
  await flush()
  act(() => {
    window.dispatchEvent(new CustomEvent(CARD_UPDATED_EVENT, { detail: card('A9') }))
  })
  expect(shown()).toBe('ready:A9')
  // (null: the card was switched off)
  act(() => {
    window.dispatchEvent(new CustomEvent(CARD_UPDATED_EVENT, { detail: null }))
  })
  expect(shown()).toBe('ready:none')
})

test('a read that lands after a newer card was read elsewhere shows the newer one', async () => {
  render(<Show who="a" />)
  act(() => loadWeeklyCard('a'))
  await flush()

  // The Feed's refresh read is slow; a comment's check comes back first
  let finish
  cardService.getWeeklyCard.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  act(() => loadWeeklyCard('a', { key: 1 }))
  await flush()
  act(() => {
    window.dispatchEvent(new CustomEvent(CARD_UPDATED_EVENT, { detail: card('A3') }))
  })
  // cardService knows the check's card is the newest read
  cardService.getRememberedCard.mockReturnValue(card('A3'))
  await act(async () => finish(reply(card('A2'))))
  expect(shown()).toBe('ready:A3')
})

test('the Cup: reads on first show and on a refresh, and `force` (the sheet opening) always reads', async () => {
  render(<Show who="a" />)
  act(() => loadWeeklyCup('a', { key: 0 }))
  await flush()
  expect(shownCup()).toBe('ready:cup1')
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledWith({ timeZone: 'Europe/London' })

  act(() => loadWeeklyCup('a', { key: 0 }))
  await flush()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1)

  leaderboardService.getWeeklyCup.mockResolvedValue(reply({ id: 'cup2' }))
  act(() => loadWeeklyCup('a', { force: true }))
  await flush()
  expect(shownCup()).toBe('ready:cup2')
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(2)
  // (the card was never asked for)
  expect(cardService.getWeeklyCard).not.toHaveBeenCalled()
})

test('a read that throws is a failed read, never an error on the page', async () => {
  render(<Show who="a" />)
  cardService.getWeeklyCard.mockImplementation(() => { throw new Error('boom') })
  act(() => loadWeeklyCard('a'))
  await flush()
  expect(shown()).toBe('failed:none')
})
