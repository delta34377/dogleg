import { createRoot } from 'react-dom/client'
import { onUncaughtError } from './fatalError'
import { reportError } from './monitoring'

jest.mock('./monitoring', () => ({ reportError: jest.fn() }))

let consoleError
beforeEach(() => {
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  consoleError.mockRestore()
  delete window.__doglegBoot
})

test('asks the boot guard to show its "Something went wrong" message, and reports the error', () => {
  window.__doglegBoot = { crashed: jest.fn() }
  const error = new Error('boom')
  onUncaughtError(error, { componentStack: '\n    at Page' })
  expect(window.__doglegBoot.crashed).toHaveBeenCalledTimes(1)
  expect(reportError).toHaveBeenCalledWith(error, '\n    at Page')
  expect(consoleError).toHaveBeenCalled()
})

test('never throws, with or without the boot guard', () => {
  expect(() => onUncaughtError(new Error('x'))).not.toThrow()
  window.__doglegBoot = {}
  expect(() => onUncaughtError(undefined, undefined)).not.toThrow()
  window.__doglegBoot = { crashed: () => { throw new Error('guard broke') } }
  expect(() => onUncaughtError(new Error('x'), {})).not.toThrow()
})

test('React calls it when an error gets past every error screen', async () => {
  window.__doglegBoot = { crashed: jest.fn() }
  function Broken() { throw new Error('no boundary here') }
  const container = document.createElement('div')
  container.innerHTML = '<div id="dogleg-boot"></div>' // the boot guard's placeholder
  document.body.appendChild(container)
  // Outside act(): inside it, React hands uncaught errors to the test instead
  const actEnvironment = global.IS_REACT_ACT_ENVIRONMENT
  global.IS_REACT_ACT_ENVIRONMENT = false
  try {
    const root = createRoot(container, { onUncaughtError })
    root.render(<Broken />)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(window.__doglegBoot.crashed).toHaveBeenCalledTimes(1)
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'no boundary here' }), expect.any(String))
    // React removed everything, placeholder included: the guard's message
    // goes on <body>, outside the root
    expect(container).toBeEmptyDOMElement()
    root.unmount()
  } finally {
    global.IS_REACT_ACT_ENVIRONMENT = actEnvironment
    container.remove()
  }
})
