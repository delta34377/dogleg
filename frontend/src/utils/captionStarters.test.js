import { suggestCaptions, countBirdies, MAX_CAPTION_STARTERS } from './captionStarters'

const round = (extra = {}) => ({
  total_score: 88,
  front9: null,
  back9: null,
  dogleg_score: 6.0,
  strokes_vs_usual: 0,
  achievements: [],
  ...extra,
})

describe('suggestCaptions', () => {
  it('always offers 3-4 ideas, even for a plain round', () => {
    const ideas = suggestCaptions(round())
    expect(ideas.length).toBeGreaterThanOrEqual(3)
    expect(ideas.length).toBeLessThanOrEqual(MAX_CAPTION_STARTERS)
    expect(ideas).toContain('Windy one')
    expect(suggestCaptions(null).length).toBeGreaterThanOrEqual(3)
  })

  it('leads with what the stats engine stamped on the round', () => {
    const ideas = suggestCaptions(round({
      achievements: [{ type: 'broke_90', label: '💯 First time breaking 90' }, { type: 'personal_best', label: 'PB' }],
    }))
    expect(ideas.slice(0, 2)).toEqual(['New personal best!', 'Broke 90!'])
  })

  it('accepts achievements as bare strings and ignores junk', () => {
    expect(suggestCaptions(round({ achievements: ['course_pr', null, 42, { nope: true }] }))[0]).toBe('New best on this course')
  })

  it('notices a back nine that saved the day, and a hot start', () => {
    expect(suggestCaptions(round({ front9: 47, back9: 41 }))).toContain('Back nine saved me')
    expect(suggestCaptions(round({ front9: 41, back9: 47 }))).toContain('Hot start on the front')
    // Close nines, or a single nine: nothing to say
    const close = suggestCaptions(round({ front9: 44, back9: 43 }))
    expect(close).not.toContain('Back nine saved me')
    expect(close).not.toContain('Hot start on the front')
    expect(suggestCaptions(round({ front9: 44, back9: null }))).not.toContain('Back nine saved me')
  })

  it('celebrates a great day and a better-than-usual one', () => {
    expect(suggestCaptions(round({ dogleg_score: 8.4 }))).toContain("Best I've hit it in a while")
    expect(suggestCaptions(round({ dogleg_score: '6.9', strokes_vs_usual: '3.5' }))).toContain('Better than my usual')
  })

  it('is kind on a rough day', () => {
    const ideas = suggestCaptions(round({ dogleg_score: 2.1, strokes_vs_usual: -6 }))
    expect(ideas).toContain('Tough day, good company')
    expect(ideas).not.toContain("Best I've hit it in a while")
  })

  it('counts birdies from the hole scores and the par card', () => {
    const pars = [4, 4, 3, 5, 4, 4, 3, 5, 4]
    expect(suggestCaptions(round({ scores_by_hole: [3, 5, 3, 6, 4, 5, 4, 6, 5], course_pars: pars }))).toContain('Got a birdie today')
    expect(suggestCaptions(round({ holes: [3, 3, 3, 6, 4, 5, 4, 6, 5], coursePars: pars }))).toContain('2 birdies today')
  })

  it('never repeats an idea and never shows more than four', () => {
    const ideas = suggestCaptions(round({
      achievements: ['personal_best', 'broke_80', 'broke_90', 'course_pr'],
      dogleg_score: 9.1, front9: 41, back9: 36,
      scores_by_hole: [3, 3], course_pars: [4, 4],
    }))
    expect(ideas).toHaveLength(MAX_CAPTION_STARTERS)
    expect(new Set(ideas).size).toBe(ideas.length)
  })
})

describe('countBirdies', () => {
  it('needs both the scores and the par card', () => {
    expect(countBirdies({ scores_by_hole: [3, 3] })).toBe(0)
    expect(countBirdies({ course_pars: [4, 4] })).toBe(0)
    expect(countBirdies({ scores_by_hole: [3, null, '2'], course_pars: [4, 4, '3'] })).toBe(2)
    expect(countBirdies({ scores_by_hole: [3], course_pars: [null] })).toBe(0)
  })
})
