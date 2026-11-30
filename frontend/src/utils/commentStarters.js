// Helpers for the comment box on a round card (components/RoundCard.js,
// CommentsSection): the box's placeholder, Reply, and @mentions in comment
// text.
//
// The app offers no pre-written one-tap comments: every comment is in the
// golfer's own words. (The file keeps its old name so the imports, and the
// database comments that point here for the @mention rule, still line up.)

// A number from a database column (numeric can arrive as a string), or null
function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// The comment box's placeholder. On someone else's round that nobody has
// commented on yet it asks for the first comment by name ("Be the first to
// tell @mike how that 84 went"); everywhere else it's the plain prompt.
export const DEFAULT_PLACEHOLDER = 'Add a comment...'

export function commentPlaceholder(round, { isOwn = false, authorUsername = null } = {}) {
  const hasComments = Array.isArray(round?.comments) && round.comments.length > 0
  if (!round || isOwn || hasComments) return DEFAULT_PLACEHOLDER

  const name = isValidUsername(authorUsername) ? authorUsername : null
  const total = toNumber(round.total ?? round.total_score)
  // Only a real gross score (the database allows 9-200)
  const score = total !== null && Number.isInteger(total) && total >= 9 && total <= 200 ? total : null

  if (name && score !== null) return `Be the first to tell @${name} how that ${score} went`
  if (name) return `Be the first to tell @${name} how it went`
  return 'Be the first to comment...'
}

// Usernames are 3-20 letters, numbers and underscores (UsernameSetup.js;
// utils/invite.js has the same rule)
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/

export function isValidUsername(username) {
  return typeof username === 'string' && USERNAME_PATTERN.test(username)
}

// An @mention: "@" plus a valid username, at the start of the text or after
// a character that can't be part of a username (so "bob@example.com" is not
// a mention), and not running on into more username characters (so a
// 25-letter "@name" isn't cut down to its first 20). The leading character is
// captured so it can be kept as plain text.
const MENTION_PATTERN = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g

// Splits comment text into plain text and @mentions, in order:
//   [{ type: 'text', value: 'nice one ' },
//    { type: 'mention', value: '@Mike', username: 'mike' }]
// `username` is lower case because the app stores usernames that way, so the
// link finds the profile however it was typed. The card turns mentions into
// profile links as React elements, never as HTML.
export function splitMentions(text) {
  if (typeof text !== 'string' || text === '') return []

  const parts = []
  let last = 0
  const pushText = (value) => {
    if (!value) return
    const prev = parts[parts.length - 1]
    if (prev && prev.type === 'text') prev.value += value
    else parts.push({ type: 'text', value })
  }

  for (const match of text.matchAll(MENTION_PATTERN)) {
    const [, before, name] = match
    const start = match.index + before.length
    pushText(text.slice(last, start))
    parts.push({ type: 'mention', value: `@${name}`, username: name.toLowerCase() })
    last = start + name.length + 1
  }
  pushText(text.slice(last))
  return parts
}

// The usernames a comment mentions, lower case, each once
export function extractMentions(text) {
  return [...new Set(splitMentions(text).filter(p => p.type === 'mention').map(p => p.username))]
}

// What tapping "Reply" puts in the box: "@mike " in front of whatever the
// golfer had started typing (once, however often they tap), kept within the
// 280-character comment limit
export const COMMENT_MAX_LENGTH = 280

export function withReplyMention(current, username) {
  if (!isValidUsername(username)) return current || ''
  const text = current || ''
  const lower = username.toLowerCase()
  if (extractMentions(text).includes(lower)) return text
  const draft = text.trim()
  return `@${username} ${draft}`.slice(0, COMMENT_MAX_LENGTH)
}
