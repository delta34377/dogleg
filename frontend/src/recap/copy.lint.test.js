import { BANNED_WORDS, lintText } from './copy'
import { MIN_TEXT_U } from './contracts'
import { PERSONA_IDS } from './__fixtures__/personas'
import { installCanvasMock } from './__fixtures__/recordingCtx'
import { ALL_TOGGLES, drawAll, planOf, prepOf } from './__fixtures__/films'

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())

describe('the copy lint', () => {
  test('the banned list (SPEC 2.9)', () => {
    expect(BANNED_WORDS).toEqual(['only', 'just', 'worst', 'missed', 'bad', 'slump', 'lost', 'fewer', 'failed', 'behind',
      'short of', 'home', 'most played', 'go-to', 'up', 'worse', 'average'])
  })

  test('whole words, any case', () => {
    expect(lintText('Up 1.4 since May')).toEqual(['up'])
    expect(lintText('My HOME course')).toEqual(['home'])
    expect(lintText('Most  played: Papago')).toEqual(['most played'])
    expect(lintText('my go-to course')).toEqual(['go-to'])
    expect(lintText('Upland Hills, homestead, justice, bad_name')).toEqual([])
    expect(lintText('Steady all season')).toEqual([])
  })
})

// Every persona x both audiences x all 8 switch combinations: every caption
// and every string drawn (every 0.25 s) passes the lint, at 13 u or more
describe.each(PERSONA_IDS)('%s', (id) => {
  test('captions and drawn strings pass the lint, nothing under 13 u', async () => {
    const seen = new Map()
    const runs = [{ audience: 'app' }, ...ALL_TOGGLES.map((toggles) => ({ audience: 'share', toggles }))]
    for (const run of runs) {
      const plan = planOf(id, run.audience, run.toggles)
      for (const c of plan.captions) expect([c, lintText(c)]).toEqual([c, []])
      const prep = await prepOf(plan)
      const { texts, errors } = drawAll(prep)
      expect(errors).toEqual([])
      for (const x of texts) {
        if (!seen.has(x.text)) seen.set(x.text, x)
        expect(x.px).toBeGreaterThanOrEqual(MIN_TEXT_U)
      }
    }
    for (const [text] of seen) expect([text, lintText(text)]).toEqual([text, []])
  })
})

test('upIndex: the handicap beat says nothing that judges', async () => {
  for (const audience of ['app', 'share']) {
    const plan = planOf('upIndex', audience)
    const beat = plan.beats.find((b) => b.id === 'handicap')
    const only = { ...plan, beats: [beat], total: beat.start + beat.dur }
    const prep = await prepOf(only)
    const strings = [beat.caption, ...drawAll(prep).texts.filter((x) => x.t >= beat.start).map((x) => x.text)]
    for (const s of strings) {
      expect(s).not.toMatch(/\b(up|worse|bad|lost)\b/i)
      expect(s).not.toContain('↑')
    }
    expect(strings).toEqual(expect.arrayContaining(['13.4', 'handicap index', 'From 12.0 in January']))
  }
})
