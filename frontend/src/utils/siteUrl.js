// The one address Dogleg's shared links point to.
//
// dogleg.io already redirects to www.dogleg.io, so every link the app makes
// for sharing (invite links, round links) uses https://www.dogleg.io and the
// two addresses never split a link's previews or counts. On any other site
// (localhost, a Vercel preview) links use that site's own address instead,
// so a test link opens where it was made.

export const SITE_ORIGIN = 'https://www.dogleg.io'

// What a share IMAGE prints (people type it by hand, so no https://)
export const PRINTED_SITE = 'www.dogleg.io'

// Our own addresses (a visit from one of these is not "another website")
export const OUR_HOSTS = ['dogleg.io', 'www.dogleg.io']

export function isOurHost(host) {
  return typeof host === 'string' && OUR_HOSTS.includes(host.toLowerCase())
}

// The origin to put in a link for sharing: https://www.dogleg.io on
// dogleg.io or www.dogleg.io, else this site's own origin
export function shareOrigin() {
  try {
    const { origin, hostname } = window.location
    if (isOurHost(hostname)) return SITE_ORIGIN
    if (typeof origin === 'string' && /^https?:\/\//.test(origin)) return origin
  } catch {
    // no window (never in the browser)
  }
  return SITE_ORIGIN
}
