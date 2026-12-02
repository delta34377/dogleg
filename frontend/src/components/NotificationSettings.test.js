import { render, screen, fireEvent, act } from '@testing-library/react'
import NotificationSettings from './NotificationSettings'
import { notificationsService } from '../services/notificationsService'
import { trackEvent } from '../utils/track'
import { setClaimsInstalled } from '../utils/claimsInstalled'

// Profile -> Notifications (NotificationSettings.js): a switch per kind and
// Mute all, hidden until the golfer's switches have been read (so never
// shown before the database has notification switches).

jest.mock('../services/notificationsService', () => ({
  notificationsService: { getNotificationPrefs: jest.fn(), setNotificationPref: jest.fn() },
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const LABELS = ['Reactions', 'Comments', 'Replies and mentions', 'New followers', 'Playing partners', "Friends' rounds", 'Mute all']

let off
const renderSettings = async () => {
  const view = render(<NotificationSettings />)
  await settle()
  return view
}
const toggle = (name) => screen.getByRole('switch', { name })

beforeEach(() => {
  setClaimsInstalled(null)
  off = []
  notificationsService.getNotificationPrefs.mockImplementation(async () => ({ data: { off: [...off].sort() }, error: null }))
  // The database answers with everything now switched off
  notificationsService.setNotificationPref.mockImplementation(async (type, on) => {
    off = on ? off.filter((t) => t !== type) : [...new Set([...off, type])]
    return { data: { off: [...off].sort() }, error: null }
  })
})

test('nothing until the database has notification switches', async () => {
  notificationsService.getNotificationPrefs.mockResolvedValue({ data: null, error: { code: '42P01', missing: true } })
  const { container } = await renderSettings()
  expect(container).toBeEmptyDOMElement()
})

test('nothing while the switches are being read (no flash of switches before the SQL is in)', async () => {
  let answer
  notificationsService.getNotificationPrefs.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  const { container } = render(<NotificationSettings />)
  await settle()
  expect(container).toBeEmptyDOMElement()
  // ...and an older database's answer keeps it empty
  await act(async () => { answer({ data: null, error: { code: 'PGRST205', missing: true } }) })
  expect(container).toBeEmptyDOMElement()
})

test('a golfer with Mute all on never sees the switches as on while they load', async () => {
  off = ['all', 'comment']
  let answer
  notificationsService.getNotificationPrefs.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  const { container } = render(<NotificationSettings />)
  await settle()
  expect(container).toBeEmptyDOMElement()
  await act(async () => { answer({ data: { off: ['all', 'comment'] }, error: null }) })
  expect(toggle('Mute all')).toHaveAttribute('aria-checked', 'true')
  for (const label of LABELS.slice(0, -1)) expect(toggle(label)).toHaveAttribute('aria-checked', 'false')
})

test('every switch, in order, all on by default', async () => {
  await renderSettings()
  expect(notificationsService.getNotificationPrefs).toHaveBeenCalledWith('me')
  expect(screen.getByRole('heading', { name: 'Notifications' })).toBeInTheDocument()
  // (each switch is named by its label)
  expect(screen.getAllByRole('switch')).toEqual(LABELS.map((label) => toggle(label)))
  for (const label of LABELS.slice(0, -1)) expect(toggle(label)).toHaveAttribute('aria-checked', 'true')
  expect(toggle('Mute all')).toHaveAttribute('aria-checked', 'false')
})

test('a switch reads as off when any of its kinds is off', async () => {
  off = ['mention', 'invite_joined']
  await renderSettings()
  expect(toggle('Replies and mentions')).toHaveAttribute('aria-checked', 'false')
  expect(toggle('New followers')).toHaveAttribute('aria-checked', 'false')
  expect(toggle('Comments')).toHaveAttribute('aria-checked', 'true')
})

test('a switch covering two kinds sends both, in order', async () => {
  await renderSettings()
  fireEvent.click(toggle('Replies and mentions'))
  await settle()
  expect(notificationsService.setNotificationPref.mock.calls).toEqual([['reply', false], ['mention', false]])
  expect(toggle('Replies and mentions')).toHaveAttribute('aria-checked', 'false')
  expect(trackEvent).toHaveBeenCalledWith('notif_pref_change', { type: 'reply_mention', on: false })

  notificationsService.setNotificationPref.mockClear()
  fireEvent.click(toggle('Friends\' rounds'))
  await settle()
  expect(notificationsService.setNotificationPref.mock.calls).toEqual([['friend_round', false], ['milestone', false]])
  fireEvent.click(toggle('New followers'))
  await settle()
  expect(notificationsService.setNotificationPref).toHaveBeenLastCalledWith('invite_joined', false)
  fireEvent.click(toggle('Playing partners'))
  await settle()
  expect(notificationsService.setNotificationPref).toHaveBeenLastCalledWith('partner_tag', false)
  expect(trackEvent).toHaveBeenCalledWith('notif_pref_change', { type: 'partner', on: false })
})

test('switching one back on', async () => {
  off = ['reaction']
  await renderSettings()
  fireEvent.click(toggle('Reactions'))
  await settle()
  expect(notificationsService.setNotificationPref).toHaveBeenCalledWith('reaction', true)
  expect(toggle('Reactions')).toHaveAttribute('aria-checked', 'true')
  expect(trackEvent).toHaveBeenCalledWith('notif_pref_change', { type: 'reaction', on: true })
})

test('Mute all switches the rest off-limits, with a line saying so', async () => {
  await renderSettings()
  fireEvent.click(toggle('Mute all'))
  await settle()
  expect(notificationsService.setNotificationPref).toHaveBeenCalledWith('all', false)
  expect(toggle('Mute all')).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByText('Mute all is on, so nothing new shows in your bell.')).toBeInTheDocument()
  // (every kind reads as off while muted, and can't be changed)
  for (const label of LABELS.slice(0, -1)) {
    expect(toggle(label)).toBeDisabled()
    expect(toggle(label)).toHaveAttribute('aria-checked', 'false')
  }
  expect(trackEvent).toHaveBeenCalledWith('notif_pref_change', { type: 'all', on: false })

  fireEvent.click(toggle('Mute all'))
  await settle()
  expect(notificationsService.setNotificationPref).toHaveBeenLastCalledWith('all', true)
  expect(toggle('Reactions')).toBeEnabled()
  expect(screen.queryByText(/Mute all is on/)).not.toBeInTheDocument()
})

test('a failed save says so and reads the settings again', async () => {
  await renderSettings()
  notificationsService.setNotificationPref.mockResolvedValueOnce({ data: null, error: { code: null, missing: false } })
  fireEvent.click(toggle('Comments'))
  await settle()
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save that. Check your connection and try again.")
  expect(notificationsService.getNotificationPrefs).toHaveBeenCalledTimes(2)
  expect(toggle('Comments')).toHaveAttribute('aria-checked', 'true')
})

test("a first read that fails, with nothing known about the database: nothing shows", async () => {
  notificationsService.getNotificationPrefs.mockResolvedValueOnce({ data: null, error: { code: null, missing: false } })
  const { container } = await renderSettings()
  expect(container).toBeEmptyDOMElement()
})

test("settings that can't be read (the database is known to have them): switches off-limits, with Try again", async () => {
  setClaimsInstalled(true)
  notificationsService.getNotificationPrefs.mockResolvedValueOnce({ data: null, error: { code: '57014', missing: false } })
  await renderSettings()
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your notification settings.")
  for (const label of LABELS) expect(toggle(label)).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await settle()
  expect(toggle('Reactions')).toBeEnabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
