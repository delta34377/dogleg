import {
  suggestStarters, commentPlaceholder, splitMentions, extractMentions, withReplyMention,
  isValidUsername, DEFAULT_PLACEHOLDER, MAX_STARTERS,
} from './commentStarters'

const badge = (type) => ({ type, label: `label for ${type}` })

describe('suggestStarters', () => {
  test('your own round gets no starters', () => {
    expect(suggestStarters({ dogleg_score: 9.5, achievements: [badge('personal_best')] }, { isOwn: true })).toEqual([])
    expect(suggestStarters(null)).toEqual([])
  })

  test('an ordinary round gets friendly defaults, at least three', () => {
    const starters = suggestStarters({ dogleg_score: 5.2 })
    expect(starters).toEqual(['Nice round 👏', 'What was the highlight?', 'How was the course?'])
    expect(suggestStarters({})).toHaveLength(3)
  })

  test('achievements lead: first round, personal best, breaking 90', () => {
    expect(suggestStarters({ achievements: [badge('first_round')] })[0]).toBe('Welcome to Dogleg 👋')
    expect(suggestStarters({ achievements: [badge('personal_best')], dogleg_score: 7 })[0]).toBe('Career day 🐐')
    const broke90 = suggestStarters({ achievements: [badge('course_pr'), badge('broke_90')], dogleg_score: 7 })
    // The bigger news comes first whatever order the badges were stamped in
    expect(broke90.slice(0, 2)).toEqual(['Welcome to the 80s club 🎉', 'New course PR ⛳'])
  })

  test('a heater gets the hype and the friendly teasing', () => {
    const starters = suggestStarters({ dogleg_score: 8.4 })
    expect(starters).toContain('Heater 🔥')
    expect(starters).toContain('Who signed your card? 😂')
  })

  test('way better than usual: the sandbagger joke (strokes_vs_usual is positive when better)', () => {
    expect(suggestStarters({ dogleg_score: 8.2, strokes_vs_usual: 5.5 })).toContain('🚨 Sandbagger alert')
    expect(suggestStarters({ dogleg_score: 8.2, strokes_vs_usual: '6.0' })).toContain('🚨 Sandbagger alert')
    // Five strokes WORSE than usual is a rough day, not sandbagging
    expect(suggestStarters({ dogleg_score: 2, strokes_vs_usual: -5 })).not.toContain('🚨 Sandbagger alert')
  })

  test('a rough day gets sympathy, never a celebration or a sarcastic "nice round"', () => {
    const starters = suggestStarters({
      dogleg_score: 2.4,
      strokes_vs_usual: -9,
      achievements: [badge('course_pr'), badge('rounds_milestone')],
    })
    expect(starters).toContain("We've all been there 💀")
    expect(starters).toContain("Shake it off, next one's yours")
    expect(starters).not.toContain('Nice round 👏')
    expect(starters).not.toContain('New course PR ⛳')
    // A round-count milestone still deserves a nod
    expect(starters).toContain("That's dedication 💪")
    expect(starters.length).toBeLessThanOrEqual(MAX_STARTERS)
  })

  test('a photo gets a compliment, in either spelling', () => {
    expect(suggestStarters({ photo_url: 'https://x/y.jpg' })[0]).toBe('Great pic 📸')
    expect(suggestStarters({ photo: 'https://x/y.jpg' })[0]).toBe('Great pic 📸')
  })

  test('never more than four, never the same chip twice', () => {
    const starters = suggestStarters({
      dogleg_score: 9.6,
      strokes_vs_usual: 9,
      photo_url: 'https://x/y.jpg',
      achievements: [badge('personal_best'), badge('broke_80'), badge('course_pr'), badge('most_birdies')],
    })
    expect(starters).toHaveLength(4)
    expect(new Set(starters).size).toBe(4)
    expect(starters[0]).toBe('Career day 🐐')
  })

  test('there is always a question chip (answers score Back and Forth on the weekly card)', () => {
    // Four celebrations and no question: the last one becomes a question
    const busy = suggestStarters({
      dogleg_score: 9.6,
      strokes_vs_usual: 9,
      photo_url: 'https://x/y.jpg',
      achievements: [badge('personal_best'), badge('broke_80'), badge('course_pr'), badge('most_birdies')],
    })
    expect(busy).toEqual(['Career day 🐐', 'Welcome to the 70s club 🎉', 'Great pic 📸', 'What was the highlight?'])

    // A rough first round with a photo: sympathy first, still a question
    const rough = suggestStarters({
      dogleg_score: 2,
      photo_url: 'https://x/y.jpg',
      achievements: [badge('first_round'), badge('rounds_milestone')],
    })
    expect(rough).toHaveLength(4)
    expect(rough.slice(0, 3)).toEqual(['Welcome to Dogleg 👋', "That's dedication 💪", 'Great pic 📸'])
    expect(rough[3]).toBe('What was the highlight?')

    // Already asking something (even the teasing "Who signed your card?"):
    // nothing changes
    expect(suggestStarters({ dogleg_score: 8.4 })).toEqual([
      'Heater 🔥', 'Who signed your card? 😂', 'Nice round 👏', 'What was the highlight?',
    ])
    expect(suggestStarters({ dogleg_score: 5.2 })).toEqual(['Nice round 👏', 'What was the highlight?', 'How was the course?'])

    // Every kind of round ends up with a question in its chips
    const rounds = [
      {}, { dogleg_score: 9.9 }, { dogleg_score: 0.5, strokes_vs_usual: -12 }, { photo: 'x' },
      { dogleg_score: 8.1, strokes_vs_usual: 7, photo_url: 'x', achievements: [badge('broke_70'), badge('course_pr')] },
    ]
    rounds.forEach((round) => {
      const starters = suggestStarters(round)
      expect(starters.some((text) => text.includes('?'))).toBe(true)
      expect(starters.length).toBeLessThanOrEqual(MAX_STARTERS)
      expect(new Set(starters).size).toBe(starters.length)
    })
  })

  test('junk achievements and scores are ignored', () => {
    const starters = suggestStarters({
      dogleg_score: 'not a number',
      strokes_vs_usual: null,
      achievements: [null, 'personal_best', { type: 42 }, { type: 'unknown_thing' }],
    })
    expect(starters).toEqual(['Nice round 👏', 'What was the highlight?', 'How was the course?'])
    expect(suggestStarters({ achievements: '[{"type":"personal_best"}]' })).toHaveLength(3)
  })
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
