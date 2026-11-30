import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import SingleRound from './SingleRound'
import { supabase } from '../services/supabase'
import { PENDING_ACTION_KEY, readPendingAction } from '../utils/pendingAction'

// "Intent first" on a shared round link, signed out: a tap on a reaction or
// a posted comment is remembered for after sign-up, and a sheet asks the
// visitor to join. (SingleRound.pendingAction.test.js covers sending it
// after sign-in, App.pendingAction.test.js the whole trip.)

jest.mock('../services/supabase', () => ({
  supabase: { rpc: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({ roundsService: {} }))
jest.mock('../services/followService', () => ({ followService: {} }))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}))

const ROUND_ID = '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11'

const publicPayload = {
  round: {
    id: ROUND_ID,
    short_code: 'ABC123',
    user_id: 'mike-id',
    total_score: 84,
    course_name: 'Pebble Creek',
    city: 'Austin',
    state: 'TX',
    played_at: '2026-07-04',
    dogleg_score: 8.4,
  },
  author: { id: 'mike-id', username: 'mike', full_name: 'Mike', avatar_url: null },
  reactions: { fire: 2 },
  comment_count: 0,
  comments: [],
}

// Where the buttons sent us, and with what router state
function LoginProbe() {
  const location = useLocation()
  return <p data-testid="login">{JSON.stringify(location.state)}</p>
}

function renderAt(path = '/rounds/ABC123') {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/rounds/:roundId" element={<SingleRound />} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>
    </MemoryRouter>
  )
}

const sheet = () => screen.getByRole('dialog')
const loginState = () => JSON.parse(screen.getByTestId('login').textContent)

beforeEach(() => {
  supabase.rpc.mockResolvedValue({ data: publicPayload, error: null })
  localStorage.clear()
  window.gtag = jest.fn()
})

afterEach(() => {
  delete window.gtag
  jest.restoreAllMocks()
})

test('a tap on 🔥 is remembered and opens "Join Dogleg to send your 🔥 to @mike"', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')

  fireEvent.click(screen.getByTitle('fire'))

  expect(within(sheet()).getByRole('heading', { name: 'Join Dogleg to send your 🔥 to @mike' })).toBeInTheDocument()
  expect(within(sheet()).getByText(/you'll follow @mike/)).toBeInTheDocument()
  expect(readPendingAction()).toMatchObject({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike' })
  // Nothing is counted on the card: the reaction isn't sent yet
  expect(screen.getByTitle('fire')).toHaveTextContent('2')
  // Measured by kind and emoji only
  expect(window.gtag).toHaveBeenCalledWith('event', 'round_intent_saved', { kind: 'reaction', reaction: 'fire' })

  fireEvent.click(within(sheet()).getByRole('button', { name: 'Join free' }))
  expect(loginState()).toEqual({ mode: 'signup', from: '/rounds/ABC123' })
})

test('any emoji from the full tray works too', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')

  fireEvent.click(screen.getByRole('button', { name: 'Add reaction' }))
  fireEvent.click(within(screen.getByRole('group', { name: 'All reactions' })).getByTitle('goat'))

  expect(within(sheet()).getByRole('heading', { name: 'Join Dogleg to send your 🐐 to @mike' })).toBeInTheDocument()
  expect(readPendingAction()?.reaction).toBe('goat')
})

test('a typed comment is remembered, quoted in the sheet, and stays in the box', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')

  const box = screen.getByRole('textbox', { name: 'Add a comment' })
  expect(box).toHaveAttribute('placeholder', 'Be the first to tell @mike how that 84 went')
  fireEvent.change(box, { target: { value: '  What happened on 18?  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))

  expect(within(sheet()).getByRole('heading', { name: 'Join Dogleg to send your comment to @mike' })).toBeInTheDocument()
  expect(within(sheet()).getByText('“What happened on 18?”')).toBeInTheDocument()
  expect(readPendingAction()).toMatchObject({ kind: 'comment', text: 'What happened on 18?', roundId: ROUND_ID })
  // Never the words themselves
  expect(window.gtag).toHaveBeenCalledWith('event', 'round_intent_saved', { kind: 'comment' })

  // Not now: the sheet closes and their words are still in the box, but
  // nothing is kept for later: whoever signs in on this browser next must
  // not post it
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Not now' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Add a comment' })).toHaveValue('  What happened on 18?  '))
  expect(readPendingAction()).toBeNull()
})

test('Not now, then joining from the page after all: the tap is saved again and goes with them', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')
  fireEvent.click(screen.getByTitle('fire'))
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Not now' }))
  expect(readPendingAction()).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Join Dogleg to react and comment' }))
  expect(readPendingAction()).toMatchObject({ kind: 'reaction', reaction: 'fire', roundId: ROUND_ID })
  expect(loginState()).toEqual({ mode: 'signup', from: '/rounds/ABC123' })
})

test('a guest sees no pre-written comments; what they type becomes the saved comment', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')

  // A Dogleg Score of 8.4 on a round nobody has commented on yet: no chips
  expect(screen.queryByRole('group', { name: 'Quick comments' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Heater 🔥' })).not.toBeInTheDocument()

  const box = screen.getByRole('textbox', { name: 'Add a comment' })
  fireEvent.change(box, { target: { value: 'Heater!' } })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  fireEvent.submit(box)
  expect(within(sheet()).getByText('“Heater!”')).toBeInTheDocument()
  expect(readPendingAction()).toMatchObject({ kind: 'comment', text: 'Heater!' })
})

test('Log in goes to the sign-in form and back to this round', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')
  fireEvent.click(screen.getByTitle('clap'))

  fireEvent.click(within(sheet()).getByRole('button', { name: 'Log in' }))
  expect(loginState()).toEqual({ mode: 'signin', from: '/rounds/ABC123' })
})

test('one at a time: the newest tap replaces the last', async () => {
  renderAt()
  await screen.findByText('Pebble Creek')

  fireEvent.click(screen.getByTitle('fire'))
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Not now' }))
  fireEvent.click(screen.getByTitle('laugh'))

  expect(readPendingAction()).toMatchObject({ kind: 'reaction', reaction: 'laugh' })
})

test('storage blocked: the sheet still invites them, without promising to send it', async () => {
  const blocked = () => { throw new Error('SecurityError') }
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  renderAt()
  await screen.findByText('Pebble Creek')

  fireEvent.click(screen.getByTitle('fire'))
  expect(within(sheet()).getByRole('heading', { name: 'Join Dogleg to send your 🔥 to @mike' })).toBeInTheDocument()
  expect(within(sheet()).getByText("It's free, and you'll come straight back to this round.")).toBeInTheDocument()
  expect(localStorage.getItem(PENDING_ACTION_KEY)).toBeNull()
})
