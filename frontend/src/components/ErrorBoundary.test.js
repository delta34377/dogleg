import { render, screen } from '@testing-library/react'
import ErrorBoundary from './ErrorBoundary'

// Throws whatever it is given (including values that are not Errors)
function Thrower({ value }) {
  throw value
}

let consoleError
beforeEach(() => {
  // React and the boundary log every caught error: keep the test output clean
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => consoleError.mockRestore())

test('a crash shows "Something went wrong" with Reload and Go home', () => {
  render(<ErrorBoundary><Thrower value={new Error('boom')} /></ErrorBoundary>)
  expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
})

test('a missing page file after a deploy says Dogleg has been updated', () => {
  render(<ErrorBoundary><Thrower value={Object.assign(new Error('Loading chunk 12 failed.'), { name: 'ChunkLoadError' })} /></ErrorBoundary>)
  expect(screen.getByRole('alert')).toHaveTextContent('Dogleg has been updated')
})

// Before: the boundary tested `if (this.state.error)`, so a falsy thrown
// value slipped past it and React removed everything (a white page)
test.each([
  ['undefined', undefined],
  ['null', null],
  ['0', 0],
  ['an empty string', ''],
  ['false', false],
])('throwing %s still shows the error screen', (_, value) => {
  const { container } = render(<ErrorBoundary><Thrower value={value} /></ErrorBoundary>)
  expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
  expect(container).not.toBeEmptyDOMElement()
})

test.each([
  ['an Error', new Error('boom')],
  ['undefined', undefined],
])('a new resetKey (another page) clears the error and tries again (%s)', (_, value) => {
  const { rerender } = render(
    <ErrorBoundary variant="inline" resetKey="/stats"><Thrower value={value} /></ErrorBoundary>
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')

  // Same page: the error stays
  rerender(<ErrorBoundary variant="inline" resetKey="/stats"><p>fine now</p></ErrorBoundary>)
  expect(screen.getByRole('alert')).toBeInTheDocument()

  // Another page: a fresh try
  rerender(<ErrorBoundary variant="inline" resetKey="/feed"><p>fine now</p></ErrorBoundary>)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByText('fine now')).toBeInTheDocument()
})
