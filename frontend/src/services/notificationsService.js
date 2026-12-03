// src/services/notificationsService.js
import { supabase } from './supabase';
import { roundsService } from './roundsService';

// The signed-in user's id, or null
async function currentUserId() {
  try {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || null;
  } catch {
    return null;
  }
}

// The kinds of notification a golfer can switch off (Profile ->
// Notifications), plus 'all' for Mute all. The database keeps the same list
// (database/claim_links.sql, notification_prefs) and enforces it for every
// notification, whatever writes it. Keep the two in step: a kind missing
// here is dropped from what the switches read. invite_first_round is the
// "your friend posted their first round" note (database/first_round_notes.sql).
export const NOTIFICATION_PREF_TYPES = Object.freeze([
  'reaction', 'comment', 'follow', 'invite_joined', 'welcome', 'friend_round',
  'milestone', 'mention', 'reply', 'partner_tag', 'leaderboard', 'invite_first_round', 'all',
]);

// A plain copy of a Supabase error, with missing: true when the database
// doesn't have notification switches yet (that SQL not pasted)
function describePrefsError(error) {
  const code = String(error?.code || '');
  const missing = ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(code) || error?.status === 404
    || /could not find the (table|function)|does not exist/i.test(String(error?.message || ''));
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
    status: error?.status ?? null,
    missing,
  };
}

const offList = (types) => [...new Set((Array.isArray(types) ? types : [])
  .filter((t) => NOTIFICATION_PREF_TYPES.includes(t)))].sort();

// "Return the favor" looks at no more than this many golfers at once
export const MAX_FAVOR_GOLFERS = 5;
// Rows to read per golfer in that one query: enough that one very active
// golfer can't crowd everyone else out of the reply
const FAVOR_ROWS_PER_GOLFER = 8;

export const notificationsService = {
  // The kinds of notification this golfer switched off:
  // { data: { off: ['comment', ...] } | null, error }. error.missing is true
  // until the database has notification switches. Never throws.
  async getNotificationPrefs(userId) {
    if (!userId) return { data: null, error: null };
    try {
      const { data, error } = await supabase
        .from('notification_prefs')
        .select('type, off')
        .eq('user_id', userId);
      if (error) {
        const described = describePrefsError(error);
        if (!described.missing) console.error('Could not read the notification settings:', error);
        return { data: null, error: described };
      }
      const rows = Array.isArray(data) ? data : [];
      return { data: { off: offList(rows.filter((row) => row && row.off === true).map((row) => row.type)) }, error: null };
    } catch (error) {
      console.error('Could not read the notification settings:', error);
      return { data: null, error: describePrefsError(error) };
    }
  },

  // Switch one kind on or off: { data: { off: [...] } (everything now
  // switched off), error }. Never throws.
  async setNotificationPref(type, on) {
    try {
      const { data, error } = await supabase.rpc('set_notification_pref', { p_type: type, p_on: on === true });
      if (error) {
        const described = describePrefsError(error);
        if (!described.missing) console.error('Could not save the notification setting:', error);
        return { data: null, error: described };
      }
      return { data: { off: offList(data?.off) }, error: null };
    } catch (error) {
      console.error('Could not save the notification setting:', error);
      return { data: null, error: describePrefsError(error) };
    }
  },

  // Fetch recent notifications. The database decides what may be shown
  // (database/social_growth.sql hides a friend's round notification again
  // once that round is hidden or made private), and a round the user can't
  // see comes back as round: null.
  async getNotifications(limit = 50) {
    const userId = await currentUserId();
    if (!userId) return { data: [], error: null };

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const { data, error } = await supabase
      .from('notifications')
      .select(`
        *,
        actor:profiles!notifications_actor_id_fkey(
          id,
          username,
          full_name,
          avatar_url
        ),
        round:rounds(
          id,
          short_code,
          course_name,
          total_score
        ),
        comment:comments!notifications_comment_id_fkey(
          content,
          is_deleted
        )
      `)
      .eq('user_id', userId)
      .gte('created_at', thirtyDaysAgo.toISOString())
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Error fetching notifications:', error);
      return { data: [], error };
    }

    return { data: data || [], error: null };
  },

  // Check if user has new notifications
  async hasNewNotifications() {
    const userId = await currentUserId();
    if (!userId) return false;

    const { data: profile } = await supabase
      .from('profiles')
      .select('last_notifications_check')
      .eq('id', userId)
      .single();

    if (!profile) return false;

    const { count } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gt('created_at', profile.last_notifications_check || new Date(0).toISOString());

    return count > 0;
  },

  // Mark notifications as checked (updates last_notifications_check)
  async markAsChecked() {
    const { error } = await supabase.rpc('mark_notifications_checked');
    return !error;
  },

  // "Return the favor": for golfers who just reacted to or commented on the
  // user's rounds, each one's newest round, so the menu can offer a one-tap
  // reaction back. Reciprocity is what keeps a small feed alive.
  //
  // One query for all of them (not one per golfer). Only rounds the user may
  // see come back: the database already hides other people's private rounds
  // and rounds by banned golfers, and hidden or private rounds are filtered
  // here too. A golfer whose newest round the user already reacted to is
  // left out (we don't dig up an older round instead).
  //
  // Resolves to { data: { [userId]: round } } and never throws; on any
  // problem data is {} and the menu simply shows no reaction lines.
  async getLatestRoundsToReactTo(userIds) {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : []).filter(Boolean))]
      .slice(0, MAX_FAVOR_GOLFERS);
    if (ids.length === 0) return { data: {}, error: null };

    try {
      const { data, error } = await supabase
        .from('rounds')
        .select('id, short_code, user_id, course_name, club_name, total_score, played_at, created_at')
        .in('user_id', ids)
        .not('is_deleted', 'is', true)
        .not('is_private', 'is', true)
        .order('played_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(ids.length * FAVOR_ROWS_PER_GOLFER);

      if (error) {
        console.error('Could not load rounds to react to:', error);
        return { data: {}, error };
      }

      // Rows come newest first, so the first one per golfer is their latest
      const latest = {};
      for (const round of data || []) {
        if (round?.id && ids.includes(round.user_id) && !latest[round.user_id]) {
          latest[round.user_id] = round;
        }
      }

      const roundIds = Object.values(latest).map((r) => r.id);
      if (roundIds.length === 0) return { data: {}, error: null };

      const mine = await roundsService.getUserReactions(roundIds);
      if (mine?.error) {
        // Can't tell which ones they already reacted to: offer none
        return { data: {}, error: mine.error };
      }
      const reacted = new Set((mine?.data || []).map((r) => r.round_id));

      const result = {};
      for (const [userId, round] of Object.entries(latest)) {
        if (!reacted.has(round.id)) result[userId] = round;
      }
      return { data: result, error: null };
    } catch (error) {
      console.error('Could not load rounds to react to:', error);
      return { data: {}, error };
    }
  },
};
