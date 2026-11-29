// The welcome screen (components/WelcomeFlow.js) runs once, for new
// accounts, right after they pick a username: follow some golfers, invite
// friends, post a first round.
//
// "Done" is remembered in two places: the account itself
// (user_metadata.welcome_completed_at, so it follows them to other devices)
// and this browser (localStorage, which answers instantly and covers the
// moment before the account update comes back). Either one is enough.
//
// Only accounts created on or after WELCOME_RELEASED_AT, and within
// WELCOME_WINDOW_DAYS of signing up, see it. Nobody had the "done" flag
// before this screen shipped, so without the release date every account
// from the week before it went live (golfers who already post rounds and
// follow friends) would be sent through it, with 8 strangers ticked to
// follow.

export const WELCOME_WINDOW_DAYS = 7
// The day the welcome screen shipped (the social growth release)
export const WELCOME_RELEASED_AT = Date.parse('2026-11-29T00:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

export const welcomeDoneKey = (userId) => `dogleg_welcome_done:${userId}`

export function isWelcomeDoneLocally(userId) {
  if (!userId) return false
  try {
    return localStorage.getItem(welcomeDoneKey(userId)) === '1'
  } catch {
    return false
  }
}

export function markWelcomeDoneLocally(userId) {
  if (!userId) return
  try {
    localStorage.setItem(welcomeDoneKey(userId), '1')
  } catch {
    // storage blocked: the account flag still records it
  }
}

// Should this signed-in user see the welcome screen now?
export function needsWelcome(user, profile, now = Date.now()) {
  if (!user?.id || !profile?.username) return false
  if (user.user_metadata?.welcome_completed_at) return false
  if (isWelcomeDoneLocally(user.id)) return false
  const created = new Date(user.created_at || profile.created_at || NaN).getTime()
  if (!Number.isFinite(created)) return false
  // An account from before the screen existed
  if (created < WELCOME_RELEASED_AT) return false
  // A clock a little ahead of the server still counts as new
  return now - created <= WELCOME_WINDOW_DAYS * DAY_MS && created - now <= DAY_MS
}

// How many of the best suggestions start ticked
export const PRESELECT_COUNT = 8
