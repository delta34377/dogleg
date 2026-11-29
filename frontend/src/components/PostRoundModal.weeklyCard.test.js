import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import PostRoundModal from './PostRoundModal'
import { cardService } from '../services/cardService'
import { partnersService } from '../services/partnersService'
import { roundsService } from '../services/roundsService'
import { prepareRoundPhoto } from '../utils/roundPhoto'

// The weekly card on the "you just posted a round" screen
// (docs/weekly_card.md): one line under the badges from the card's Tee It Up
// hole, and one under "Who'd you play with?" about Playing Partners. Both
// only once the card has been read, and the Tee line only when this round
// can count.

const R1 = '11111111-1111-4111-8111-111111111111'

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'me' },
    profile: { username: 'tiger', handicap_index: null, handicap: null },
    loadProfile: () => Promise.resolve(),
  }),
}))
jest.mock('../services/supabase', () => {
  const reply = { data: null, count: 0, error: null }
  const query = {}
  ;['select', 'eq', 'not', 'or'].forEach((name) => { query[name] = () => query })
  query.maybeSingle = () => Promise.resolve(reply)
  query.then = (resolve, reject) => Promise.resolve(reply).then(resolve, reject)
  return { supabase: { from: () => query, rpc: jest.fn() } }
})
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: { setRoundPhoto: jest.fn(), updateRoundCaption: jest.fn() },
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRoundPartners: jest.fn(), getRecentPartners: jest.fn(), setRoundPartners: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowing: jest.fn(), getFollowers: jest.fn() },
}))
jest.mock('../utils/roundPhoto', () => ({ prepareRoundPhoto: jest.fn() }))
jest.mock('./ShareModal', () => () => <div role="dialog">Share card</div>)

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const DAY = 24 * 60 * 60 * 1000
const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']

// A play date `days` ago, as the round row has it (the card's "posted
// within about a week of playing" rule runs on today's date)
const playedDaysAgo = (days) => `${new Date(Date.now() - days * DAY).toISOString().slice(0, 10)}T00:00:00`

const savedRow = (extra = {}) => ({
  id: R1, user_id: 'me', short_code: 'K7FX9M', course_name: 'South', club_name: 'Torrey Pines',
  played_at: playedDaysAgo(1), total_score: 88, front9: null, back9: null, scores_by_hole: null,
  course_pars: null, par: 72, holes_played: 18, differential: 14.4, dogleg_score: 6.4, strokes_vs_usual: 1.1,
  achievements: [{ type: 'broke_90', label: '💯 First time breaking 90' }], caption: 'Windy one', photo_url: null,
  is_private: false,
  ...extra,
})

// get_weekly_card's answer with this Tee It Up mark
const cardWithTee = (mark, rules = undefined) => ({
  data: normalizeWeeklyCard({
    enabled: true,
    week_start: '2026-11-30',
    winter: true,
    ...(rules ? { rules } : {}),
    holes: HOLE_KEYS.map((key) => ({ key, mark: key === 'tee' ? mark : null, n: key === 'tee' && mark ? 1 : 0 })),
  }),
  error: null,
})
const missing = { data: null, error: { missing: true, code: 'PGRST202' } }

const PAR_LINE = '⛳ Tee It Up: par on your weekly card. Add a photo for a birdie.'
const BIRDIE_LINE = '⛳ Tee It Up: birdie on your weekly card.'
const PARTNER_LINE = 'When a Dogleg friend logs their own score of this game, it can score on both your weekly cards.'

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const renderModal = async (round = savedRow()) => {
  const view = render(
    <MemoryRouter initialEntries={['/add']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/add" element={<PostRoundModal round={round} onClose={jest.fn()} />} />
      </Routes>
    </MemoryRouter>
  )
  await flush()
  return view
}

beforeEach(() => {
  // CRA resets mocks between tests, so the implementations are set here
  cardService.getWeeklyCard.mockResolvedValue(cardWithTee('par'))
  partnersService.getRoundPartners.mockResolvedValue({ data: { [R1]: [] }, error: null })
  partnersService.getRecentPartners.mockResolvedValue({ data: [], error: null })
  prepareRoundPhoto.mockResolvedValue(new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' }))
  roundsService.setRoundPhoto.mockResolvedValue({ data: { photo_url: 'https://example.com/p.jpg' }, error: null })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

it('par on Tee It Up: a line under the badges, read once (not remembered for the Feed)', async () => {
  await renderModal()
  expect(screen.getByText(PAR_LINE)).toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  expect(cardService.getWeeklyCard).toHaveBeenCalledWith()
  // Under the badges
  const badges = screen.getByText(/First time breaking 90/)
  expect(badges.compareDocumentPosition(screen.getByText(PAR_LINE)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('birdie on Tee It Up', async () => {
  cardService.getWeeklyCard.mockResolvedValue(cardWithTee('birdie'))
  await renderModal()
  expect(screen.getByText(BIRDIE_LINE)).toBeInTheDocument()
  expect(screen.queryByText(PAR_LINE)).not.toBeInTheDocument()
})

it('adding a photo reads the card again: par becomes birdie', async () => {
  await renderModal()
  expect(screen.getByText(PAR_LINE)).toBeInTheDocument()

  cardService.getWeeklyCard.mockResolvedValue(cardWithTee('birdie'))
  fireEvent.change(screen.getByLabelText('Choose a photo from this round'), {
    target: { files: [new File(['raw'], 'IMG_7.jpg', { type: 'image/jpeg' })] },
  })
  expect(await screen.findByText('✓ Photo added')).toBeInTheDocument()

  expect(await screen.findByText(BIRDIE_LINE)).toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)
})

it('a round that cannot count says nothing about the card: private, backdated, partial', async () => {
  const { unmount } = await renderModal(savedRow({ is_private: true }))
  expect(screen.queryByText(PAR_LINE)).not.toBeInTheDocument()
  // (a private round can't link partners either)
  expect(screen.queryByText(PARTNER_LINE)).not.toBeInTheDocument()
  unmount()

  // A partner link needs both rounds to count, so no Playing Partners
  // promise under a round that can't
  const { unmount: unmountBackdated } = await renderModal(savedRow({ played_at: playedDaysAgo(20) }))
  expect(screen.queryByText(PAR_LINE)).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /Who'd you play with\?/ })).toBeInTheDocument()
  expect(screen.queryByText(PARTNER_LINE)).not.toBeInTheDocument()
  unmountBackdated()

  await renderModal(savedRow({ holes_played: 12 }))
  expect(screen.queryByText(PAR_LINE)).not.toBeInTheDocument()
  expect(screen.queryByText(PARTNER_LINE)).not.toBeInTheDocument()
  // The rest of the payoff is all there
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
})

it('a tuned posting window moves "can this round count?" too', async () => {
  // Played 10 days ago: past the default 8 days, so nothing...
  const { unmount } = await renderModal(savedRow({ played_at: playedDaysAgo(10) }))
  expect(screen.queryByText(PAR_LINE)).not.toBeInTheDocument()
  expect(screen.queryByText(PARTNER_LINE)).not.toBeInTheDocument()
  unmount()

  // ...but with posted_within_days tuned to 14, both lines show
  cardService.getWeeklyCard.mockResolvedValue(cardWithTee('par', { posted_within_days: 14 }))
  await renderModal(savedRow({ played_at: playedDaysAgo(10) }))
  expect(screen.getByText(PAR_LINE)).toBeInTheDocument()
  expect(screen.getByText(PARTNER_LINE)).toBeInTheDocument()
})

it('a blank Tee It Up (the database did not count it) says nothing', async () => {
  cardService.getWeeklyCard.mockResolvedValue(cardWithTee(null))
  await renderModal()
  expect(screen.queryByText(/Tee It Up/)).not.toBeInTheDocument()
})

it('the partner line sits with "Who\'d you play with?" once the card is read', async () => {
  await renderModal()
  const heading = screen.getByRole('heading', { name: /Who'd you play with\?/ })
  const line = screen.getByText(PARTNER_LINE)
  expect(heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // Inside the picker's own section, so it goes when the picker renders nothing
  expect(screen.getByRole('region', { name: /Who'd you play with\?/ })).toContainElement(line)
})

it('the card SQL not installed, switched off, or a failed read: neither line, the screen as before', async () => {
  cardService.getWeeklyCard.mockResolvedValue(missing)
  const { unmount } = await renderModal()
  expect(screen.queryByText(/weekly card/)).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /Who'd you play with\?/ })).toBeInTheDocument()
  unmount()

  cardService.getWeeklyCard.mockResolvedValue({ data: null, error: null })
  const { unmount: unmountOff } = await renderModal()
  expect(screen.queryByText(/weekly card/)).not.toBeInTheDocument()
  unmountOff()

  cardService.getWeeklyCard.mockRejectedValue(new Error('offline'))
  await renderModal()
  expect(screen.queryByText(/weekly card/)).not.toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Share' })).toBeInTheDocument()
})
