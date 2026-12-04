import { beatsAt, entryTime, indexAt, stillTime } from './timeline'
import { XF } from '../contracts'
import { planOf } from '../__fixtures__/films'

const sum = (list) => list.reduce((a, b) => a + b.alpha, 0)

describe('timeline', () => {
  const plan = planOf('typical')
  const byId = (id) => plan.beats.find((b) => b.id === id)

  test('frame 0 is the cover at full alpha', () => {
    expect(beatsAt(plan, 0)).toEqual([{ beat: plan.beats[0], localT: 0, alpha: 1 }])
  })

  test('in a cross-fade the outgoing beat comes first and the alphas sum to 1', () => {
    const shots = byId('shots')
    const birdies = byId('birdies')
    for (const t of [shots.start + 0.05, shots.start + 0.2, birdies.start + 0.1, byId('map').start + 0.3]) {
      const at = beatsAt(plan, t)
      expect(at).toHaveLength(2)
      expect(at[0].beat.start).toBeLessThan(at[1].beat.start)
      expect(sum(at)).toBeCloseTo(1, 6)
    }
  })

  test('B3 enters with its green card\'s wipe: the beat before stays at alpha 1, frozen, until localT 0.5', () => {
    const best = byId('best')
    const shots = byId('shots')
    const during = beatsAt(plan, best.start + 0.2)
    expect(during.map((x) => [x.beat.id, x.alpha])).toEqual([['shots', 1], ['best', 1]])
    const late = beatsAt(plan, best.start + 0.45)
    expect(late[0].beat.id).toBe('shots')
    expect(late[0].localT).toBeCloseTo(shots.dur - 0.001, 6)
    expect(late[0].alpha).toBe(1)
    expect(beatsAt(plan, best.start + 0.5).map((x) => x.beat.id)).toEqual(['best'])
  })

  test('the end card is at alpha 1 from its fade-in to the very end', () => {
    const end = byId('end')
    for (const t of [end.start + XF, end.start + 1, end.start + 4.9, plan.total - 0.001, plan.total]) {
      const at = beatsAt(plan, t)
      expect(at).toEqual([expect.objectContaining({ alpha: 1 })])
      expect(at[0].beat.id).toBe('end')
    }
    expect(beatsAt(plan, plan.total + 5)[0].beat.id).toBe('end')
  })

  test('stillTime: the beat alone, after its motion', () => {
    for (const b of plan.beats) {
      const t = stillTime(b)
      expect(t).toBeCloseTo(b.start + b.dur - XF - 0.01, 9)
      const at = beatsAt(plan, t)
      expect(at.map((x) => x.beat.id)).toEqual([b.id])
      expect(at[0].alpha).toBe(1)
      expect(t - b.start).toBeGreaterThanOrEqual(b.settle)
    }
  })

  test('entryTime and indexAt', () => {
    expect(entryTime(plan, 0)).toBe(0)
    expect(entryTime(plan, 2)).toBeCloseTo(plan.beats[2].start + XF, 9)
    expect(indexAt(plan, 0)).toBe(0)
    expect(indexAt(plan, plan.beats[3].start)).toBe(3)
    expect(indexAt(plan, plan.beats[3].start - 0.01)).toBe(2)
    expect(indexAt(plan, -4)).toBe(0)
    expect(indexAt(plan, 999)).toBe(plan.beats.length - 1)
  })
})
