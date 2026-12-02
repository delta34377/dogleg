import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { initMonitoring } from './utils/monitoring';
import { captureFirstVisit } from './utils/firstVisit';
import { onUncaughtError } from './utils/fatalError';
import { setupServiceWorker } from './serviceWorkerRegistration';

// Start error reporting first. Does nothing unless REACT_APP_SENTRY_DSN is set.
initMonitoring();

// How this visitor found Dogleg, on their first visit in this browser
// (utils/firstVisit.js), read before anything can change the address. It
// never throws and never delays the page.
captureFirstVisit();

// onUncaughtError: an error that got past every error screen shows the boot
// guard's "Something went wrong" message (public/index.html) instead of white
const root = ReactDOM.createRoot(document.getElementById('root'), { onUncaughtError });
root.render(
  <React.StrictMode>
    {/* Last line of defence: a crash anywhere shows "Something went wrong"
        with Reload / Go home buttons instead of a blank white screen */}
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

// Installed iPhone app only: keep a copy of the app on the phone so it can
// open when the network is slow or gone (src/serviceWorkerRegistration.js).
// Never throws. Switched off everywhere with REACT_APP_SW_OFF=1.
setupServiceWorker();
