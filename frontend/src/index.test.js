// src/index.js wiring: React's last resort goes to fatalError.js.
import { createRoot } from 'react-dom/client'
import { onUncaughtError } from './utils/fatalError'

jest.mock('react-dom/client', () => ({ createRoot: jest.fn() }))
jest.mock('./App', () => () => null)
jest.mock('./utils/monitoring', () => ({ initMonitoring: jest.fn(), reportError: jest.fn() }))
jest.mock('./utils/firstVisit', () => ({ captureFirstVisit: jest.fn() }))

test('createRoot gets onUncaughtError', () => {
  document.body.innerHTML = '<div id="root"></div>'
  const root = { render: jest.fn() }
  createRoot.mockImplementation(() => root)
  require('./index')
  expect(createRoot).toHaveBeenCalledWith(document.getElementById('root'), { onUncaughtError })
  expect(root.render).toHaveBeenCalledTimes(1)
})
