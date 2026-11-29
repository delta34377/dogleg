import {
  HOLES, MINUS, formatToPar, thruText, weekRange, seasonOfWeek, monthOfWeek, isWinterWeek, bagTagLabel,
  collapsedSummary, holeStepText, introLine, revealLines, shareText, shouldShowReveal, progressDelta,
  progressToastText, postRoundTeeLine, roundMayCount, ringClass, ringLabel, lastWeekChipText, titlePillText, tierFor,
  namesText, rulesOf, DEFAULT_RULES, bookHasContent, bookSeasonLine, bookNextTitleLine, bookCollectiblesLine, bookCardPrLine,
  bookPastTitlesLine, bookAceNamesLine, bookThisWeekText, cardOpenKey, cardRevealKey, cardIntroKey,
  readCardOpen, writeCardOpen, readRevealSeen, writeRevealSeen, readIntroSeen, markIntroSeen,
} from './weeklyCard'

// The weekly card's pure helpers: how a card reads, and every line of copy
// from docs/weekly_card.md ("Where it shows, and the copy" and "The weekly
// moment"). The expected strings here are the spec's, word for word.

const M = MINUS

// A card in the shape cardService.normalizeWeeklyCard returns
function card({ marks = {}, thru, to_par: toPar, signed, tier = null, winter = false, ...extra } = {}) {
  const holes = HOLES.map((hole) => ({
    ...hole,
    mark: marks[hole.key] || null,
    n: 0,
    days: null,
    photo: false,
    who: [],
    next: null,
  }))
  const marked = holes.filter((h) => h.mark).length
  return {
    enabled: true,
    week_start: '2026-11-30',
    ends_at: '2026-12-07T08:00:00Z',
    winter,
    rules: { sign_needed: winter ? 2 : 3, red_at: -4, lights_out_at: -6 },
    holes,
    thru: thru ?? marked,
    to_par: toPar ?? 0,
    signed: signed ?? marked >= (winter ? 2 : 3),
    tier,
    last_week: null,
    friends_in_red: [],
    friends_in_red_count: 0,
    season: null,
    hints: { follows: 5, friend_round: null, new_golfer_rounds: [] },
    ...extra,
  }
}

const hole = (key, extra = {}) => ({ ...HOLES.find((h) => h.key === key), mark: null, n: 0, days: null, photo: false, who: [], next: null, ...extra })

describe('numbers and dates', () => {
  test('formatToPar: E, a real minus sign, and + just in case', () => {
    expect(formatToPar(0)).toBe('E')
    expect(formatToPar(-3)).toBe(`${M}3`)
    expect(formatToPar(-3)).toBe('−3')
    expect(formatToPar(1)).toBe('+1')
    expect(formatToPar(null)).toBe('E')
    expect(formatToPar('nope')).toBe('E')
  })

  test('thruText', () => {
    expect(thruText({ to_par: -2, thru: 3 })).toBe(`${M}2 thru 3`)
    expect(thruText({ to_par: 0, thru: 2 })).toBe('E thru 2')
  })

  test('weekRange across months and years, without new Date(yyyy-mm-dd)', () => {
    expect(weekRange('2026-11-30')).toBe('Nov 30–Dec 6')
    expect(weekRange('2026-12-07')).toBe('Dec 7–13')
    expect(weekRange('2026-12-28')).toBe('Dec 28–Jan 3')
    expect(weekRange('2024-02-26')).toBe('Feb 26–Mar 3')
    expect(weekRange('2026-02-30')).toBe('')
    expect(weekRange(null)).toBe('')
  })

  test("a week's season, month and winter come from its Thursday", () => {
    expect(seasonOfWeek('2026-12-28')).toBe(2026)
    expect(monthOfWeek('2026-12-28')).toBe(12)
    expect(seasonOfWeek('2029-12-31')).toBe(2030)
    // The launch week (Thursday Dec 3) is under winter rules
    expect(isWinterWeek('2026-11-30')).toBe(true)
    expect(isWinterWeek('2026-11-23')).toBe(false)
    expect(isWinterWeek('2027-02-22')).toBe(true)
    expect(isWinterWeek('2027-03-01')).toBe(false)
  })

  test('bag tag months', () => {
    expect(bagTagLabel(11)).toBe('Nov')
    expect(bagTagLabel(12)).toBe('Dec ❄️')
    expect(bagTagLabel(1)).toBe('Jan ❄️')
    expect(bagTagLabel(2)).toBe('Feb ❄️')
    expect(bagTagLabel(3)).toBe('Mar')
    expect(bagTagLabel(13)).toBe('')
  })

  test('tierFor: −3 signed, −4 red, −6 Lights out, nothing unsigned', () => {
    expect(tierFor(-3, true)).toBe('signed')
    expect(tierFor(-4, true)).toBe('red')
    expect(tierFor(-5, true)).toBe('red')
    expect(tierFor(-6, true)).toBe('lights_out')
    expect(tierFor(-9, false)).toBeNull()
  })

  test('namesText', () => {
    expect(namesText(['mike'], 1)).toBe('@mike')
    expect(namesText(['mike', 'sara'], 2)).toBe('@mike and @sara')
    expect(namesText(['mike', 'sara', 'jen'], 3)).toBe('@mike, @sara and @jen')
    expect(namesText(['mike', 'sara', 'jen'], 5)).toBe('@mike, @sara, @jen and 2 more')
    expect(namesText([], 2)).toBe('2 golfers')
    expect(namesText([], 1, 'Dogleg golfer')).toBe('1 Dogleg golfer')
  })
})

describe('collapsedSummary', () => {
  test('winter and thru 0', () => {
    expect(collapsedSummary(card({ winter: true }))).toBe('❄️ Winter rules · 2 holes sign your card')
  })

  test('thru 0', () => {
    expect(collapsedSummary(card())).toBe('New card · 6 holes, no bogeys')
  })

  test('not signed yet: how many holes sign it', () => {
    expect(collapsedSummary(card({ marks: { tee: 'par', gallery: 'birdie' }, to_par: -1 })))
      .toBe(`${M}1 thru 2 · 1 more hole signs it`)
    expect(collapsedSummary(card({ marks: { tee: 'par' } })))
      .toBe('E thru 1 · 2 more holes sign it')
    // (winter: 2 sign it)
    expect(collapsedSummary(card({ winter: true, marks: { tee: 'birdie' }, to_par: -1 })))
      .toBe(`${M}1 thru 1 · 1 more hole signs it`)
  })

  test('signed: strokes to a red ring', () => {
    const signed = card({ marks: { tee: 'birdie', gallery: 'birdie', answers: 'par', welcome: 'par' }, to_par: -2, tier: 'signed' })
    expect(collapsedSummary(signed)).toBe(`Signed · ${M}2 thru 4 · 2 more under for a red ring`)
  })

  test('in the red: strokes to Lights out', () => {
    const red = card({ thru: 5, to_par: -4, signed: true, tier: 'red' })
    expect(collapsedSummary(red)).toBe(`In the red · ${M}4 thru 5 · 2 more for Lights out`)
  })

  test('Lights out', () => {
    expect(collapsedSummary(card({ thru: 6, to_par: -7, signed: true, tier: 'lights_out' })))
      .toBe(`Lights out ★ · ${M}7 thru 6`)
  })

  test('the intro line, with the backfilled cards when there are some', () => {
    expect(introLine(card())).toBe('New: a weekly card for the social side of golf. Six holes, no bogeys.')
    expect(introLine(card({ season: { signed: 2 } })))
      .toBe('New: a weekly card for the social side of golf. Six holes, no bogeys. We scored your last few weeks: 2 cards signed.')
    expect(introLine(card({ season: { signed: 1 } }))).toMatch(/1 card signed\.$/)
  })
})

describe('holeStepText', () => {
  const c = card()

  test('Tee It Up', () => {
    expect(holeStepText(hole('tee'), c)).toEqual({
      text: 'Post a round you played this week.', sub: null, cta: { kind: 'add_round', to: '/add', label: 'Add Round' },
    })
    expect(holeStepText(hole('tee', { mark: 'par', n: 1 }), c)).toEqual({
      text: 'Posted. A photo, or a round on another day, makes it a birdie.', sub: null, cta: { kind: 'add_round', to: '/add', label: 'Add Round' },
    })
    expect(holeStepText(hole('tee', { mark: 'birdie', n: 1, days: 1, photo: true }), c))
      .toEqual({ text: 'Birdie: 1 round with a photo.', sub: null, cta: null })
    expect(holeStepText(hole('tee', { mark: 'birdie', n: 2, days: 2 }), c).text).toBe('Birdie: 2 rounds this week.')
  })

  test('Gallery', () => {
    const noFollows = card({ hints: { follows: 0, friend_round: null, new_golfer_rounds: [] } })
    expect(holeStepText(hole('gallery'), noFollows)).toEqual({
      text: 'Follow a few golfers to play this hole.', sub: null, cta: { kind: 'find_golfers', to: '/search-users', label: 'Find golfers' },
    })

    // No hint: no button. ("A few words": "Nice!" alone has too few
    // letters to score, and this is the line golfers act on)
    expect(holeStepText(hole('gallery'), c)).toEqual({ text: 'Comment a few words on a round by a golfer you follow.', sub: null, cta: null })

    const withHint = card({ hints: { follows: 4, friend_round: { round_id: 'r1', short_code: 'AB12', username: 'mike' }, new_golfer_rounds: [] } })
    expect(holeStepText(hole('gallery'), withHint).cta).toEqual({ kind: 'round', to: '/rounds/AB12', label: 'Comment' })
    const idOnly = card({ hints: { follows: 4, friend_round: { round_id: 'r1', short_code: null }, new_golfer_rounds: [] } })
    expect(holeStepText(hole('gallery'), idOnly).cta.to).toBe('/rounds/r1')

    expect(holeStepText(hole('gallery', { mark: 'par', n: 1, next: { mark: 'birdie', need: 2 } }), withHint))
      .toEqual({ text: '1 friend cheered. 2 more for a birdie.', sub: null, cta: { kind: 'round', to: '/rounds/AB12', label: 'Comment' } })
    expect(holeStepText(hole('gallery', { mark: 'par', n: 2 }), c).text).toBe('2 friends cheered. 1 more for a birdie.')
    expect(holeStepText(hole('gallery', { mark: 'birdie', n: 3 }), c)).toEqual({ text: 'Birdie: 3 friends cheered.', sub: null, cta: null })
  })

  test('Back and Forth, always with the second line', () => {
    const sub = 'Your answers score on their card.'
    expect(holeStepText(hole('answers'), c)).toEqual({
      text: "Scores when someone answers your comment: the round's golfer, or anyone who @mentions you.", sub, cta: null,
    })
    expect(holeStepText(hole('answers', { mark: 'par', n: 1, who: ['mike'], next: { mark: 'birdie', need: 1 } }), c))
      .toEqual({ text: '@mike answered you. 1 more golfer for a birdie.', sub, cta: null })
    expect(holeStepText(hole('answers', { mark: 'birdie', n: 2, who: ['mike', 'sara'], next: { mark: 'eagle', need: 1 } }), c).text)
      .toBe('@mike and @sara answered. 1 more for an eagle.')
    expect(holeStepText(hole('answers', { mark: 'eagle', n: 3, who: ['mike', 'sara', 'jen'] }), c).text)
      .toBe('Eagle: @mike, @sara and @jen answered you.')
  })

  test('Welcome Committee', () => {
    const hint = (commenters) => card({
      hints: { follows: 3, friend_round: null, new_golfer_rounds: [{ round_id: 'r9', short_code: 'NEW1', user_id: 'u9', username: 'sam', commenters }] },
    })
    const sayHi = { kind: 'round', to: '/rounds/NEW1', label: 'Say hi' }
    expect(holeStepText(hole('welcome'), hint(0)))
      .toEqual({ text: "@sam is new to Dogleg. Nobody's said hi yet.", sub: null, cta: sayHi })
    expect(holeStepText(hole('welcome'), hint(1)).text).toBe('@sam is new to Dogleg. 1 golfer said hi.')
    expect(holeStepText(hole('welcome'), hint(2)).text).toBe('@sam is new to Dogleg. 2 golfers said hi.')
    expect(holeStepText(hole('welcome'), c)).toEqual({ text: "Say hi on a new golfer's first rounds.", sub: null, cta: null })

    expect(holeStepText(hole('welcome', { mark: 'par', n: 1 }), hint(0)))
      .toEqual({ text: 'You welcomed 1 new golfer. 1 more for a birdie.', sub: null, cta: sayHi })
    // [Say hi] only when there is a hint
    expect(holeStepText(hole('welcome', { mark: 'par', n: 1 }), c).cta).toBeNull()
    expect(holeStepText(hole('welcome', { mark: 'birdie', n: 2 }), c).text).toBe('Birdie: you welcomed 2 new golfers.')
  })

  test('Playing Partners', () => {
    // Tagging happens when you post (the post-round screen), so the button
    // is Add Round: My Rounds has no way to tag anyone. And it "can" score:
    // the friend has to be an established golfer and both rounds must count.
    expect(holeStepText(hole('partners'), c)).toEqual({
      text: 'Tag who you played with when you post a round. It can score once a Dogleg friend logs their own score of that game.',
      sub: null,
      cta: { kind: 'add_round', to: '/add', label: 'Add Round' },
    })
    expect(holeStepText(hole('partners', { mark: 'par', n: 1, who: ['mike'] }), c).text)
      .toBe('Played with @mike. 1 more Dogleg partner for a birdie.')
    expect(holeStepText(hole('partners', { mark: 'birdie', n: 2, who: ['mike', 'sara'] }), c).text)
      .toBe('Played with @mike and @sara. 1 more for a full foursome.')
    expect(holeStepText(hole('partners', { mark: 'eagle', n: 3, who: ['mike', 'sara', 'jen'] }), c))
      .toEqual({ text: 'Eagle: a full foursome on Dogleg.', sub: null, cta: null })
  })

  test('Bring a Friend', () => {
    const invite = { kind: 'invite', to: null, label: 'Invite' }
    expect(holeStepText(hole('friend'), c))
      .toEqual({ text: 'A friend joins from your invite: par. Their first round: hole-in-one.', sub: null, cta: invite })
    expect(holeStepText(hole('friend', { mark: 'par', n: 1 }), c))
      .toEqual({ text: '1 friend joined from your invite. Their first round is a hole-in-one.', sub: null, cta: invite })
    expect(holeStepText(hole('friend', { mark: 'ace', n: 0, who: ['jake'] }), c))
      .toEqual({ text: 'Hole-in-one! @jake posted their first round.', sub: null, cta: null })
  })
})

describe('tuned rules: the copy shows the database\'s numbers', () => {
  // The founder can lower a bar in dogleg_card_rules() (database/README.md,
  // "Tuning the numbers"); the rows must then say what the database counted,
  // not the default bar
  const tuned = card({
    rules: { sign_needed: 3, red_at: -5, lights_out_at: -7, gallery_birdie: 2, welcome_birdie: 3, answers_birdie: 3, answers_eagle: 4, partners_birdie: 3, partners_eagle: 4 },
  })

  test('a birdie or an eagle says the real count', () => {
    expect(holeStepText(hole('gallery', { mark: 'birdie', n: 2 }), tuned).text).toBe('Birdie: 2 friends cheered.')
    expect(holeStepText(hole('welcome', { mark: 'birdie', n: 3 }), tuned).text).toBe('Birdie: you welcomed 3 new golfers.')
    expect(holeStepText(hole('answers', { mark: 'eagle', n: 4, who: ['a', 'b', 'c'] }), tuned).text)
      .toBe('Eagle: @a, @b, @c and 1 more answered you.')
    expect(holeStepText(hole('answers', { mark: 'birdie', n: 3, who: ['a', 'b', 'c'], next: { mark: 'eagle', need: 1 } }), tuned).text)
      .toBe('@a, @b and @c answered. 1 more for an eagle.')
    // (4 partners for an eagle: three is already a foursome, so it says eagle)
    expect(holeStepText(hole('partners', { mark: 'birdie', n: 3, who: ['a', 'b', 'c'], next: { mark: 'eagle', need: 1 } }), tuned).text)
      .toBe('Played with @a, @b and @c. 1 more for an eagle.')
    expect(holeStepText(hole('partners', { mark: 'eagle', n: 4, who: ['a', 'b', 'c'] }), tuned).text)
      .toBe('Eagle: played with @a, @b, @c and 1 more.')
    // (2 partners for an eagle: a threesome, never "a full foursome")
    const easy = card({ rules: { partners_birdie: 1, partners_eagle: 2 } })
    expect(holeStepText(hole('partners', { mark: 'birdie', n: 1, who: ['a'], next: { mark: 'eagle', need: 1 } }), easy).text)
      .toBe('Played with @a. 1 more for an eagle.')
    expect(holeStepText(hole('partners', { mark: 'eagle', n: 2, who: ['a', 'b'] }), easy).text)
      .toBe('Eagle: played with @a and @b.')
    // A bar tuned down to 1 friend still reads as English
    const one = card({ rules: { gallery_birdie: 1 } })
    expect(holeStepText(hole('gallery', { mark: 'birdie', n: 1 }), one).text).toBe('Birdie: 1 friend cheered.')
  })

  test('with no count from the database, the rule\'s own number fills in', () => {
    expect(holeStepText(hole('gallery', { mark: 'birdie', n: 0 }), tuned).text).toBe('Birdie: 2 friends cheered.')
    expect(holeStepText(hole('gallery', { mark: 'birdie', n: 0 }), card()).text).toBe('Birdie: 3 friends cheered.')
    // ... and so does "how many more" when next is missing
    expect(holeStepText(hole('gallery', { mark: 'par', n: 1 }), tuned).text).toBe('1 friend cheered. 1 more for a birdie.')
    expect(holeStepText(hole('welcome', { mark: 'par', n: 1 }), tuned).text).toBe('You welcomed 1 new golfer. 2 more for a birdie.')
  })

  test('the strip summary uses the same rules', () => {
    const signed = card({ rules: tuned.rules, thru: 4, to_par: -1, signed: true, tier: 'signed' })
    expect(collapsedSummary(signed)).toBe(`Signed · ${M}1 thru 4 · 4 more under for a red ring`)
  })

  test('rulesOf: the card\'s numbers, defaults for anything missing or odd', () => {
    expect(rulesOf(null)).toEqual(DEFAULT_RULES)
    expect(rulesOf({ winter: true }).sign_needed).toBe(2)
    expect(rulesOf(tuned)).toMatchObject({ red_at: -5, lights_out_at: -7, gallery_birdie: 2 })
    expect(rulesOf({ rules: { red_at: 3, gallery_birdie: -1, answers_eagle: 'x', welcome_birdie: true, sign_needed: 0 } }))
      .toEqual(DEFAULT_RULES)
  })
})

describe('the Monday reveal', () => {
  const lastWeek = (extra = {}) => ({
    week_start: '2026-11-30',
    thru: 5,
    to_par: -4,
    tier: 'red',
    holes: [
      { key: 'tee', mark: 'birdie' }, { key: 'gallery', mark: 'par' }, { key: 'answers', mark: 'eagle' },
      { key: 'welcome', mark: null }, { key: 'partners', mark: 'par' }, { key: 'friend', mark: 'ace' },
    ],
    news: { card_pr: false, new_tag: null, new_title: null },
    ...extra,
  })

  test('the headline for each tier', () => {
    expect(revealLines(card({ last_week: lastWeek({ tier: 'lights_out', to_par: -7, thru: 6 }) })).headline)
      .toBe(`★ Lights out last week: ${M}7. Gold ring all week.`)
    expect(revealLines(card({ last_week: lastWeek() })).headline)
      .toBe(`🔴 Last week: ${M}4 thru 5, in the red. Your red ring is on all week.`)
    expect(revealLines(card({ last_week: lastWeek({ tier: 'signed', to_par: -2, thru: 4 }) })).headline)
      .toBe(`✍️ Last week's card is signed: ${M}2 thru 4.`)
  })

  test('raises of the bar, else the season count', () => {
    const news = { card_pr: true, new_tag: 12, new_title: 'regular' }
    expect(revealLines(card({ last_week: lastWeek({ news }) })).news)
      .toBe("New card PR · New bag tag: December ❄️ · You're a Regular for 2026")
    expect(revealLines(card({ last_week: lastWeek({ news: { card_pr: false, new_tag: 11, new_title: null } }) })).news)
      .toBe('New bag tag: November')
    expect(revealLines(card({ last_week: lastWeek(), season: { year: 2026, red: 3 } })).news).toBe('3 in the red this season')
    expect(revealLines(card({ last_week: lastWeek(), season: { year: 2026, red: 0 } })).news).toBe('')
    // The week of Dec 28 2026 belongs to 2026, even when this week is 2027's
    expect(revealLines(card({
      week_start: '2027-01-04',
      last_week: lastWeek({ week_start: '2026-12-28', news: { card_pr: false, new_tag: null, new_title: 'club_captain' } }),
      season: { year: 2027, red: 0 },
    })).news).toBe("You're a Club Captain for 2026")
  })

  test('friends in the red: positive only, at most three names', () => {
    const friends = [
      { user_id: 'a', username: 'mike', to_par: -6, tier: 'lights_out' },
      { user_id: 'b', username: 'jen', to_par: -4, tier: 'red' },
      { user_id: 'c', username: 'sam', to_par: -4, tier: 'red' },
      { user_id: 'd', username: 'kai', to_par: -4, tier: 'red' },
    ]
    const lines = revealLines(card({ last_week: lastWeek(), friends_in_red: friends, friends_in_red_count: 5 }))
    expect(lines.friends.text).toBe(`Also in the red: @mike ${M}6 ★, @jen ${M}4, @sam ${M}4 +2 more`)
    expect(lines.friends.people.map((p) => p.username)).toEqual(['mike', 'jen', 'sam'])
    expect(revealLines(card({ last_week: lastWeek(), friends_in_red: [], friends_in_red_count: 0 })).friends).toBeNull()
  })

  test('the exact share text', () => {
    expect(shareText({ lastWeek: lastWeek(), inviteUrl: 'https://www.dogleg.io/join/mark' })).toBe([
      `My Dogleg card · Nov 30–Dec 6 · ${M}4 (In the red)`,
      '⭕⚪🎯⬜⚪⛳',
      'Tee · Gallery · Back & forth · Welcome · Partners · Friend',
      'Play along: https://www.dogleg.io/join/mark',
    ].join('\n'))
  })

  test('the share text leaves the invite line out without a link, and names each tier', () => {
    const text = shareText({ lastWeek: lastWeek({ tier: 'lights_out', to_par: -7 }), inviteUrl: null })
    expect(text.split('\n')).toHaveLength(3)
    expect(text).toMatch(/\(Lights out\)$/m)
    expect(shareText({ lastWeek: lastWeek({ tier: 'signed', to_par: 0 }) }).split('\n')[0])
      .toBe('My Dogleg card · Nov 30–Dec 6 · E (Card signed)')
  })

  describe('shouldShowReveal (this card week starts Monday Dec 7)', () => {
    const c2 = card({ week_start: '2026-12-07', last_week: lastWeek() })
    // Local times (CI runs in Los Angeles; these are built in the local zone)
    const monday = new Date(2026, 11, 7, 0, 5)
    const wednesdayLate = new Date(2026, 11, 9, 23, 59)
    const thursday = new Date(2026, 11, 10, 0, 0)

    test('shows Monday to Wednesday 23:59, not from Thursday 00:00', () => {
      expect(shouldShowReveal(c2, null, monday)).toBe(true)
      expect(shouldShowReveal(c2, null, wednesdayLate)).toBe(true)
      expect(shouldShowReveal(c2, null, thursday)).toBe(false)
    })

    test('once dismissed for that week, it stays away', () => {
      expect(shouldShowReveal(c2, '2026-11-30', monday)).toBe(false)
      // (an older dismissal doesn't count)
      expect(shouldShowReveal(c2, '2026-11-23', monday)).toBe(true)
    })

    test('no reveal for an unsigned or empty week', () => {
      expect(shouldShowReveal(card({ week_start: '2026-12-07', last_week: null }), null, monday)).toBe(false)
      expect(shouldShowReveal(card({ week_start: '2026-12-07', last_week: lastWeek({ tier: null }) }), null, monday)).toBe(false)
    })
  })
})

describe('progress', () => {
  test('the first hole in hole order that improved', () => {
    const before = card({ marks: { gallery: 'par' }, to_par: 0 })
    const after = card({ marks: { gallery: 'birdie', welcome: 'par' }, to_par: -1, thru: 2 })
    const delta = progressDelta(before, after)
    expect(delta).toMatchObject({ hole: 'gallery', name: 'Gallery', mark: 'birdie', from: 'par', tierChange: null, to_par: -1, thru: 2 })
    expect(progressToastText(delta)).toBe(`⛳ Birdie on Gallery · Your card: ${M}1 thru 2`)
  })

  test('blank to par', () => {
    const delta = progressDelta(card({ marks: { tee: 'par' } }), card({ marks: { tee: 'par', welcome: 'par' } }))
    expect(progressToastText(delta)).toBe('⛳ Par on Welcome Committee · Your card: E thru 2')
  })

  test('nothing improved, a hole went down, or a different week: null', () => {
    const same = card({ marks: { tee: 'par' } })
    expect(progressDelta(same, card({ marks: { tee: 'par' } }))).toBeNull()
    expect(progressDelta(card({ marks: { tee: 'birdie' } }), card({ marks: { tee: 'par' } }))).toBeNull()
    expect(progressDelta(same, card({ week_start: '2026-12-07', marks: { tee: 'par', gallery: 'par' } }))).toBeNull()
    expect(progressDelta(null, same)).toBeNull()
    expect(progressToastText(null)).toBe('')
  })

  test('a tier change replaces the text', () => {
    const signedNow = progressDelta(
      card({ marks: { tee: 'par', gallery: 'par' }, signed: false }),
      card({ marks: { tee: 'par', gallery: 'birdie', answers: 'birdie' }, to_par: -2, signed: true, tier: 'signed' }),
    )
    expect(progressToastText(signedNow)).toBe(`✍️ Card signed · ${M}2 thru 3`)

    const red = progressDelta(
      card({ thru: 4, to_par: -3, signed: true, tier: 'signed', marks: { tee: 'birdie', gallery: 'birdie', welcome: 'birdie', partners: 'par' } }),
      card({ thru: 5, to_par: -4, signed: true, tier: 'red', marks: { tee: 'birdie', gallery: 'birdie', answers: 'birdie', welcome: 'birdie', partners: 'par' } }),
    )
    expect(red.tierChange).toBe('red')
    expect(progressToastText(red)).toBe(`🔴 You're in the red: ${M}4 thru 5`)

    expect(progressToastText({ tierChange: 'lights_out', to_par: -6, thru: 6 })).toBe(`★ Lights out: ${M}6 thru 6`)
  })

  test('the post-round line from the tee hole', () => {
    expect(postRoundTeeLine(card({ marks: { tee: 'par' } }))).toBe('⛳ Tee It Up: par on your weekly card. Add a photo for a birdie.')
    expect(postRoundTeeLine(card({ marks: { tee: 'birdie' } }))).toBe('⛳ Tee It Up: birdie on your weekly card.')
    expect(postRoundTeeLine(card())).toBeNull()
    expect(postRoundTeeLine(null)).toBeNull()
  })

  test("the post-round line says nothing for a round that can't count", () => {
    const par = card({ marks: { tee: 'par' } })
    const today = new Date()
    const iso = (days) => new Date(today.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const round = (extra = {}) => ({ holes_played: 18, total_score: 88, differential: 14.2, played_at: iso(1), ...extra })

    expect(postRoundTeeLine(par, round())).toMatch(/^⛳ Tee It Up: par/)
    expect(postRoundTeeLine(par, round({ holes_played: 9, total_score: 44, differential: null }))).toMatch(/^⛳ Tee It Up: par/)
    // A 165 counts
    expect(postRoundTeeLine(par, round({ total_score: 165, differential: null }))).toMatch(/^⛳ Tee It Up: par/)
    expect(postRoundTeeLine(par, round({ is_private: true }))).toBeNull()
    expect(postRoundTeeLine(par, round({ holes_played: 12 }))).toBeNull()
    expect(postRoundTeeLine(par, round({ played_at: iso(9) }))).toBeNull()
    expect(postRoundTeeLine(par, round({ played_at: iso(8) }))).toMatch(/^⛳/)
    // An 18 the stats engine threw out as a typo
    expect(postRoundTeeLine(par, round({ total_score: 72, differential: null }))).toBeNull()
    expect(postRoundTeeLine(par, null)).toBeNull()
  })

  test('a tuned posting window (posted_within_days) moves "can this round count?"', () => {
    const today = new Date()
    const iso = (days) => new Date(today.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const round = (days) => ({ holes_played: 18, total_score: 88, differential: 14.2, played_at: iso(days) })
    // The default is 8 days
    expect(roundMayCount(round(10), today)).toBe(false)
    expect(roundMayCount(round(10), today, 14)).toBe(true)
    expect(roundMayCount(round(15), today, 14)).toBe(false)
    expect(roundMayCount(round(5), today, 3)).toBe(false)
    // 0 or nonsense: the default
    expect(roundMayCount(round(8), today, 0)).toBe(true)
    expect(roundMayCount(round(9), today, 'x')).toBe(false)
    // The post-round line reads the card's own window
    const tuned = card({ marks: { tee: 'par' }, rules: { posted_within_days: 14 } })
    expect(postRoundTeeLine(tuned, round(10))).toMatch(/^⛳ Tee It Up: par/)
    expect(postRoundTeeLine(card({ marks: { tee: 'par' } }), round(10))).toBeNull()
  })
})

describe('rings, chips and the Card Book lines', () => {
  test('ring classes and labels', () => {
    expect(ringClass('red')).toBe('ring-2 ring-offset-2 ring-red-600')
    expect(ringClass('lights_out')).toBe('ring-2 ring-offset-2 ring-amber-400')
    expect(ringClass('signed')).toBe('')
    expect(ringClass(undefined)).toBe('')
    expect(ringLabel({ tier: 'red', to_par: -4 })).toBe(`Under par on last week's Dogleg card (${M}4)`)
    expect(ringLabel({ tier: 'lights_out', to_par: -7 })).toBe(`Lights out on last week's Dogleg card (${M}7)`)
    expect(ringLabel({ tier: 'red', to_par: null })).toBe("Under par on last week's Dogleg card")
    expect(ringLabel(null)).toBe('')
  })

  test('the last-week chip and the title pill', () => {
    expect(lastWeekChipText({ tier: 'red', to_par: -4 })).toBe(`${M}4 last week`)
    expect(lastWeekChipText({ tier: 'lights_out', to_par: -7 })).toBe(`★ ${M}7 last week`)
    expect(lastWeekChipText({ tier: 'signed', to_par: -2 })).toBeNull()
    expect(titlePillText('regular', 2026)).toBe('Regular · 2026')
    expect(titlePillText('club_captain', 2026)).toBe('Club Captain · 2026')
    expect(titlePillText('clubhouse_legend', 2026)).toBe('Clubhouse Legend · 2026')
    expect(titlePillText(null, 2026)).toBeNull()
  })

  test('book lines show positive totals only', () => {
    const book = {
      signed: 9, red: 5, best: { to_par: -7, week_start: '2026-12-07' },
      aces: 2, welcomes: 31, foursomes: 1, lights_out_total: 3,
      card_pr: { to_par: -9, week_start: '2026-08-10' },
      past_titles: [{ season: 2025, title: 'regular' }],
    }
    expect(bookSeasonLine(book)).toBe(`9 cards signed · 5 in the red · best ${M}7 (Dec 7–13)`)
    expect(bookSeasonLine({ signed: 1, red: 0, best: null })).toBe('1 card signed')
    expect(bookSeasonLine({ signed: 0 })).toBeNull()
    expect(bookCollectiblesLine(book)).toBe('⛳ Hole-in-one ×2 · 👋 31 welcomes · 🤝 Full foursome ×1 · ★ Lights out ×3')
    expect(bookCollectiblesLine({ welcomes: 1 })).toBe('👋 1 welcome')
    expect(bookCollectiblesLine({ aces: 0, welcomes: 0 })).toBeNull()
    expect(bookCardPrLine(book.card_pr)).toBe(`Card PR: ${M}9 (Aug 10–16)`)
    expect(bookPastTitlesLine(book.past_titles)).toBe('2025: Regular')
    expect(bookNextTitleLine({ key: 'club_captain', at: 10, to_go: 5 })).toBe('Club Captain at 10 in the red: 5 to go')
    expect(bookAceNamesLine(['jake', 'sam'])).toBe('Hole-in-ones: @jake, @sam')
    expect(bookAceNamesLine([])).toBeNull()
    expect(bookThisWeekText({ thru: 3, to_par: -2 })).toBe(`This week: ${M}2 thru 3`)
    expect(bookThisWeekText({ thru: 0, to_par: 0 })).toBe('This week: new card')
  })

  test('a book with nothing in it is never drawn', () => {
    expect(bookHasContent(null)).toBe(false)
    expect(bookHasContent({ signed: 0, past_titles: [], card_pr: null })).toBe(false)
    expect(bookHasContent({ signed: 0, past_titles: [{ season: 2025, title: 'regular' }], card_pr: null })).toBe(true)
    expect(bookHasContent({ signed: 0, past_titles: [], card_pr: { to_par: -1, week_start: '2026-08-10' } })).toBe(true)
    expect(bookHasContent({ signed: 1, past_titles: [], card_pr: null })).toBe(true)
  })
})

describe('remembered in this browser', () => {
  beforeEach(() => localStorage.clear())

  test('keys', () => {
    expect(cardOpenKey('u1')).toBe('dogleg_weekly_card_open:u1')
    expect(cardRevealKey('u1')).toBe('dogleg_weekly_card_reveal:u1')
    expect(cardIntroKey('u1')).toBe('dogleg_weekly_card_intro:u1')
  })

  test('open, reveal and intro round-trip per user', () => {
    expect(readCardOpen('u1')).toBe(false)
    writeCardOpen('u1', true)
    expect(localStorage.getItem('dogleg_weekly_card_open:u1')).toBe('1')
    expect(readCardOpen('u1')).toBe(true)
    expect(readCardOpen('u2')).toBe(false)
    writeCardOpen('u1', false)
    expect(localStorage.getItem('dogleg_weekly_card_open:u1')).toBeNull()

    writeRevealSeen('u1', '2026-11-30')
    expect(readRevealSeen('u1')).toBe('2026-11-30')
    expect(readRevealSeen(null)).toBeNull()

    expect(readIntroSeen('u1')).toBe(false)
    markIntroSeen('u1')
    expect(readIntroSeen('u1')).toBe(true)
  })

  test('blocked storage just means nothing is remembered', () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => writeCardOpen('u1', true)).not.toThrow()
    expect(readCardOpen('u1')).toBe(false)
    expect(readRevealSeen('u1')).toBeNull()
    expect(() => markIntroSeen('u1')).not.toThrow()
    expect(readIntroSeen('u1')).toBe(false)
    getItem.mockRestore()
    setItem.mockRestore()
  })
})
