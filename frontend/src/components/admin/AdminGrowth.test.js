import { render, screen, fireEvent } from '@testing-library/react'
import AdminGrowth from './AdminGrowth'
import { growthService } from '../../services/growthService'

// Admin → Growth → Newsletter subscribers. Email tools only add or update
// contacts on import; none of them unsubscribes someone just because they
// are missing from a newer list. So golfers who switch the newsletter off
// in the app need their own CSV, uploaded as unsubscribes before each send.

jest.mock('../../services/growthService', () => ({
  ...jest.requireActual('../../services/growthService'),
  growthService: {
    getNewsletterSubscribers: jest.fn(),
    getNewsletterUnsubscribes: jest.fn(),
    getOnboardingSettings: jest.fn(),
    setFeaturedGolfers: jest.fn(),
  },
}))

const SUBSCRIBERS = [
  { email: 'a@x.test', username: 'al', full_name: 'Al Ace', subscribed_at: '2026-11-01T00:00:00Z', source: 'signup', email_confirmed: true },
]
const OPT_OUTS = [
  { email: 'gone@x.test', opted_out_at: '2026-12-01T00:00:00Z' },
  { email: 'banned@x.test', opted_out_at: null },
]

let downloaded
let originalCreateObjectURL
let originalRevokeObjectURL

beforeEach(() => {
  growthService.getNewsletterSubscribers.mockResolvedValue({ data: SUBSCRIBERS, error: null })
  growthService.getNewsletterUnsubscribes.mockResolvedValue({ data: OPT_OUTS, error: null })
  growthService.getOnboardingSettings.mockResolvedValue({ data: { featured: [] }, error: null })
  downloaded = []
  originalCreateObjectURL = URL.createObjectURL
  originalRevokeObjectURL = URL.revokeObjectURL
  URL.createObjectURL = (blob) => {
    downloaded.push(blob)
    return 'blob:csv'
  }
  URL.revokeObjectURL = () => {}
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

afterEach(() => {
  URL.createObjectURL = originalCreateObjectURL
  URL.revokeObjectURL = originalRevokeObjectURL
  jest.restoreAllMocks()
})

// (jsdom's Blob has no .text())
const readBlob = (blob) => new Promise((resolve) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.readAsText(blob)
})

test('the opt-outs are counted and downloadable, and the steps say a fresh import removes no one', async () => {
  render(<AdminGrowth />)
  const button = await screen.findByRole('button', { name: 'Download opt-outs CSV' })

  expect(screen.getByText('to unsubscribe (switched it off in the app, or banned)')).toBeInTheDocument()
  expect(screen.getByText('2')).toBeInTheDocument()
  expect(screen.getByText(/upload the opt-outs CSV to your email tool as unsubscribes/)).toHaveTextContent(
    'Importing a new list on its own does not remove anyone.')
  expect(screen.queryByText(/download a fresh list before each send, because golfers can switch it off/)).not.toBeInTheDocument()

  fireEvent.click(button)
  expect(downloaded).toHaveLength(1)
  expect(await readBlob(downloaded[0])).toBe('email,opted_out_at\r\ngone@x.test,2026-12-01T00:00:00Z\r\nbanned@x.test,\r\n')
})

test('the subscriber CSV leaves full names out', async () => {
  render(<AdminGrowth />)
  fireEvent.click(await screen.findByRole('button', { name: 'Download CSV' }))
  const csv = await readBlob(downloaded[0])
  expect(csv.split('\r\n')[0]).toBe('email,username,subscribed_at,source,email_confirmed')
  expect(csv).not.toMatch(/Al Ace/)
})

test('a database without the opt-out list yet says so, instead of looking like nobody opted out', async () => {
  growthService.getNewsletterUnsubscribes.mockResolvedValue({ data: [], error: { message: 'missing', missing: true } })
  render(<AdminGrowth />)
  expect(await screen.findByText(/The opt-out list needs the latest database\/social_growth.sql/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Download opt-outs CSV' })).toBeDisabled()
  expect(screen.queryByText('to unsubscribe (switched it off in the app, or banned)')).not.toBeInTheDocument()
})
