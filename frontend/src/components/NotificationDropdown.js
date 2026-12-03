// src/components/NotificationDropdown.js
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationsService, MAX_FAVOR_GOLFERS } from '../services/notificationsService';
import { followService } from '../services/followService';
import { roundsService } from '../services/roundsService';
import { useAuth } from '../context/AuthContext';
import { getInitials } from '../utils/avatarUtils';
import { formatTimeAgo } from '../utils/dateFormat';
import { getDisplayName } from '../utils/courseNameUtils';
import { trackEvent } from '../utils/track';

// ---- What each kind of notification says and where it goes -------------
//
// The three original kinds (follow, reaction, comment) get fixed wording.
// The newer kinds come from database/social_growth.sql, which writes each one
// as a full sentence that starts with the sender's username ("mark posted a
// round: 84 at Torrey Pines"). We show that sentence with the name in bold,
// so the name is taken off the front rather than shown twice. Any kind added
// later still shows its message and opens its round, if it has one.

export const NOTIFICATION_ICONS = {
  follow: '👤',
  reaction: '👍',
  comment: '💬',
  invite_joined: '🎉',
  milestone: '🏆',
  friend_round: '⛳',
  mention: '@',
  reply: '↩️',
  partner_tag: '🤝',
  welcome: '👋',
  leaderboard: '🥇',
  invite_first_round: '🏌️',
};

export const notificationIcon = (type) => NOTIFICATION_ICONS[type] || '🔔';

const FIXED_TEXT = {
  follow: 'started following you',
  reaction: 'reacted to your round',
  comment: 'commented on your round',
};

// Only used if one of the newer kinds ever arrives without a message
const FALLBACK_TEXT = {
  invite_joined: 'joined Dogleg from your invite',
  milestone: 'had a big round',
  friend_round: 'posted a round',
  mention: 'mentioned you in a comment',
  reply: 'also commented on a round you commented on',
  partner_tag: 'played a round with you',
  leaderboard: 'moved up a leaderboard',
  invite_first_round: 'posted their first round',
};

// Kinds whose sentence we know starts with the sender's username (we've read
// the SQL that writes them). If the sender has changed their username since,
// the sentence still starts with the old one, so the first word is dropped.
const STARTS_WITH_USERNAME = new Set(['invite_joined', 'milestone', 'friend_round', 'mention', 'reply', 'invite_first_round']);
const USERNAME_WORD = /^[A-Za-z0-9_]{3,20}\s+/;

// The comment a notification is about, when there is one to show
const commentSnippet = (n) =>
  n?.comment?.content && !n.comment.is_deleted ? n.comment.content : null;

// { actorName, text }: actorName goes in bold before text, or is null when
// the sentence stands on its own (e.g. a welcome message from Dogleg).
export function describeNotification(n) {
  const name = n?.actor?.username || null;

  if (FIXED_TEXT[n?.type]) {
    return { actorName: name || 'Someone', text: FIXED_TEXT[n.type] };
  }

  let text = String(n?.message || '').replace(/\s+/g, ' ').trim();
  if (!text) {
    if (n?.type === 'welcome') return { actorName: null, text: 'Welcome to Dogleg 👋' };
    return name
      ? { actorName: name, text: FALLBACK_TEXT[n?.type] || 'sent you a notification' }
      : { actorName: null, text: 'You have a new notification' };
  }

  let actorName = null;
  if (name && text.startsWith(`${name} `)) {
    actorName = name;
    text = text.slice(name.length + 1);
  } else if (name && STARTS_WITH_USERNAME.has(n.type) && USERNAME_WORD.test(text)) {
    actorName = name;
    text = text.replace(USERNAME_WORD, '');
  }

  // "mentioned you: “great putt @mia”": the comment is shown underneath
  // anyway, so the copy inside the sentence goes
  if (n.type === 'mention' && commentSnippet(n)) {
    text = text.replace(/:\s*“.*$/, '');
  }

  return { actorName, text };
}

const roundPath = (n) =>
  n?.round_id ? `/rounds/${n.round?.short_code || n.round_id}` : null;

const profilePath = (n) =>
  n?.actor?.username ? `/profile/${n.actor.username}` : null;

// partner_tag covers two messages (database/social_growth.sql PART 6):
// "<x> played with you at ... Log your score" and "<x> logged their score
// from your round: 88". Only the first asks you to add a score.
export const isPartnerLoggedNote = (n) =>
  n?.type === 'partner_tag' && / logged their score from your round/.test(String(n?.message || ''));

// Where tapping a notification goes, or null for nowhere
export function notificationTarget(n) {
  switch (n?.type) {
    case 'follow':
    case 'invite_joined':
      // The golfer who followed you / just joined from your invite
      return profilePath(n);
    case 'partner_tag':
      // "x logged their score from your round": their round. Otherwise a
      // friend played with you: add your own score from their round (the
      // Add Round page reads ?with=)
      if (isPartnerLoggedNote(n)) return roundPath(n);
      return n.round_id ? `/add?with=${encodeURIComponent(n.round_id)}` : null;
    case 'welcome':
      return roundPath(n) || profilePath(n);
    default:
      // reaction, comment, milestone, friend_round, mention, reply,
      // leaderboard, invite_first_round ("<x> posted their first round":
      // their round, to welcome them) and anything newer: the round, if
      // there is one
      return roundPath(n);
  }
}

// Kinds whose sentence already names the round (score and course), so the
// extra "Course • 84" line would repeat it. invite_first_round names the
// course and leaves the score out on purpose (a first round is a welcome,
// not a number), so the line would only add the score.
const NO_ROUND_LINE = new Set(['milestone', 'friend_round', 'invite_joined', 'follow', 'invite_first_round']);
const SHOWS_COMMENT = new Set(['comment', 'mention', 'reply']);

// ---- Return the favor ----------------------------------------------------
//
// Someone reacted to or commented on your round: offer a one-tap reaction on
// their newest round, right in the menu. Reciprocity keeps a small feed
// going. Shown for at most MAX_FAVOR_GOLFERS people, once each (on their
// newest notification), and never for a round the user already reacted to.

export const FAVOR_REACTIONS = [
  { type: 'fire', emoji: '🔥', label: 'Fire' },
  { type: 'clap', emoji: '👏', label: 'Clap' },
  { type: 'laugh', emoji: '😂', label: 'Laugh' },
];

// Map of notification id -> the golfer to offer a reaction back to
export function pickFavorNotifications(notifications, myId, max = MAX_FAVOR_GOLFERS) {
  const picked = new Map();
  const seen = new Set();
  for (const n of notifications || []) {
    if (picked.size >= max) break;
    if (n?.type !== 'reaction' && n?.type !== 'comment') continue;
    const actorId = n.actor_id;
    if (!actorId || actorId === myId || !n.actor?.username || seen.has(actorId)) continue;
    seen.add(actorId);
    picked.set(n.id, actorId);
  }
  return picked;
}

const favorPlace = (round) => {
  const place = getDisplayName(round || {});
  return place && place !== 'Unknown Course' ? place : null;
};

const NotificationDropdown = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [followStatuses, setFollowStatuses] = useState({});
  // Return the favor: notification id -> golfer id, golfer id -> their
  // newest round, and round id -> the reaction just sent from here
  const [favorPicks, setFavorPicks] = useState(() => new Map());
  const [favorRounds, setFavorRounds] = useState({});
  const [favorSent, setFavorSent] = useState({});
  const dropdownRef = useRef(null);
  // Bumped by every load, so a slow reply from an earlier opening is ignored
  const loadIdRef = useRef(0);
  const navigate = useNavigate();
  const { user } = useAuth();

  // Check for new notifications on mount and periodically
  useEffect(() => {
    checkForNew();
    // Check every 30 seconds
    const interval = setInterval(checkForNew, 30000);
    return () => clearInterval(interval);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const checkForNew = async () => {
    const hasNewNotifs = await notificationsService.hasNewNotifications();
    setHasNew(hasNewNotifs);
  };

  const loadNotifications = async () => {
    const loadId = ++loadIdRef.current;
    setLoading(true);
    const { data } = await notificationsService.getNotifications();
    if (loadId !== loadIdRef.current) return;
    // A notification whose round no longer exists (or can't be seen any
    // more) has nowhere to go — don't show a dead entry
    const usable = (data || []).filter(n => !(n.round_id && !n.round));
    setNotifications(usable);

    // Return the favor: the rounds arrive after the list is already showing
    const picks = pickFavorNotifications(usable, user?.id);
    setFavorPicks(picks);
    setFavorRounds({});
    setFavorSent({});
    if (picks.size > 0) {
      notificationsService.getLatestRoundsToReactTo([...picks.values()])
        .then(({ data: rounds }) => {
          if (loadId === loadIdRef.current) setFavorRounds(rounds || {});
        })
        .catch(() => {});
    }

    // Get follow statuses for follow notifications
    // (invite_joined too: "joined from your invite. Follow them back?")
    const followNotifs = usable.filter(n => n.type === 'follow' || n.type === 'invite_joined');
    if (followNotifs.length > 0) {
      const actorIds = followNotifs.map(n => n.actor_id);
      const statuses = await followService.getFollowStatuses(actorIds);
      if (loadId !== loadIdRef.current) return;
      setFollowStatuses(statuses || {});
    }

    setLoading(false);
  };

  const handleBellClick = async () => {
    if (!isOpen) {
      setIsOpen(true);
      await loadNotifications();
      // Mark as checked after opening
      await notificationsService.markAsChecked();
      setHasNew(false);
    } else {
      setIsOpen(false);
    }
  };

  const goTo = (path) => {
    if (!path) return;
    setIsOpen(false);
    // The round page uses this to send Back to the right place
    navigate(path, path.startsWith('/rounds/') ? { state: { from: 'notifications' } } : undefined);
  };

  const handleNotificationClick = (notification) => {
    const path = notificationTarget(notification);
    if (path) {
      goTo(path);
    } else {
      setIsOpen(false);
    }
  };

  const handleFollowBack = async (actorId, e) => {
    e.stopPropagation(); // Prevent navigation
    await followService.followUser(actorId);
    setFollowStatuses(prev => ({ ...prev, [actorId]: true }));
  };

  // One tap from the menu: react to their round without leaving it
  const handleFavorReaction = async (round, reactionType, e) => {
    e.stopPropagation();
    if (favorSent[round.id]) return;
    setFavorSent(prev => ({ ...prev, [round.id]: reactionType }));
    trackEvent('return_favor_react', { reaction: reactionType });

    const { error, superseded } = await roundsService.saveReaction(round.id, reactionType, true);
    if (error && !superseded) {
      console.error('Failed to save reaction:', error);
      // Put the buttons back so they can try again
      setFavorSent(prev => {
        const next = { ...prev };
        delete next[round.id];
        return next;
      });
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Icon Button */}
      <button
        onClick={handleBellClick}
        className="relative p-1.5 sm:p-2 rounded-lg hover:bg-gray-100 transition-colors"
        title="Notifications"
        aria-label="Notifications"
      >
        <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>

        {/* Red Dot for New Notifications */}
        {hasNew && (
          <span className="absolute top-1 right-1 sm:top-1.5 sm:right-1.5 w-2 h-2 bg-red-500 rounded-full"></span>
        )}
      </button>

  {/* Dropdown */}
{isOpen && (
  <>
    {/* Mobile overlay backdrop */}
    <div
      className="sm:hidden fixed inset-0 z-40"
      onClick={() => setIsOpen(false)}
    />

    {/* Dropdown with fixed positioning on mobile */}
    <div className="fixed sm:absolute top-16 sm:top-auto sm:mt-2
      inset-x-2 sm:inset-x-auto sm:left-0 sm:right-auto
      sm:w-96
      bg-white rounded-xl shadow-xl border border-gray-200
      z-50
      max-h-[50vh] sm:max-h-[70vh]
      overflow-hidden animate-fade-in">

      <div className="p-3 border-b border-gray-200">
        <h3 className="font-semibold text-gray-900">Notifications</h3>
        <p className="text-xs text-gray-500">Last 30 days</p>
      </div>

      <div className="overflow-y-auto max-h-[calc(50vh-60px)] sm:max-h-[calc(70vh-60px)]">
        {loading ? (
          <div className="p-4 text-center text-gray-500">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600 mx-auto"></div>
          </div>
        ) : notifications.length === 0 ? (
          <div className="p-6 sm:p-8 text-center text-gray-500">
            <p>No notifications yet</p>
            <p className="text-sm mt-1">When someone interacts with your rounds, you'll see it here</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {notifications.map((notification) => {
              const { actorName, text } = describeNotification(notification);
              const snippet = SHOWS_COMMENT.has(notification.type) ? commentSnippet(notification) : null;
              const favorActor = favorPicks.get(notification.id);
              const favorRound = favorActor ? favorRounds[favorActor] : null;
              const favorPlaceName = favorRound ? favorPlace(favorRound) : null;
              const sentReaction = favorRound ? favorSent[favorRound.id] : null;

              return (
              <div
                key={notification.id}
                onClick={() => handleNotificationClick(notification)}
                className="p-2.5 sm:p-3 hover:bg-gray-50 cursor-pointer"
                data-testid="notification"
              >
                <div className="flex gap-2 sm:gap-3">
                  {/* Avatar, with a small badge saying what kind of notification it is */}
                  <div className="relative flex-shrink-0">
                    {notification.actor?.avatar_url ? (
                      <img
                        src={notification.actor.avatar_url}
                        alt={notification.actor.username}
                        className="w-8 h-8 sm:w-10 sm:h-10 rounded-full"
                      />
                    ) : (
                      <div className="w-8 h-8 sm:w-10 sm:h-10 bg-green-100 rounded-full flex items-center justify-center">
                        <span className="text-green-700 font-semibold text-xs sm:text-sm">
                          {/* No sender (e.g. a note from Dogleg itself): the kind's icon */}
                          {(notification.actor && getInitials(notification.actor)) || notificationIcon(notification.type)}
                        </span>
                      </div>
                    )}
                    {notification.actor && (
                      <span
                        className="absolute -bottom-1 -right-1 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-white shadow ring-1 ring-gray-100 flex items-center justify-center text-[9px] sm:text-[11px] font-bold text-green-700 leading-none"
                        data-testid="notification-icon"
                        aria-hidden="true"
                      >
                        {notificationIcon(notification.type)}
                      </span>
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900 break-words">
                      {actorName && (
                        <>
                          <span className="font-semibold">{actorName}</span>
                          {' '}
                        </>
                      )}
                      {text}
                    </p>

                    {/* What they said */}
                    {snippet && (
                      <p className="text-xs text-gray-600 mt-0.5 truncate italic">
                        “{snippet}”
                      </p>
                    )}

                    {/* Which round, when the sentence doesn't already say */}
                    {notification.round && !NO_ROUND_LINE.has(notification.type) && (
                      <p className="text-xs text-gray-500 mt-0.5 truncate tabular-nums">
                        {notification.round.course_name} • {notification.round.total_score}
                      </p>
                    )}

                    {/* Follow back button */}
                    {(notification.type === 'follow' || notification.type === 'invite_joined') && notification.actor_id && !followStatuses[notification.actor_id] && notification.actor_id !== user?.id && (
                      <button
                        onClick={(e) => handleFollowBack(notification.actor_id, e)}
                        className="mt-1 text-xs bg-green-600 text-white px-3 py-1.5 rounded-full hover:bg-green-700"
                      >
                        Follow back
                      </button>
                    )}

                    {/* Played together: add your score, or just look at theirs */}
                    {notification.type === 'partner_tag' && notification.round_id && !isPartnerLoggedNote(notification) && (
                      <div className="mt-1 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); goTo(notificationTarget(notification)); }}
                          className="text-xs bg-green-600 text-white px-3 py-1.5 rounded-full hover:bg-green-700"
                        >
                          Add your score
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); goTo(roundPath(notification)); }}
                          className="text-xs font-medium text-green-700 hover:underline"
                        >
                          View round
                        </button>
                      </div>
                    )}

                    <p className="text-xs text-gray-400 mt-1">
                      {formatTimeAgo(notification.created_at)}
                    </p>

                    {/* Return the favor: a reaction on their newest round */}
                    {favorRound && (
                      <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-gray-50 pl-2 pr-1 py-1">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); goTo(`/rounds/${favorRound.short_code || favorRound.id}`); }}
                          className="flex-1 min-w-0 text-left text-xs text-gray-600 truncate hover:text-gray-900"
                        >
                          <span className="font-medium text-gray-700">Return the favor</span>
                          {' · '}
                          <span className="tabular-nums">{favorRound.total_score}</span>
                          {favorPlaceName ? ` at ${favorPlaceName}` : ''}
                        </button>
                        {sentReaction ? (
                          <span className="flex-shrink-0 px-2 text-xs font-medium text-green-700" role="status">
                            {FAVOR_REACTIONS.find(r => r.type === sentReaction)?.emoji} Sent
                          </span>
                        ) : (
                          FAVOR_REACTIONS.map(({ type, emoji, label }) => (
                            <button
                              key={type}
                              type="button"
                              onClick={(e) => handleFavorReaction(favorRound, type, e)}
                              aria-label={`${label} on ${actorName}'s round`}
                              title={label}
                              className="flex-shrink-0 w-8 h-8 rounded-full bg-white border border-gray-200 hover:border-green-300 text-base leading-none flex items-center justify-center"
                            >
                              {emoji}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  </>
)}
    </div>
  );
};

export default NotificationDropdown;
