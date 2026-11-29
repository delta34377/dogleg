import { StrictMode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { applyPendingAction, usePendingRoundAction } from './SingleRound'
import { roundsService } from '../services/roundsService'
import { followService } from '../services/followService'
import {
  PENDING_ACTION_KEY,
  PENDING_ACTION_APPLIED_EVENT,
  storePendingAction,
  readPendingAction,
} from '../utils/pendingAction'

// After sign-up: the app shell sends what the visitor tapped on a shared
// round (applyPendingAction), once, and follows the golfer who posted it.
// (SingleRound.guest.test.js covers saving it; App.pendingAction.test.js the
// whole trip through the real app.)

jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('../services/roundsService', () => ({
  roundsService: {
    getRound: jest.fn(),
    saveReaction: jest.fn(),
    saveComment: jest.fn(),
  },
}))
jest.mock('../services/followService', () => ({
  followService: { isFollowing: jest.fn(), followUser: jest.fn() },
}))
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }))

const ROUND_ID = '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11'
const ME = { userId: 'me-id', username: 'new_golfer' }
const ROUND = {
  id: ROUND_ID,
  short_code: 'ABC123',
  user_id: 'mike-id',
  is_private: false,
  profiles: { username: 'mike' },
}

const saveFire = () => storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike' })
const saveComment = (text = 'What happened on 18?') => storePendingAction({ kind: 'comment', roundId: ROUND_ID, text, author: 'mike' })

let appliedEvents
const onApplied = (event) => appliedEvents.push(event.detail)

beforeEach(() => {
  localStorage.clear()
  appliedEvents = []
  window.addEventListener(PENDING_ACTION_APPLIED_EVENT, onApplied)
  roundsService.getRound.mockResolvedValue({ data: ROUND, error: null })
  roundsService.saveReaction.mockResolvedValue({ data: {}, error: null, superseded: false })
  roundsService.saveComment.mockResolvedValue({ data: { id: 'c1' }, error: null })
  followService.isFollowing.mockResolvedValue(false)
  followService.followUser.mockResolvedValue({ data: {}, error: null })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  window.removeEventListener(PENDING_ACTION_APPLIED_EVENT, onApplied)
  jest.restoreAllMocks()
})

test('sends the 🔥, follows the golfer, forgets it and tells an open round page', async () => {
  saveFire()
  const result = await applyPendingAction(ME)

  expect(roundsService.getRound).toHaveBeenCalledWith(ROUND_ID)
  expect(roundsService.saveReaction).toHaveBeenCalledWith(ROUND_ID, 'fire', true)
  expect(followService.followUser).toHaveBeenCalledWith('mike-id')
  expect(result).toEqual({
    status: 'sent',
    kind: 'reaction',
    reaction: 'fire',
    author: 'mike',
    roundId: ROUND_ID,
    roundPath: '/rounds/ABC123',
    isOwn: false,
    followed: true,
  })
  expect(readPendingAction()).toBeNull()
  expect(appliedEvents).toEqual([{ roundId: ROUND_ID, shortCode: 'ABC123' }])
})

test('posts the saved comment', async () => {
  saveComment()
  const result = await applyPendingAction(ME)

  expect(roundsService.saveComment).toHaveBeenCalledWith(ROUND_ID, 'What happened on 18?')
  expect(roundsService.saveReaction).not.toHaveBeenCalled()
  expect(result).toMatchObject({ status: 'sent', kind: 'comment', author: 'mike' })
})

test('never twice: a second call finds nothing', async () => {
  saveFire()
  await applyPendingAction(ME)
  expect(await applyPendingAction(ME)).toEqual({ status: 'none' })
  expect(roundsService.saveReaction).toHaveBeenCalledTimes(1)
  expect(followService.followUser).toHaveBeenCalledTimes(1)
})

test('waits for a username, and keeps the tap until then', async () => {
  saveFire()
  expect(await applyPendingAction({ userId: 'me-id', username: null })).toEqual({ status: 'waiting' })
  expect(readPendingAction()).not.toBeNull()
  expect(roundsService.getRound).not.toHaveBeenCalled()
})

test('nothing saved, expired or junk: does nothing', async () => {
  expect(await applyPendingAction(ME)).toEqual({ status: 'none' })

  localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify({
    kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
  }))
  expect(await applyPendingAction(ME)).toEqual({ status: 'none' })
  expect(localStorage.getItem(PENDING_ACTION_KEY)).toBeNull()

  localStorage.setItem(PENDING_ACTION_KEY, '{"kind":"reaction","roundId":"x","reaction":"fire"}')
  expect(await applyPendingAction(ME)).toEqual({ status: 'none' })
  expect(roundsService.getRound).not.toHaveBeenCalled()
})

test('a round this account can no longer see: nothing sent, nobody followed, and forgotten', async () => {
  // What Row Level Security does with a private round, a hidden one, or one
  // whose golfer was banned: no row
  roundsService.getRound.mockResolvedValue({ data: null, error: { code: 'PGRST116', message: 'no rows' } })
  saveFire()

  expect(await applyPendingAction(ME)).toEqual({ status: 'gone' })
  expect(roundsService.saveReaction).not.toHaveBeenCalled()
  expect(followService.followUser).not.toHaveBeenCalled()
  expect(readPendingAction()).toBeNull()
  expect(appliedEvents).toEqual([])
})

test('a private or hidden round that came back anyway is still left alone', async () => {
  saveComment()
  roundsService.getRound.mockResolvedValueOnce({ data: { ...ROUND, is_private: true }, error: null })
  expect(await applyPendingAction(ME)).toEqual({ status: 'gone' })

  saveComment()
  roundsService.getRound.mockResolvedValueOnce({ data: { ...ROUND, is_deleted: true }, error: null })
  expect(await applyPendingAction(ME)).toEqual({ status: 'gone' })

  expect(roundsService.saveComment).not.toHaveBeenCalled()
  expect(followService.followUser).not.toHaveBeenCalled()
})

test('your own round (you were signed out looking at it): the 🔥 goes on, no follow', async () => {
  roundsService.getRound.mockResolvedValue({ data: { ...ROUND, user_id: 'me-id', is_private: true }, error: null })
  saveFire()

  const result = await applyPendingAction(ME)
  expect(result).toMatchObject({ status: 'sent', isOwn: true, followed: false })
  expect(followService.followUser).not.toHaveBeenCalled()
})

test('already following: no second follow', async () => {
  followService.isFollowing.mockResolvedValue(true)
  saveFire()
  const result = await applyPendingAction(ME)
  expect(result).toMatchObject({ status: 'sent', followed: false })
  expect(followService.followUser).not.toHaveBeenCalled()
})

test('a failed save says so, still follows, and is not tried again', async () => {
  roundsService.saveComment.mockResolvedValue({ data: null, error: { message: 'offline' } })
  saveComment()

  const result = await applyPendingAction(ME)
  expect(result).toMatchObject({ status: 'error', kind: 'comment', followed: true })
  expect(readPendingAction()).toBeNull()
})

test('a failed look-up says so and is not tried again', async () => {
  roundsService.getRound.mockResolvedValue({ data: null, error: { code: '08006', message: 'connection lost' } })
  saveFire()

  expect(await applyPendingAction(ME)).toMatchObject({ status: 'error', kind: 'reaction', reaction: 'fire', author: 'mike' })
  expect(roundsService.saveReaction).not.toHaveBeenCalled()
  expect(readPendingAction()).toBeNull()
})

test('the follow failing does not undo the 🔥', async () => {
  followService.followUser.mockResolvedValue({ data: null, error: { message: 'nope' } })
  saveFire()
  expect(await applyPendingAction(ME)).toMatchObject({ status: 'sent', followed: false })
})

test('the golfer is named as the database has them now', async () => {
  roundsService.getRound.mockResolvedValue({ data: { ...ROUND, short_code: null, profiles: { username: 'mike_renamed' } }, error: null })
  saveFire()
  expect(await applyPendingAction(ME)).toMatchObject({ author: 'mike_renamed', roundPath: `/rounds/${ROUND_ID}` })
})

describe('usePendingRoundAction', () => {
  function Probe({ userId, username }) {
    const [result] = usePendingRoundAction(userId, username)
    return <p>{result ? `${result.status}:${result.reaction}` : 'nothing yet'}</p>
  }

  test('applies once under StrictMode, and only once there is a username', async () => {
    saveFire()
    const { rerender } = render(<StrictMode><Probe userId="me-id" username={null} /></StrictMode>)
    expect(screen.getByText('nothing yet')).toBeInTheDocument()
    expect(roundsService.getRound).not.toHaveBeenCalled()

    rerender(<StrictMode><Probe userId="me-id" username="new_golfer" /></StrictMode>)
    expect(await screen.findByText('sent:fire')).toBeInTheDocument()
    await waitFor(() => expect(roundsService.saveReaction).toHaveBeenCalledTimes(1))
    expect(followService.followUser).toHaveBeenCalledTimes(1)
  })

  test('nothing to report when the round is gone', async () => {
    roundsService.getRound.mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
    saveFire()
    render(<Probe userId="me-id" username="new_golfer" />)
    await waitFor(() => expect(roundsService.getRound).toHaveBeenCalled())
    expect(screen.getByText('nothing yet')).toBeInTheDocument()
  })
})
