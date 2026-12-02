import { reportError } from './monitoring'

// React's last resort (src/index.js passes this to createRoot as
// onUncaughtError). It runs only when an error got past every error screen,
// for example when the error screen itself crashed. React 19 has then removed
// everything it drew, which would leave a blank white page (and the installed
// iPhone app has no reload button). So we ask the boot guard in
// public/index.html to draw its "Something went wrong" message (code E5),
// with Try again and Go home, outside #root. It never reloads by itself.
export function onUncaughtError(error, errorInfo) {
  console.error('Dogleg stopped with an error no error screen could catch:', error, errorInfo?.componentStack)
  reportError(error, errorInfo?.componentStack)
  try {
    window.__doglegBoot?.crashed?.()
  } catch {
    // Nothing more we can do
  }
}
