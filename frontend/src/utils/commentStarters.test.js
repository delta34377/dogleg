import * as commentHelpers from './commentStarters'
import {
  commentPlaceholder, splitMentions, extractMentions, withReplyMention,
  isValidUsername, DEFAULT_PLACEHOLDER,
} from './commentStarters'

test('there are no pre-written one-tap comments any more', () => {
  expect(commentHelpers.suggestStarters).toBeUndefined()
  expect(commentHelpers.MAX_STARTERS).toBeUndefined()
})

describe('commentPlaceholder', () => {
  const round = { total: 84, comments: [] }

  test('names the golfer and the score on a friend\'s round with no comments', () => {
    expect(commentPlaceholder(round, { authorUsername: 'mike' })).toBe('Be the first to tell @mike how that 84 went')
    expect(commentPlaceholder({ total_score: '91', comments: [] }, { authorUsername: 'mike' }))
      .toBe('Be the first to tell @mike how that 91 went')
  })

  test('without a score or a username it still asks for the first comment', () => {
    expect(commentPlaceholder({ comments: [] }, { authorUsername: 'mike' })).toBe('Be the first to tell @mike how it went')
    expect(commentPlaceholder(round, {})).toBe('Be the first to comment...')
    expect(commentPlaceholder(round, { authorUsername: 'bad name!' })).toBe('Be the first to comment...')
    expect(commentPlaceholder({ total: 4, comments: [] }, { authorUsername: 'mike' })).toBe('Be the first to tell @mike how it went')
  })

  test('your own round, or one with comments: the plain prompt', () => {
    expect(commentPlaceholder(round, { authorUsername: 'mike', isOwn: true })).toBe(DEFAULT_PLACEHOLDER)
    expect(commentPlaceholder({ total: 84, comments: [{ id: 1 }] }, { authorUsername: 'mike' })).toBe(DEFAULT_PLACEHOLDER)
    expect(DEFAULT_PLACEHOLDER).toBe('Add a comment...')
  })
})

describe('splitMentions', () => {
  test('plain text stays one piece', () => {
    expect(splitMentions('nice round')).toEqual([{ type: 'text', value: 'nice round' }])
    expect(splitMentions('')).toEqual([])
    expect(splitMentions(undefined)).toEqual([])
    expect(splitMentions({ evil: true })).toEqual([])
  })

  test('finds mentions at the start, in the middle and before punctuation', () => {
    expect(splitMentions('@Mike nice one, @sam_2!')).toEqual([
      { type: 'mention', value: '@Mike', username: 'mike' },
      { type: 'text', value: ' nice one, ' },
      { type: 'mention', value: '@sam_2', username: 'sam_2' },
      { type: 'text', value: '!' },
    ])
    expect(splitMentions("(@joe's round)")).toEqual([
      { type: 'text', value: '(' },
      { type: 'mention', value: '@joe', username: 'joe' },
      { type: 'text', value: "'s round)" },
    ])
  })

  test('only valid usernames, and never inside an email address', () => {
    expect(splitMentions('mail bob@example.com')).toEqual([{ type: 'text', value: 'mail bob@example.com' }])
    expect(splitMentions('hey @jo')).toEqual([{ type: 'text', value: 'hey @jo' }])
    const tooLong = '@abcdefghijklmnopqrstuvwxyz'
    expect(splitMentions(tooLong)).toEqual([{ type: 'text', value: tooLong }])
    expect(splitMentions('@ mike @-dash')).toEqual([{ type: 'text', value: '@ mike @-dash' }])
  })

  test('the text pieces always add back up to the original', () => {
    const text = 'yo @mike and @Sam,@kat @x bob@mail.com @twenty_chars_name_ok'
    expect(splitMentions(text).map(p => p.value).join('')).toBe(text)
  })

  test('markup is just text (the card never renders it as HTML)', () => {
    expect(splitMentions('<img src=x onerror=alert(1)> @mike')).toEqual([
      { type: 'text', value: '<img src=x onerror=alert(1)> ' },
      { type: 'mention', value: '@mike', username: 'mike' },
    ])
  })
})

describe('extractMentions and withReplyMention', () => {
  test('extractMentions lists each username once, lower case', () => {
    expect(extractMentions('@Mike @mike @sam hi')).toEqual(['mike', 'sam'])
    expect(extractMentions('nothing here')).toEqual([])
  })

  test('Reply puts "@name " in front of the draft, once', () => {
    expect(withReplyMention('', 'mike')).toBe('@mike ')
    expect(withReplyMention('great shot', 'mike')).toBe('@mike great shot')
    expect(withReplyMention('@Mike great shot', 'mike')).toBe('@Mike great shot')
    expect(withReplyMention('x'.repeat(280), 'mike')).toHaveLength(280)
    expect(withReplyMention('draft', 'no')).toBe('draft')
  })

  test('isValidUsername', () => {
    expect(isValidUsername('mike_22')).toBe(true)
    expect(isValidUsername('mi')).toBe(false)
    expect(isValidUsername('Anonymous')).toBe(true)
    expect(isValidUsername(null)).toBe(false)
  })
})
