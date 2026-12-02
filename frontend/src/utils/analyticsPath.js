// Vercel Web Analytics (App.js) counts page views by their address. A
// claim link's address (/c/<token>) works like a key to that round's names,
// so only "/c" is sent for it, never the token. The Add Round page a claim
// opens no longer has the golfer's score in its address (it travels in the
// page's history state); an older address that still does
// (/add?with=<round>&claim=1&score=91) is sent without it. Every other
// address, and everything else after "?" (ad click ids included), is sent
// exactly as before.
// (Google Analytics is set up in public/index.html and is left alone: see
// docs/ai_context.md, "Claim your round".)

const CLAIM_PATH = /^\/c\/[^/]+\/?$/i

export function hideClaimToken(event) {
  if (!event || typeof event.url !== 'string') return event
  try {
    const url = new URL(event.url)
    if (CLAIM_PATH.test(url.pathname)) {
      url.pathname = '/c'
      return { ...event, url: url.toString() }
    }
    if (url.pathname === '/add' && url.searchParams.get('claim') === '1' && url.searchParams.has('score')) {
      url.searchParams.delete('score')
      return { ...event, url: url.toString() }
    }
    return event
  } catch {
    return event
  }
}
