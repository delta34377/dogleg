import { render, screen, fireEvent } from '@testing-library/react'
import RoundPhoto, { frameRatio, MIN_RATIO, MAX_RATIO, DEFAULT_RATIO } from './RoundPhoto'

// A round's photo is shown whole: the frame takes the photo's shape (kept
// between 3:4 and 16:9), and the picture is contained, never cropped.

const loadAs = (img, width, height) => {
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true })
  Object.defineProperty(img, 'naturalHeight', { value: height, configurable: true })
  fireEvent.load(img)
}

describe('frameRatio', () => {
  test("a photo's own shape, kept between 3:4 and 16:9", () => {
    expect(frameRatio(4 / 3)).toBeCloseTo(4 / 3)
    expect(frameRatio(3 / 4)).toBeCloseTo(3 / 4)
    expect(frameRatio(1)).toBe(1)
    // A tall screenshot or a panorama: the frame stops at the limits
    expect(frameRatio(9 / 16)).toBe(MIN_RATIO)
    expect(frameRatio(4)).toBe(MAX_RATIO)
  })

  test('4:3 until the photo has loaded (or for nonsense)', () => {
    for (const value of [null, undefined, 0, -1, NaN, 'x']) expect(frameRatio(value)).toBe(DEFAULT_RATIO)
  })
})

describe('RoundPhoto', () => {
  test('the whole photo, never cropped, with a blurred fill hidden from screen readers', () => {
    render(<RoundPhoto src="https://example.com/a.jpg" />)
    const photo = screen.getByRole('img', { name: 'From this round' })
    expect(photo).toHaveAttribute('src', 'https://example.com/a.jpg')
    expect(photo).toHaveClass('object-contain')
    expect(photo).not.toHaveClass('object-cover')
    // (the blurred fill is decorative: screen readers only meet the photo)
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute('src', 'https://example.com/a.jpg')
    expect(screen.getByTestId('round-photo')).toHaveClass('max-h-[min(36rem,75vh)]', 'w-full')
  })

  test("the frame takes a portrait photo's shape once it loads, and remembers it", () => {
    const { unmount } = render(<RoundPhoto src="https://example.com/portrait.jpg" />)
    expect(screen.getByTestId('round-photo')).toHaveAttribute('data-ratio', (4 / 3).toFixed(4))
    loadAs(screen.getByRole('img', { name: 'From this round' }), 1536, 2048)
    expect(screen.getByTestId('round-photo')).toHaveAttribute('data-ratio', (3 / 4).toFixed(4))
    unmount()

    // Back on screen later (another render of the same photo): no jump
    render(<RoundPhoto src="https://example.com/portrait.jpg" />)
    expect(screen.getByTestId('round-photo')).toHaveAttribute('data-ratio', (3 / 4).toFixed(4))
  })

  test('a new photo starts from 4:3 again, then takes its own shape', () => {
    const { rerender } = render(<RoundPhoto src="https://example.com/one.jpg" />)
    loadAs(screen.getByRole('img', { name: 'From this round' }), 2048, 1152)
    expect(screen.getByTestId('round-photo')).toHaveAttribute('data-ratio', (16 / 9).toFixed(4))
    rerender(<RoundPhoto src="https://example.com/two.jpg" />)
    expect(screen.getByTestId('round-photo')).toHaveAttribute('data-ratio', (4 / 3).toFixed(4))
    loadAs(screen.getByRole('img', { name: 'From this round' }), 1000, 1000)
    expect(screen.getByTestId('round-photo')).toHaveAttribute('data-ratio', (1).toFixed(4))
  })

  test('fixedHeight: the caller sizes the frame, and the photo is still shown whole', () => {
    render(<RoundPhoto src="https://example.com/a.jpg" fixedHeight className="h-40"><div role="status">Saving…</div></RoundPhoto>)
    const frame = screen.getByTestId('round-photo')
    expect(frame).toHaveClass('h-40')
    expect(frame).not.toHaveClass('max-h-[min(36rem,75vh)]')
    expect(frame).not.toHaveAttribute('data-ratio')
    expect(screen.getByRole('img', { name: 'From this round' })).toHaveClass('object-contain')
    expect(screen.getByRole('status')).toHaveTextContent('Saving…')
  })
})
