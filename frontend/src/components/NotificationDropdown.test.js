import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import NotificationDropdown, {
  describeNotification,
  notificationTarget,
  notificationIcon,
  pickFavorNotifications,
} from './NotificationDropdown'
import { notificationsService } from '../services/notificationsService'
import { followService } from '../services/followService'
import { roundsService } from '../services/roundsService'
import { trackEvent } from '../utils/track'

jest.mock('../services/notificationsService', () => ({
  MAX_FAVOR_GOLFERS: 5,
  notificationsService: {
    getNotifications: jest.fn(),
    hasNewNotifications: jest.fn(),
    markAsChecked: jest.fn(),
    getLatestRoundsToReactTo: jest.fn(),
  },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowStatuses: jest.fn(), followUser: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: { saveReaction: jest.fn() },
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }))

const actor = (username, extra = {}) => ({ id: `${username}-id`, username, full_name: null, avatar_url: null, ...extra })

let seq = 0
const notif = (type, extra = {}) => {
  seq += 1
  return {
    id: `n${seq}`,
    type,
    actor_id: extra.actor?.id ?? 'alex-id',
    actor: actor('alex'),
    round_id: null,
    round: null,
    comment: null,
    message: null,
    created_at: new Date().toISOString(),
    ...extra,
  }
}

const myRound = { id: 'r-mine', short_code: 'MINE1', course_name: 'Pebble Beach', total_score: 88 }

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="path">{location.pathname + location.search}</p>
}

function renderDropdown() {
  render(
    <MemoryRouter initialEntries={['/start']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <NotificationDropdown />
      <Routes><Route path="*" element={<WhereAmI />} /></Routes>
    </MemoryRouter>
  )
}

const path = () => screen.getByTestId('path').textContent

async function openWith(notifications) {
  notificationsService.getNotifications.mockResolvedValue({ data: notifications, error: null })
  renderDropdown()
  fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
  await screen.findByText('Last 30 days')
  await waitFor(() => expect(screen.queryAllByTestId('notification').length).toBeGreaterThan(0))
}

// The row that holds this text
const rowWith = (text) =>
  screen.getAllByTestId('notification').find((row) => within(row).queryByText(text))

beforeEach(() => {
  seq = 0
  notificationsService.hasNewNotifications.mockResolvedValue(false)
  notificationsService.markAsChecked.mockResolvedValue(true)
  notificationsService.getLatestRoundsToReactTo.mockResolvedValue({ data: {}, error: null })
  followService.getFollowStatuses.mockResolvedValue({})
  followService.followUser.mockResolvedValue({ error: null })
  roundsService.saveReaction.mockResolvedValue({ data: {}, error: null, superseded: false })
})

describe('what each kind says', () => {
  test('the original three keep their wording', () => {
    expect(describeNotification(notif('follow'))).toEqual({ actorName: 'alex', text: 'started following you' })
    expect(describeNotification(notif('reaction'))).toEqual({ actorName: 'alex', text: 'reacted to your round' })
    expect(describeNotification(notif('comment'))).toEqual({ actorName: 'alex', text: 'commented on your round' })
    expect(describeNotification(notif('reaction', { actor: null })).actorName).toBe('Someone')
  })

  test("newer kinds use the server's sentence without repeating the name", () => {
    const say = (type, message, extra) => describeNotification(notif(type, { actor: actor('mark'), message, ...extra }))
    expect(say('invite_joined', 'mark joined Dogleg from your invite'))
      .toEqual({ actorName: 'mark', text: 'joined Dogleg from your invite' })
    expect(say('milestone', 'mark broke 90 for the first time at Torrey Pines. Send congrats 🎉'))
      .toEqual({ actorName: 'mark', text: 'broke 90 for the first time at Torrey Pines. Send congrats 🎉' })
    expect(say('friend_round', 'mark posted a round: 84 at Torrey Pines'))
      .toEqual({ actorName: 'mark', text: 'posted a round: 84 at Torrey Pines' })
    expect(say('reply', "mark also commented on olly's round"))
      .toEqual({ actorName: 'mark', text: "also commented on olly's round" })
    expect(say('partner_tag', 'mark played Torrey Pines with you. Add your score'))
      .toEqual({ actorName: 'mark', text: 'played Torrey Pines with you. Add your score' })
    expect(say('leaderboard', 'mark passed you on the Torrey Pines leaderboard'))
      .toEqual({ actorName: 'mark', text: 'passed you on the Torrey Pines leaderboard' })
  })

  test('a mention drops the quote from its sentence when the comment is shown below', () => {
    const message = 'mark mentioned you: “great putt @me”'
    const withComment = notif('mention', { actor: actor('mark'), message, comment: { content: 'great putt @me', is_deleted: false } })
    expect(describeNotification(withComment)).toEqual({ actorName: 'mark', text: 'mentioned you' })
    // Comment hidden since: the sentence keeps its quote
    const hidden = notif('mention', { actor: actor('mark'), message, comment: { content: 'great putt @me', is_deleted: true } })
    expect(describeNotification(hidden)).toEqual({ actorName: 'mark', text: 'mentioned you: “great putt @me”' })
  })

  test('a golfer who changed username since: the old name is still dropped', () => {
    const n = notif('friend_round', { actor: actor('markthegolfer'), message: 'mark posted a round: 84' })
    expect(describeNotification(n)).toEqual({ actorName: 'markthegolfer', text: 'posted a round: 84' })
  })

  test('a sentence that does not start with the name stands on its own', () => {
    expect(describeNotification(notif('welcome', { actor: null, message: 'Welcome to Dogleg. Glad you are here' })))
      .toEqual({ actorName: null, text: 'Welcome to Dogleg. Glad you are here' })
    expect(describeNotification(notif('welcome', { actor: actor('jack'), message: 'Welcome to Dogleg' })))
      .toEqual({ actorName: null, text: 'Welcome to Dogleg' })
    expect(describeNotification(notif('course_record', { actor: actor('mark'), message: 'New course record at Torrey' })))
      .toEqual({ actorName: null, text: 'New course record at Torrey' })
  })

  test('every kind has an icon, and unknown kinds get a bell', () => {
    for (const type of ['follow', 'reaction', 'comment', 'invite_joined', 'milestone', 'friend_round',
      'mention', 'reply', 'partner_tag', 'welcome', 'leaderboard', 'invite_first_round']) {
      expect(notificationIcon(type)).not.toBe('🔔')
    }
    expect(notificationIcon('something_new')).toBe('🔔')
  })
})

describe('where each kind goes', () => {
  const round = { id: 'r1', short_code: 'ABC12', course_name: 'Torrey Pines', total_score: 84 }

  test.each([
    ['follow', '/profile/alex', {}],
    ['invite_joined', '/profile/alex', {}],
    ['reaction', '/rounds/ABC12', { round_id: 'r1', round }],
    ['comment', '/rounds/ABC12', { round_id: 'r1', round }],
    ['milestone', '/rounds/ABC12', { round_id: 'r1', round }],
    ['friend_round', '/rounds/r1', { round_id: 'r1', round: { ...round, short_code: null } }],
    ['mention', '/rounds/ABC12', { round_id: 'r1', round }],
    ['reply', '/rounds/ABC12', { round_id: 'r1', round }],
    ['partner_tag', '/add?with=r1', { round_id: 'r1', round }],
    ['partner_tag', '/rounds/ABC12', { round_id: 'r1', round, message: 'mark logged their score from your round: 88' }],
    ['leaderboard', '/rounds/ABC12', { round_id: 'r1', round }],
    ['invite_first_round', '/rounds/ABC12', { round_id: 'r1', round }],
    ['invite_first_round', '/rounds/r1', { round_id: 'r1', round: { ...round, short_code: null } }],
    ['welcome', '/profile/alex', {}],
    ['welcome', null, { actor: null, actor_id: null }],
    ['something_new', '/rounds/ABC12', { round_id: 'r1', round }],
    ['something_new', null, {}],
  ])('%s goes to %p', (type, expected, extra) => {
    expect(notificationTarget(notif(type, extra))).toBe(expected)
  })
})

describe('the menu', () => {
  test('shows each kind with its text and opens the right page', async () => {
    const round = { id: 'r1', short_code: 'ABC12', course_name: 'Torrey Pines', total_score: 84 }
    await openWith([
      notif('invite_joined', { actor: actor('nina'), actor_id: 'nina-id', message: 'nina joined Dogleg from your invite' }),
      notif('milestone', { actor: actor('mark'), actor_id: 'mark-id', round_id: 'r1', round, message: 'mark broke 90 for the first time at Torrey Pines. Send congrats 🎉' }),
      notif('mention', {
        actor: actor('carl'), actor_id: 'carl-id', round_id: 'r1', round,
        message: 'carl mentioned you: “great putt @me”', comment: { content: 'great putt @me', is_deleted: false },
      }),
    ])

    // The name shows once, in bold, followed by the rest of the sentence
    const invite = rowWith('joined Dogleg from your invite')
    expect(within(invite).getAllByText('nina')).toHaveLength(1)
    expect(within(invite).getByTestId('notification-icon')).toHaveTextContent('🎉')

    expect(screen.getByText('broke 90 for the first time at Torrey Pines. Send congrats 🎉')).toBeInTheDocument()

    const mention = rowWith('mentioned you')
    expect(within(mention).getByText('“great putt @me”')).toBeInTheDocument()
    expect(within(mention).getByText('Torrey Pines • 84')).toBeInTheDocument()

    fireEvent.click(invite)
    expect(path()).toBe('/profile/nina')
    expect(screen.queryByText('Last 30 days')).not.toBeInTheDocument()
  })

  test('"joined from your invite": Follow back follows them, unless you already do', async () => {
    const joined = notif('invite_joined', { actor: actor('nina'), actor_id: 'nina-id', message: 'nina joined Dogleg from your invite. Follow them back?' })
    await openWith([joined])
    fireEvent.click(within(rowWith('joined Dogleg from your invite. Follow them back?')).getByRole('button', { name: 'Follow back' }))
    await waitFor(() => expect(followService.followUser).toHaveBeenCalledWith('nina-id'))
  })

  test('"joined from your invite" from someone you already follow: no Follow back', async () => {
    followService.getFollowStatuses.mockResolvedValue({ 'nina-id': true })
    await openWith([notif('invite_joined', { actor: actor('nina'), actor_id: 'nina-id', message: 'nina joined Dogleg from your invite' })])
    expect(within(rowWith('joined Dogleg from your invite')).queryByRole('button', { name: 'Follow back' })).not.toBeInTheDocument()
  })

  test('a milestone opens its round', async () => {
    const round = { id: 'r1', short_code: 'ABC12', course_name: 'Torrey Pines', total_score: 84 }
    await openWith([notif('milestone', { actor: actor('mark'), round_id: 'r1', round, message: 'mark shot a personal best: 84 at Torrey Pines' })])
    fireEvent.click(screen.getByText('shot a personal best: 84 at Torrey Pines'))
    expect(path()).toBe('/rounds/ABC12')
  })

  test('a reply shows what they said and opens the round', async () => {
    const round = { id: 'r9', short_code: null, course_name: 'Torrey Pines', total_score: 84 }
    await openWith([notif('reply', {
      actor: actor('carl'), round_id: 'r9', round, message: "carl also commented on olly's round",
      comment: { content: 'Nice up and down', is_deleted: false },
    })])
    expect(screen.getByText('“Nice up and down”')).toBeInTheDocument()
    fireEvent.click(screen.getByText("also commented on olly's round"))
    expect(path()).toBe('/rounds/r9')
  })

  test('played-together: the row adds your score, "View round" opens theirs', async () => {
    const round = { id: 'r5', short_code: 'PT555', course_name: 'Torrey Pines', total_score: 79 }
    const tag = notif('partner_tag', { actor: actor('mark'), round_id: 'r5', round, message: 'mark played Torrey Pines with you' })

    await openWith([tag])
    fireEvent.click(screen.getByRole('button', { name: 'View round' }))
    expect(path()).toBe('/rounds/PT555')
  })

  test('played-together: tapping the row goes to Add Round with their round', async () => {
    const round = { id: 'r5', short_code: 'PT555', course_name: 'Torrey Pines', total_score: 79 }
    await openWith([notif('partner_tag', { actor: actor('mark'), round_id: 'r5', round, message: 'mark played Torrey Pines with you' })])
    fireEvent.click(screen.getByText('played Torrey Pines with you'))
    expect(path()).toBe('/add?with=r5')
  })

  test('"logged their score from your round": no Add your score button, opens their round', async () => {
    const round = { id: 'r6', short_code: 'LG666', course_name: 'Torrey Pines', total_score: 88 }
    await openWith([notif('partner_tag', { actor: actor('mark'), round_id: 'r6', round, message: 'mark logged their score from your round: 88' })])
    expect(screen.queryByRole('button', { name: 'Add your score' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('logged their score from your round: 88'))
    expect(path()).toBe('/rounds/LG666')
  })

  test('an unknown kind shows its message and opens its round', async () => {
    const round = { id: 'r1', short_code: 'ABC12', course_name: 'Torrey Pines', total_score: 84 }
    await openWith([notif('course_record', { actor: actor('mark'), round_id: 'r1', round, message: 'A new course record at Torrey Pines' })])
    fireEvent.click(screen.getByText('A new course record at Torrey Pines'))
    expect(path()).toBe('/rounds/ABC12')
  })

  test('a note with no sender shows its message and its icon, and goes nowhere', async () => {
    await openWith([notif('welcome', { actor: null, actor_id: null, message: 'Welcome to Dogleg. Post a round to get started' })])
    const row = rowWith('Welcome to Dogleg. Post a round to get started')
    expect(within(row).getByText('👋')).toBeInTheDocument()
    expect(within(row).queryByText('?')).not.toBeInTheDocument()
    fireEvent.click(row)
    expect(path()).toBe('/start')
  })

  test('a notification whose round is gone is not shown', async () => {
    await openWith([
      notif('friend_round', { actor: actor('mark'), round_id: 'gone', round: null, message: 'mark posted a round: 90' }),
      notif('follow', { actor: actor('bea'), actor_id: 'bea-id' }),
    ])
    expect(screen.queryByText('posted a round: 90')).not.toBeInTheDocument()
    expect(screen.getByText('started following you')).toBeInTheDocument()
  })

  test('Follow back still works and does not leave the menu', async () => {
    await openWith([notif('follow', { actor: actor('bea'), actor_id: 'bea-id' })])
    fireEvent.click(await screen.findByRole('button', { name: 'Follow back' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Follow back' })).not.toBeInTheDocument())
    expect(followService.followUser).toHaveBeenCalledWith('bea-id')
    expect(path()).toBe('/start')
  })
})

describe('Return the favor', () => {
  const alexRound = { id: 'alex-r', short_code: 'ALX01', user_id: 'alex-id', course_name: 'Pebble Beach', club_name: null, total_score: 84 }

  test('picks reaction and comment notifications, one per golfer, at most five', () => {
    const list = [
      notif('reaction', { actor_id: 'a', actor: actor('a1a') }),
      notif('follow', { actor_id: 'b', actor: actor('b1b') }),
      notif('comment', { actor_id: 'a', actor: actor('a1a') }),
      notif('comment', { actor_id: 'me', actor: actor('me1') }),
      notif('comment', { actor_id: 'c', actor: actor('c1c') }),
      notif('reaction', { actor_id: 'd', actor: actor('d1d') }),
      notif('reaction', { actor_id: 'e', actor: actor('e1e') }),
      notif('reaction', { actor_id: 'f', actor: actor('f1f') }),
      notif('reaction', { actor_id: 'g', actor: actor('g1g') }),
    ]
    const picks = pickFavorNotifications(list, 'me')
    expect([...picks.values()]).toEqual(['a', 'c', 'd', 'e', 'f'])
    expect(picks.get('n1')).toBe('a')
    expect(picks.has('n3')).toBe(false) // a's second notification
  })

  test("one tap reacts to their newest round without leaving the menu", async () => {
    notificationsService.getLatestRoundsToReactTo.mockResolvedValue({ data: { 'alex-id': alexRound }, error: null })
    await openWith([
      notif('reaction', { round_id: 'r-mine', round: myRound }),
      notif('comment', { actor: actor('bea'), actor_id: 'bea-id', round_id: 'r-mine', round: myRound }),
      notif('reaction', { round_id: 'r-mine', round: myRound }),
    ])

    // One batched lookup for both golfers
    expect(notificationsService.getLatestRoundsToReactTo).toHaveBeenCalledTimes(1)
    expect(notificationsService.getLatestRoundsToReactTo).toHaveBeenCalledWith(['alex-id', 'bea-id'])

    // Alex has a round to react to (once, on the newest notification); Bea doesn't
    expect(await screen.findByText('Return the favor')).toBeInTheDocument()
    expect(screen.getAllByText('Return the favor')).toHaveLength(1)
    expect(screen.getByText(/at Pebble Beach/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: "Fire on alex's round" }))
    expect(await screen.findByText(/Sent/)).toHaveTextContent('🔥 Sent')
    expect(roundsService.saveReaction).toHaveBeenCalledWith('alex-r', 'fire', true)
    expect(trackEvent).toHaveBeenCalledWith('return_favor_react', { reaction: 'fire' })
    // Still in the menu, on the same page
    expect(screen.getByText('Last 30 days')).toBeInTheDocument()
    expect(path()).toBe('/start')
    expect(screen.queryByRole('button', { name: "Clap on alex's round" })).not.toBeInTheDocument()
  })

  test('a failed reaction puts the buttons back', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    notificationsService.getLatestRoundsToReactTo.mockResolvedValue({ data: { 'alex-id': alexRound }, error: null })
    roundsService.saveReaction.mockResolvedValue({ data: null, error: { message: 'offline' }, superseded: false })
    await openWith([notif('reaction', { round_id: 'r-mine', round: myRound })])

    fireEvent.click(await screen.findByRole('button', { name: "Clap on alex's round" }))
    expect(await screen.findByRole('button', { name: "Clap on alex's round" })).toBeInTheDocument()
    expect(screen.queryByText(/Sent/)).not.toBeInTheDocument()
    console.error.mockRestore()
  })

  test('tapping the line opens their round', async () => {
    notificationsService.getLatestRoundsToReactTo.mockResolvedValue({ data: { 'alex-id': alexRound }, error: null })
    await openWith([notif('reaction', { round_id: 'r-mine', round: myRound })])
    fireEvent.click(await screen.findByText('Return the favor'))
    expect(path()).toBe('/rounds/ALX01')
  })

  test('no reaction or comment notifications: no lookup at all', async () => {
    await openWith([notif('follow', { actor: actor('bea'), actor_id: 'bea-id' })])
    expect(notificationsService.getLatestRoundsToReactTo).not.toHaveBeenCalled()
  })
})

// "jake posted their first round at ..." to the golfer who brought them to
// Dogleg (database/first_round_notes.sql)
describe("a friend you brought in posted their first round", () => {
  const MESSAGE = 'jake posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋'
  const round = { id: 'r7', short_code: 'FIRST7', course_name: 'Rancho Park Golf Course', total_score: 97 }
  const firstRound = (extra = {}) => notif('invite_first_round', {
    actor: actor('jake'), actor_id: 'jake-id', round_id: 'r7', round, message: MESSAGE, ...extra,
  })

  test("the server's sentence, with the name in bold once", () => {
    expect(describeNotification(firstRound())).toEqual({
      actorName: 'jake',
      text: 'posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋',
    })
    // Without a place
    expect(describeNotification(firstRound({ message: 'jake posted their first round. You brought them to Dogleg, so give them a welcome 👋' })))
      .toEqual({ actorName: 'jake', text: 'posted their first round. You brought them to Dogleg, so give them a welcome 👋' })
    // Renamed since: the old name is still dropped
    expect(describeNotification(firstRound({ actor: actor('jake_golfs') })))
      .toEqual({ actorName: 'jake_golfs', text: expect.stringMatching(/^posted their first round at Rancho Park/) })
    // No message (never expected): the fallback
    expect(describeNotification(firstRound({ message: null }))).toEqual({ actorName: 'jake', text: 'posted their first round' })
  })

  test('its icon', () => {
    expect(notificationIcon('invite_first_round')).toBe('🏌️')
  })

  test('in the menu: bold name, the icon, no score line, no buttons, and it opens the round', async () => {
    await openWith([firstRound()])
    const row = rowWith('posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋')
    expect(within(row).getByText('jake')).toHaveClass('font-semibold')
    expect(within(row).getAllByText('jake')).toHaveLength(1)
    expect(within(row).getByTestId('notification-icon')).toHaveTextContent('🏌️')
    // The sentence leaves the score out on purpose; no "Course • 97" line
    expect(within(row).queryByText(/97/)).not.toBeInTheDocument()
    expect(within(row).queryByRole('button')).not.toBeInTheDocument()

    fireEvent.click(row)
    expect(path()).toBe('/rounds/FIRST7')
    expect(screen.queryByText('Last 30 days')).not.toBeInTheDocument()
  })

  test('not shown once its round is gone or hidden from them', async () => {
    await openWith([
      firstRound({ round: null }),
      notif('follow', { actor: actor('bea'), actor_id: 'bea-id' }),
    ])
    expect(screen.queryByText(/posted their first round/)).not.toBeInTheDocument()
    expect(screen.getByText('started following you')).toBeInTheDocument()
  })
})
