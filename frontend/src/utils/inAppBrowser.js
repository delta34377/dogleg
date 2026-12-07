// Is this page open inside another app's built-in browser?
//
// A link tapped inside Instagram, Facebook, Messenger, TikTok or WhatsApp
// opens in that app's own small browser, not in Safari or Chrome. Google
// blocks its sign-in there ("disallowed_useragent"), so the claim page and
// the sign-in screen hide "Continue with Google" in those browsers and offer
// email instead. The sign-in screen hides it whichever page the golfer came
// from. Every other browser keeps the Google button.
//
// The check reads the browser's user agent (the text a browser sends to say
// what it is). It never throws: with no browser at all, the answer is false.

const IN_APP_PATTERNS = [
  /Instagram/i,
  /FBAN|FBAV|FB_IAB|FB4A|FBIOS|MessengerForiOS/i,
  /musical_ly|Bytedance|TikTok/i,
  /WhatsApp/i,
]

function currentUserAgent() {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : ''
  } catch {
    return ''
  }
}

export function isInAppBrowser(userAgent = currentUserAgent()) {
  try {
    const ua = typeof userAgent === 'string' ? userAgent : ''
    return ua !== '' && IN_APP_PATTERNS.some((pattern) => pattern.test(ua))
  } catch {
    return false
  }
}
