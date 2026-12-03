import { useState } from 'react'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoundCard from './RoundCard'
import { claimService } from '../services/claimService'

// "👥 Tag your group" in your own round card's 3-dot menu (RoundCard.js,
// TagGroupSheet.js): only once claim links are in the database, opens the
// "Who'd you play with?" picker for that round, and Done saves a picked
// list on the way out.

jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { claimsInstalled: jest.fn() },
}))

// The picker is tested on its own (PartnerPicker.test.js, ClaimLinks.test.js)
let mockPicker
jest.mock('./PartnerPicker', () => {
  const { forwardRef, useImperativeHandle } = jest.requireActual('react')
  return forwardRef(function MockPartnerPicker({ round, source, onSaved }, ref) {
    useImperativeHandle(ref, () => ({
      needsSave: (options) => mockPicker.needsSave(options),
      save: async (options) => {
        const ok = await mockPicker.save(options)
        if (ok) onSaved?.(mockPicker.list)
        return ok
      },
    }))
    return <div data-testid="picker">{`${round.id} ${round.short_code} ${round.club_name} private:${round.is_private} from:${source}`}</div>
  })
})

const ROUND = {
  id: 'r1', user_id: 'me', short_code: 'K7FX9M', course_name: 'South', club_name: 'Torrey Pines', is_private: false,
  city: 'La Jolla', state: 'CA', total: 88, front9: 47, back9: 41, par: 72, date: '2026-11-01T00:00:00',
  holes: [], coursePars: null, reactions: {}, userReacted: [], comments: [], comment: '', photo: 'https://x/p.jpg',
}

function Page({ round = ROUND, currentUserId = 'me', withUpdates = true }) {
  const [current, setCurrent] = useState(round)
  return (
    <MemoryRouter>
      <RoundCard
        round={current}
        currentUserId={currentUserId}
        onToggleReaction={jest.fn()}
        onAddComment={jest.fn()}
        onDelete={jest.fn()}
        onRoundUpdated={withUpdates ? (id, patch) => setCurrent((r) => (r.id === id ? { ...r, ...patch } : r)) : null}
      />
    </MemoryRouter>
  )
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Round options' }))
const menuItem = () => screen.queryByRole('button', { name: /Tag your group/ })
// (the sheet is downloaded when it is opened: wait for it)
const openSheet = async () => {
  fireEvent.click(menuItem())
  await settle()
}

beforeEach(() => {
  claimService.claimsInstalled.mockResolvedValue(true)
  mockPicker = {
    needsSave: jest.fn(() => false),
    save: jest.fn(async () => true),
    list: [{ partner_id: null, partner_name: 'Jake', username: null }],
  }
})

test('hidden until claim links are in the database', async () => {
  claimService.claimsInstalled.mockResolvedValue(false)
  render(<Page />)
  await settle()
  openMenu()
  expect(screen.getByRole('button', { name: /Add caption/ })).toBeInTheDocument()
  expect(menuItem()).not.toBeInTheDocument()
})

test('shown once they are, after the caption item', async () => {
  render(<Page />)
  await settle()
  openMenu()
  const items = screen.getAllByRole('button').map((b) => b.textContent)
  const caption = items.findIndex((t) => /Add caption/.test(t))
  expect(items[caption + 1]).toMatch(/Tag your group/)
})

test("never on someone else's round, or where the page can't take updates (and nobody asks then)", async () => {
  const { unmount } = render(<Page currentUserId="someone-else" />)
  await settle()
  expect(screen.getByRole('button', { name: 'Round options' })).toBeInTheDocument()
  openMenu()
  expect(menuItem()).not.toBeInTheDocument()
  unmount()
  render(<Page withUpdates={false} />)
  await settle()
  openMenu()
  expect(menuItem()).not.toBeInTheDocument()
  expect(claimService.claimsInstalled).not.toHaveBeenCalled()
})

test('opens the picker for this round in a sheet; Done closes it', async () => {
  render(<Page />)
  await settle()
  openMenu()
  await openSheet()
  const sheet = screen.getByRole('dialog', { name: 'Tag your group' })
  expect(within(sheet).getByTestId('picker')).toHaveTextContent('r1 K7FX9M Torrey Pines private:false from:card')
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
  await settle()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(mockPicker.save).not.toHaveBeenCalled()
})

test('Done saves a picked list first, and the card shows who was tagged', async () => {
  mockPicker.needsSave.mockReturnValue(true)
  render(<Page />)
  await settle()
  openMenu()
  await openSheet()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await settle()
  expect(mockPicker.save).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText(/with/)).toHaveTextContent('Jake')
})

test('a failed save keeps the sheet open (the picker says why)', async () => {
  mockPicker.needsSave.mockReturnValue(true)
  mockPicker.save.mockResolvedValue(false)
  render(<Page />)
  await settle()
  openMenu()
  await openSheet()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await settle()
  expect(screen.getByRole('dialog', { name: 'Tag your group' })).toBeInTheDocument()
})

test('Escape also saves a picked list on the way out', async () => {
  mockPicker.needsSave.mockReturnValue(true)
  render(<Page />)
  await settle()
  openMenu()
  await openSheet()
  fireEvent.keyDown(document, { key: 'Escape' })
  await settle()
  expect(mockPicker.save).toHaveBeenCalledTimes(1)
  // ...but not a name still in the name box (closing is how golfers cancel)
  expect(mockPicker.needsSave).toHaveBeenCalledWith({ draft: false })
  expect(mockPicker.save).toHaveBeenCalledWith({ draft: false })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
