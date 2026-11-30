import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import StatsPage from './StatsPage'
import { statsService } from '../services/statsService'
import { isHandicapPageReady } from '../services/handicapService'

// The Stats tab offers "Add your recent rounds" while there is no handicap
// yet, once database/handicap_page.sql is in

jest.mock('../services/statsService', () => ({
  statsService: { getUserStats: jest.fn() },
  rollingHandicapSeries: () => [],
}))
jest.mock('../services/handicapService', () => ({ isHandicapPageReady: jest.fn() }))
let mockUserN = 0
let mockUser
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }))

function WhereAmI() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function renderStats() {
  return render(
    <MemoryRouter initialEntries={['/stats']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/stats" element={<StatsPage />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  // a different golfer each test, so the page's cache never carries over
  mockUser = { id: `golfer-${++mockUserN}` }
  isHandicapPageReady.mockResolvedValue(true)
})

test('no rounds yet: "Add your recent rounds" under "Add Your First Round"', async () => {
  statsService.getUserStats.mockResolvedValue({ data: { rounds_count: 0 }, error: null })
  renderStats()
  fireEvent.click(await screen.findByRole('button', { name: 'Played earlier this year? Add your recent rounds →' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/recent-rounds')
})

test('rounds but no handicap yet: offered under the empty handicap', async () => {
  statsService.getUserStats.mockResolvedValue({
    data: { rounds_count: 1, handicap_index: null, handicap_rounds: 1, series: [] }, error: null,
  })
  renderStats()
  expect(await screen.findByRole('button', { name: 'Add your recent rounds →' })).toBeInTheDocument()
  expect(screen.getByText(/1 of 3 counting rounds so far/)).toBeInTheDocument()
})

test('not offered once there is a handicap, or before the SQL is in', async () => {
  statsService.getUserStats.mockResolvedValue({
    data: { rounds_count: 5, handicap_index: 12.3, handicap_rounds: 5, series: [] }, error: null,
  })
  const { unmount } = renderStats()
  expect(await screen.findByText('12.3')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Add your recent rounds/ })).not.toBeInTheDocument()
  unmount()

  isHandicapPageReady.mockResolvedValue(false)
  mockUser = { id: `golfer-${++mockUserN}` }
  statsService.getUserStats.mockResolvedValue({ data: { rounds_count: 0 }, error: null })
  renderStats()
  expect(await screen.findByRole('button', { name: 'Add Your First Round' })).toBeInTheDocument()
  await Promise.resolve()
  expect(screen.queryByRole('button', { name: /Add your recent rounds/ })).not.toBeInTheDocument()
})
