import { supabase } from './supabase'
import { cleanInviteChannel } from '../utils/invite'

// Newsletter choice, the welcome screen's starter follows, and invite
// tracking. The database side is database/social_growth.sql, plus
// database/growth_tracking.sql for invite channels, the invite saved at
// sign-up and how each golfer found Dogleg.
//
// That SQL is pasted into Supabase by hand, so for a while the live
// database may not have these functions yet. Every call here resolves to
// { data, error } and never throws; error.missing is true when the function
// doesn't exist yet, so callers can quietly fall back to the old behaviour.

// PostgREST answers PGRST202 for an unknown function; Postgres itself says
// 42883 ("function ... does not exist"); a 404 can mean the same
export function isMissingFunction(error) {
  if (!error) return false
  const code = String(error.code || '')
  return code === 'PGRST202' || code === '42883' || error.status === 404
    || /could not find the function|function .* does not exist/i.test(String(error.message || ''))
}

// A plain copy of a Supabase error (its message may not be enumerable)
function describeError(error, missing) {
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
    status: error?.status ?? null,
    missing,
  }
}

async function callRpc(name, args) {
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) {
      const missing = isMissingFunction(error)
      if (!missing) console.error(`${name} failed:`, error)
      return { data: null, error: describeError(error, missing) }
    }
    return { data: data ?? null, error: null }
  } catch (error) {
    console.error(`${name} failed:`, error)
    return { data: null, error: describeError(error, false) }
  }
}

export const NEWSLETTER_SOURCES = ['signup', 'onboarding', 'settings']

export const growthService = {
  // ---- Newsletter -----------------------------------------------------

  // The signed-in user's saved choice: { data: { newsletter, opted_in_at } }
  // or { data: null } when they have never chosen
  async getNewsletterPreference(userId) {
    if (!userId) return { data: null, error: null }
    try {
      const { data, error } = await supabase
        .from('email_preferences')
        .select('newsletter, newsletter_opted_in_at')
        .eq('user_id', userId)
        .maybeSingle()
      if (error) {
        const missing = isMissingFunction(error) || error.code === '42P01' || error.code === 'PGRST205'
        if (!missing) console.error('Could not read the newsletter choice:', error)
        return { data: null, error: describeError(error, missing) }
      }
      return {
        data: data ? { newsletter: data.newsletter === true, opted_in_at: data.newsletter_opted_in_at || null } : null,
        error: null,
      }
    } catch (error) {
      console.error('Could not read the newsletter choice:', error)
      return { data: null, error: describeError(error, false) }
    }
  },

  // Turn the newsletter on or off. source: 'signup' | 'onboarding' | 'settings'
  async setNewsletterOptIn(optIn, source = 'settings') {
    const src = NEWSLETTER_SOURCES.includes(source) ? source : 'settings'
    return callRpc('set_newsletter_opt_in', { p_opt_in: optIn === true, p_source: src })
  },

  // After signing in: saves the sign-up form's newsletter box, once
  async claimSignupNewsletter() {
    return callRpc('claim_signup_newsletter')
  },

  // ---- Starter follows (welcome screen) --------------------------------

  // Golfers worth following, best first: a list of { id, username,
  // full_name, avatar_url, reason, reason_type, rounds_30d, followers,
  // miles, last_round }. lat/lng (optional) add "Plays near you".
  async getStarterFollows({ lat = null, lng = null, limit = 20 } = {}) {
    const args = { p_limit: limit }
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      args.p_lat = lat
      args.p_lng = lng
    }
    const { data, error } = await callRpc('get_starter_follows', args)
    return { data: Array.isArray(data) ? data.filter((u) => u && u.id && u.username) : [], error }
  },

  // ---- Invites -------------------------------------------------------

  // The signed-in (new) user opened @inviterUsername's invite link, shared
  // from channel (one of INVITE_CHANNELS in utils/invite.js, or null).
  // data: { status: 'followed' | 'already_recorded' | 'too_old' | 'not_found' | 'self', inviter }
  // With a channel this calls accept_invite(username, channel)
  // (growth_tracking.sql); until that file is in, the old
  // accept_invite(username) records the invite without its channel.
  async acceptInvite(inviterUsername, channel = null) {
    const ch = cleanInviteChannel(channel)
    if (ch) {
      const result = await callRpc('accept_invite', { p_inviter_username: inviterUsername, p_channel: ch })
      if (!result.error?.missing) return result
    }
    return callRpc('accept_invite', { p_inviter_username: inviterUsername })
  },

  // A browser with no saved invite (the email was confirmed somewhere
  // else): apply the invite saved in this account's own sign-up details,
  // with accept_invite's rules, at most once.
  // data: { status: 'none' | 'expired' | 'already_recorded' | 'followed' | 'not_found' | 'self', inviter? }
  async claimSignupInvite() {
    return callRpc('claim_signup_invite')
  },

  // How this golfer found Dogleg (utils/firstVisit.js), stored once.
  // data: { status: 'recorded' | 'already_recorded' | 'too_old' | 'invalid' | 'waiting', source? }
  async recordSignupAttribution(record) {
    return callRpc('record_signup_attribution', { p_record: record })
  },

  // The copy of that record an email sign-up keeps in the account's sign-up
  // details (user metadata): removed once it has been stored, or will never
  // be. Supabase deletes a key set to null and keeps the others. Best
  // effort: resolves to { error } and never throws.
  async forgetSignupFirstVisit() {
    try {
      const { error } = await supabase.auth.updateUser({ data: { first_visit: null } })
      if (error) console.error('Could not tidy the sign-up details:', error)
      return { error: error || null }
    } catch (error) {
      console.error('Could not tidy the sign-up details:', error)
      return { error }
    }
  },

  // The reaction or comment an email sign-up kept in the account's sign-up
  // details (pending_action, utils/pendingAction.js): removed once this
  // browser has picked it up. Best effort: resolves to { error } and never
  // throws.
  async forgetSignupPendingAction() {
    try {
      const { error } = await supabase.auth.updateUser({ data: { pending_action: null } })
      if (error) console.error('Could not tidy the sign-up details:', error)
      return { error: error || null }
    } catch (error) {
      console.error('Could not tidy the sign-up details:', error)
      return { error }
    }
  },

  // { count } for anyone; also { recent: [...] } for your own account
  async getReferralStats(userId = null) {
    const { data, error } = await callRpc('get_referral_stats', userId ? { p_user_id: userId } : {})
    const count = Number(data?.count)
    return {
      data: data ? { count: Number.isFinite(count) ? count : 0, recent: Array.isArray(data.recent) ? data.recent : [] } : null,
      error,
    }
  },

  // ---- Admin ---------------------------------------------------------

  async getNewsletterSubscribers() {
    const { data, error } = await callRpc('get_newsletter_subscribers_admin')
    return { data: Array.isArray(data) ? data : [], error }
  },

  // Golfers who switched the newsletter off in the app (and banned
  // golfers): [{ email, opted_out_at }]. An email tool never unsubscribes
  // anyone just because they are missing from a newer import, so this list
  // has to be uploaded to it as unsubscribes before each send.
  async getNewsletterUnsubscribes() {
    const { data, error } = await callRpc('get_newsletter_optouts_admin')
    const rows = Array.isArray(data)
      ? data.filter((row) => row && row.email).map((row) => ({
          email: row.email,
          opted_out_at: row.opted_out_at ?? row.newsletter_opted_out_at ?? null,
        }))
      : []
    return { data: rows, error }
  },

  async getOnboardingSettings() {
    const { data, error } = await callRpc('get_onboarding_settings_admin')
    return { data: { featured: Array.isArray(data?.featured) ? data.featured : [] }, error }
  },

  async setFeaturedGolfers(usernames) {
    const list = (Array.isArray(usernames) ? usernames : [])
      .map((u) => String(u || '').trim().replace(/^@/, ''))
      .filter(Boolean)
    const { data, error } = await callRpc('set_featured_golfers_admin', { p_usernames: list })
    return {
      data: data ? {
        featured: Array.isArray(data.featured) ? data.featured : [],
        notFound: Array.isArray(data.not_found) ? data.not_found : [],
      } : null,
      error,
    }
  },
}

// ---- CSV for the newsletter list -------------------------------------

const csvCell = (value) => {
  if (value === null || value === undefined) return ''
  let text = String(value)
  // A cell starting with = + - @ could run as a formula in a spreadsheet
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toCsv(header, rows) {
  const lines = [header.join(',')]
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !row.email) continue
    lines.push(header.map((key) => csvCell(row[key])).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

// Rows from getNewsletterSubscribers -> CSV text (email first: what email
// tools look for when importing). No full names: the Privacy Policy
// (section 3.4) tells golfers the email service gets their email address
// and username, not their name.
export function subscribersToCsv(rows) {
  return toCsv(['email', 'username', 'subscribed_at', 'source', 'email_confirmed'], rows)
}

// Rows from getNewsletterUnsubscribes -> CSV text to upload as unsubscribes
// (the email address is all the tool needs)
export function unsubscribesToCsv(rows) {
  return toCsv(['email', 'opted_out_at'], rows)
}
