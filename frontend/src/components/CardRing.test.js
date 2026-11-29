import { render, screen } from '@testing-library/react'
import CardRing from './CardRing'
import HoleMark from './HoleMark'
import { MINUS } from '../utils/weeklyCard'

// The avatar ring and the hole marks: the two small pieces other screens
// (round cards, profiles) draw.

const Avatar = () => <img src="https://example.com/a.jpg" alt="Mike" className="w-9 h-9 rounded-full" />

describe('CardRing', () => {
  test('a red ring after a week in the red, with its label for everyone', () => {
    render(<CardRing flair={{ tier: 'red', to_par: -4 }}><Avatar /></CardRing>)
    const label = `Under par on last week's Dogleg card (${MINUS}4)`
    const ring = screen.getByTitle(label)
    expect(ring).toHaveClass('inline-flex', 'rounded-full', 'ring-2', 'ring-offset-2', 'ring-red-600')
    expect(screen.getByText(label)).toHaveClass('sr-only')
    expect(screen.getByRole('img', { name: 'Mike' })).toBeInTheDocument()
  })

  test('gold after Lights out', () => {
    render(<CardRing flair={{ tier: 'lights_out', to_par: -7 }}><Avatar /></CardRing>)
    expect(screen.getByTitle(`Lights out on last week's Dogleg card (${MINUS}7)`)).toHaveClass('ring-amber-400')
  })

  test('showTitle={false}: the ring and screen-reader text, but no hover tooltip', () => {
    render(<CardRing flair={{ tier: 'red', to_par: -5 }} showTitle={false}><Avatar /></CardRing>)
    const label = `Under par on last week's Dogleg card (${MINUS}5)`
    expect(screen.queryByTitle(label)).not.toBeInTheDocument()
    expect(screen.getByText(label)).toHaveClass('sr-only')
    // (the label sits inside the red ring, which has no title attribute)
    expect(screen.getByText(label, { selector: '.ring-red-600:not([title]) > .sr-only' })).toBeInTheDocument()
  })

  test('no ring at all otherwise: the avatar is left exactly as it was', () => {
    for (const flair of [null, undefined, {}, { tier: 'signed', to_par: -2 }]) {
      const { unmount } = render(<div data-testid="slot"><CardRing flair={flair}><Avatar /></CardRing></div>)
      // (the slot holds the avatar itself, with no wrapper around it)
      expect(screen.getByTestId('slot').innerHTML).toMatch(/^<img [^>]*>$/)
      expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
      expect(screen.queryByText(/Dogleg card/)).not.toBeInTheDocument()
      unmount()
    }
  })
})

describe('HoleMark', () => {
  test('a label for screen readers, and the hole number on screen', () => {
    render(<HoleMark number={2} mark="birdie" />)
    const mark = screen.getByRole('img', { name: 'Hole 2, Gallery: birdie' })
    expect(mark).toHaveTextContent('2')
    expect(mark).toHaveClass('w-[18px]', 'h-[18px]', 'text-red-600', 'border-red-500')
  })

  test('each mark is drawn like a scorecard', () => {
    render(
      <>
        <HoleMark number={1} />
        <HoleMark number={1} mark="par" size="md" name="Tee It Up" />
        <HoleMark number={3} mark="eagle" />
        <HoleMark number={6} mark="ace" />
      </>,
    )
    expect(screen.getByRole('img', { name: 'Hole 1, Tee It Up: blank' })).toHaveClass('text-gray-300')
    expect(screen.getByRole('img', { name: 'Hole 1, Tee It Up: par' })).toHaveClass('w-6', 'h-6', 'text-gray-800', 'font-semibold')
    expect(screen.getByRole('img', { name: 'Hole 3, Back and Forth: eagle' })).toHaveClass('border', 'ring-1', 'ring-offset-1', 'text-red-600')
    expect(screen.getByRole('img', { name: 'Hole 6, Bring a Friend: hole-in-one' })).toHaveClass('ring-1', 'ring-offset-1', 'text-amber-600')
  })
})
