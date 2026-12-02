// src/index.js wiring: React's last resort goes to fatalError.js, and the
// service worker setup runs after the first render.
import { createRoot } from 'react-dom/client'
import { onUncaughtError } from './utils/fatalError'
import { setupServiceWorker } from './serviceWorkerRegistration'

jest.mock('react-dom/client', () => ({ createRoot: jest.fn() }))
jest.mock('./App', () => () => null)
jest.mock('./utils/monitoring', () => ({ initMonitoring: jest.fn(), reportError: jest.fn() }))
jest.mock('./utils/firstVisit', () => ({ captureFirstVisit: jest.fn() }))
jest.mock('./serviceWorkerRegistration', () => ({ setupServiceWorker: jest.fn() }))

test('createRoot gets onUncaughtError, then the service worker is set up', () => {
  document.body.innerHTML = '<div id="root"></div>'
  const root = { render: jest.fn() }
  createRoot.mockImplementation(() => root)
  require('./index')
  expect(createRoot).toHaveBeenCalledWith(document.getElementById('root'), { onUncaughtError })
  expect(root.render).toHaveBeenCalledTimes(1)
  expect(setupServiceWorker).toHaveBeenCalledTimes(1)
  expect(root.render.mock.invocationCallOrder[0]).toBeLessThan(setupServiceWorker.mock.invocationCallOrder[0])
})
