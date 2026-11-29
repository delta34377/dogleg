// Product events for Google Analytics (e.g. "welcome_follow", "invite_share").
// They show up under Reports -> Engagement -> Events. Consent Mode in
// index.html still decides what Google may store, and a visitor who turned
// analytics off on the Privacy page keeps that choice. Never pass names,
// emails or other personal details as parameters.
export function trackEvent(name, params = {}) {
  try {
    window.gtag?.('event', name, params)
  } catch {
    // Measurement must never break the app
  }
}
