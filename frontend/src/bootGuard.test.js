// The boot guard lives inline in public/index.html, because it must run
// before the app's own code (main.js) has downloaded. These tests run that
// exact script in jsdom, with fake timers, a fake reload and a fake fetch.
import fs from 'fs'
import path from 'path'

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8')
const guardSource = (html.match(/<script id="dogleg-boot-guard">([\s\S]*?)<\/script>/) || [])[1]
const placeholder = (html.match(/<div id="root">(.*)<\/div>\s*<script>window\.__doglegBoot && window\.__doglegBoot\.attach\(\)<\/script>/) || [])[1]

const MAIN_JS = 'https://www.dogleg.io/static/js/main.abc12345.js'

// Every listener and MutationObserver a boot adds is removed after the test,
// so earlier boots can't react to later tests' events
let undo = []
function recordListeners(target) {
  const original = target.addEventListener
  target.addEventListener = function (type, fn, options) {
    undo.push(() => target.removeEventListener(type, fn, options))
    return original.call(this, type, fn, options)
  }
  return () => { target.addEventListener = original }
}
const RealMutationObserver = window.MutationObserver
window.MutationObserver = class extends RealMutationObserver {
  constructor(cb) {
    super(cb)
    undo.push(() => this.disconnect())
  }
}
function removeListeners() {
  undo.forEach((fn) => fn())
  undo = []
}

let visibility = 'visible'
function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true })
}

// One page load. A new boot replaces the previous page, as a reload would:
// its listeners and timers go.
function boot({ standalone = false, displayMode = false, online = true, probeOk = true, attach = true } = {}) {
  removeListeners()
  const now = Date.now()
  jest.clearAllTimers() // (this also winds the fake clock back: undo that)
  jest.setSystemTime(now)
  document.documentElement.className = ''
  document.head.innerHTML = ''
  document.body.innerHTML = `<div id="root">${placeholder}</div>`
  setNav('standalone', standalone)
  setNav('onLine', online)
  window.matchMedia = jest.fn((q) => ({ matches: displayMode && /display-mode: standalone/.test(q), media: q }))
  window.fetch = jest.fn(() => (probeOk === 'hang'
    ? new Promise(() => {})
    : Promise.resolve({ ok: probeOk })))
  const restoreWin = recordListeners(window)
  const restoreDoc = recordListeners(document)
  try {
    // eslint-disable-next-line no-eval
    ;(0, eval)(guardSource)
  } finally {
    restoreWin()
    restoreDoc()
  }
  const B = window.__doglegBoot
  B.reload = jest.fn()
  if (attach) B.attach()
  return B
}

function scriptError(src) {
  const s = document.createElement('script')
  s.src = src
  document.head.appendChild(s)
  s.dispatchEvent(new Event('error'))
}
const startError = () => window.dispatchEvent(new ErrorEvent('error', { message: "Unexpected token '<'", filename: MAIN_JS }))
const reactStarts = () => { document.getElementById('root').innerHTML = '<div>the app</div>' }
const box = () => document.getElementById('dogleg-boot')
const tapTryAgain = () => box().querySelector('button').click()
const goOnline = () => { setNav('onLine', true); window.dispatchEvent(new Event('online')) }
const setVisibility = (v) => { visibility = v; document.dispatchEvent(new Event('visibilitychange')) }
// Lets the fake fetch's promise chain run
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }

beforeAll(() => {
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true })
})
beforeEach(() => {
  jest.useFakeTimers()
  visibility = 'visible'
  sessionStorage.clear()
  delete window.navigator.serviceWorker
  delete window.caches
})
afterEach(() => {
  removeListeners()
  jest.clearAllTimers()
  jest.useRealTimers()
})

describe('the page', () => {
  test('index.html has the guard, the placeholder in #root, and attach() right after it', () => {
    expect(guardSource).toBeTruthy()
    expect(placeholder).toContain('id="dogleg-boot"')
    // The guard comes before Google's tag and the app's own files
    expect(html.indexOf('dogleg-boot-guard')).toBeLessThan(html.indexOf('googletagmanager'))
    // No visible words in the raw HTML: the label comes from CSS
    expect(placeholder.replace(/<[^>]+>/g, '').trim()).toBe('')
    expect(html).toMatch(/\.dogleg-boot-label::after\{content:"Loading Dogleg\\2026"\}/)
  })

  test('the guard is plain ES5, so it runs on any phone (and the build can\'t break it)', () => {
    // acorn comes with react-scripts (webpack uses it)
    const { parse } = require('acorn')
    expect(guardSource).toMatch(/__doglegBoot/)
    expect(() => parse(guardSource, { ecmaVersion: 5 })).not.toThrow()
    expect(() => parse('window.__doglegBoot && window.__doglegBoot.attach()', { ecmaVersion: 5 })).not.toThrow()
  })

  test('a normal start: React replaces the placeholder and the guard does nothing more', async () => {
    const B = boot({ standalone: true })
    expect(box().parentNode.id).toBe('root')
    reactStarts()
    await flush() // the MutationObserver runs
    expect(B.started).toBe(true)
    scriptError(MAIN_JS)
    startError()
    jest.advanceTimersByTime(60000)
    setVisibility('visible')
    jest.advanceTimersByTime(5000)
    await flush()
    expect(document.getElementById('root').textContent).toBe('the app')
    expect(box()).toBeNull()
    expect(B.reload).not.toHaveBeenCalled()
    expect(window.fetch).not.toHaveBeenCalled()
  })

  test('JavaScript turned off: the placeholder is hidden, so the "enable JavaScript" message shows', () => {
    // A browser with JavaScript off treats <noscript> as normal markup, so
    // the style inside it applies; with JavaScript on it is ignored
    const { JSDOM } = require('jsdom')
    expect(html).toContain('<noscript><style>#dogleg-boot{display:none}</style></noscript>')
    expect(html.indexOf('<noscript><style>')).toBeLessThan(html.indexOf('</head>'))
    const page = html.replace(/<script\b[\s\S]*?<\/script>/g, '')
    const off = new JSDOM(page).window
    expect(off.getComputedStyle(off.document.getElementById('dogleg-boot')).display).toBe('none')
    expect(off.document.body.textContent).toMatch(/You need to enable JavaScript to run this app/)
    const on = new JSDOM(page, { runScripts: 'dangerously' }).window
    expect(on.getComputedStyle(on.document.getElementById('dogleg-boot')).display).toBe('flex')
  })

  test('the small code under the message is readable (WCAG AA contrast, at least 4.5:1)', () => {
    const luminance = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const background = html.match(/#dogleg-boot\{[^}]*background:(#[0-9a-f]{6})/i)[1]
    const code = html.match(/#dogleg-boot small\{[^}]*color:(#[0-9a-f]{6})/i)[1]
    const ratio = (luminance(background) + 0.05) / (luminance(code) + 0.05)
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })

  test('the installed app gets the grey splash from the first frame; a browser tab does not', () => {
    boot({ standalone: true })
    expect(document.documentElement.className).toContain('dogleg-standalone')
    boot({ standalone: false })
    expect(document.documentElement.className).not.toContain('dogleg-standalone')
    boot({ displayMode: true }) // matchMedia('(display-mode: standalone)'), as IOSInstallPrompt
    expect(document.documentElement.className).toContain('dogleg-standalone')
  })
})

describe('main.js fails to download (E1)', () => {
  test('shows a message with Try again and the code', () => {
    boot()
    scriptError(MAIN_JS)
    expect(box().className).toBe('dogleg-boot-failed')
    expect(box().getAttribute('role')).toBe('alert')
    expect(box().textContent).toMatch(/Dogleg didn.t load/)
    expect(box().textContent).toMatch(/E1 · 0 s/)
    expect(box().querySelector('button').textContent).toBe('Try again')
  })

  test('a lazy page file, Google\'s tag or another script failing does not trigger it', () => {
    boot({ standalone: true })
    scriptError('https://www.dogleg.io/static/js/123.abc12345.chunk.js')
    scriptError('https://www.googletagmanager.com/gtag/js?id=G-1')
    scriptError('https://www.dogleg.io/_vercel/insights/script.js')
    expect(box().className).toBe('')
    expect(window.__doglegBoot.failed).toBeNull()
  })

  test('browser tab: never reloads by itself', async () => {
    const B = boot({ standalone: false })
    scriptError(MAIN_JS)
    await flush()
    jest.advanceTimersByTime(60000)
    setVisibility('hidden'); setVisibility('visible')
    jest.advanceTimersByTime(5000)
    goOnline()
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    expect(window.fetch).not.toHaveBeenCalled()
  })

  test('installed app: checks Dogleg can be reached, then reloads once; not again within 15 s', async () => {
    let B = boot({ standalone: true })
    scriptError(MAIN_JS)
    await flush()
    expect(window.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/^\/manifest\.json\?boot-check=\d+$/),
      expect.objectContaining({ cache: 'no-store', credentials: 'omit' })
    )
    expect(B.reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('dogleg-boot-retry')).toMatch(/^\d+$/)

    // The reloaded page fails again at once: no second automatic reload
    jest.advanceTimersByTime(3000)
    B = boot({ standalone: true })
    scriptError(MAIN_JS)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    // ...and the app coming back to the front within 15 s doesn't either
    setVisibility('hidden'); setVisibility('visible')
    jest.advanceTimersByTime(1000)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()

    // 15 s after the last automatic reload, returning to the app tries again
    jest.advanceTimersByTime(12000)
    setVisibility('hidden'); setVisibility('visible')
    jest.advanceTimersByTime(1000)
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('installed app: no automatic reload while the app is in the background', async () => {
    const B = boot({ standalone: true })
    visibility = 'hidden'
    scriptError(MAIN_JS)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    setVisibility('visible')
    jest.advanceTimersByTime(999)
    await flush()
    expect(B.reload).not.toHaveBeenCalled() // iOS networking needs a moment after waking
    jest.advanceTimersByTime(1)
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('installed app: if the check fails, no reload', async () => {
    const B = boot({ standalone: true, probeOk: false })
    scriptError(MAIN_JS)
    await flush()
    expect(window.fetch).toHaveBeenCalledTimes(1)
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('installed app: a check that hangs gives up after 4 s, with no reload', async () => {
    const B = boot({ standalone: true, probeOk: 'hang' })
    scriptError(MAIN_JS)
    jest.advanceTimersByTime(4000)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('with storage blocked there are no automatic reloads at all', async () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      const B = boot({ standalone: true })
      scriptError(MAIN_JS)
      await flush()
      expect(B.reload).not.toHaveBeenCalled()
    } finally {
      getItem.mockRestore()
    }
  })

  test('the stored time is removed as soon as React has drawn', async () => {
    boot({ standalone: true, probeOk: false })
    sessionStorage.setItem('dogleg-boot-retry', String(Date.now()))
    sessionStorage.setItem('dogleg-boot-retries', '2')
    reactStarts()
    await flush()
    expect(sessionStorage.getItem('dogleg-boot-retry')).toBeNull()
    expect(sessionStorage.getItem('dogleg-boot-retries')).toBeNull()
  })
})

describe('offline', () => {
  test('installed app: never reloads offline, says it will open when back online, then does', async () => {
    const B = boot({ standalone: true, online: false })
    scriptError(MAIN_JS)
    await flush()
    jest.advanceTimersByTime(30000)
    setVisibility('hidden'); setVisibility('visible')
    jest.advanceTimersByTime(2000)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    expect(window.fetch).not.toHaveBeenCalled()
    expect(box().textContent).toMatch(/You.re offline/)
    expect(box().textContent).toMatch(/as soon as you.re back online/)
    expect(box().textContent).toMatch(/· offline/)

    goOnline()
    await flush()
    expect(window.fetch).toHaveBeenCalledTimes(1)
    expect(B.reload).toHaveBeenCalledTimes(1)
    expect(box().textContent).toMatch(/Dogleg didn.t load/)
  })

  test('browser tab: Try again while offline checks, waits, and reloads once back online', async () => {
    const B = boot({ standalone: false, online: false, probeOk: false })
    scriptError(MAIN_JS)
    expect(box().textContent).toMatch(/Connect to the internet, then try again/)
    tapTryAgain()
    await flush()
    expect(window.fetch).toHaveBeenCalledTimes(1)
    expect(B.reload).not.toHaveBeenCalled()
    expect(box().textContent).toMatch(/You.re offline/)
    // Never "reload anyway" while offline: a second tap checks again
    tapTryAgain()
    await flush()
    expect(window.fetch).toHaveBeenCalledTimes(2)
    expect(B.reload).not.toHaveBeenCalled()
    window.fetch.mockImplementation(() => Promise.resolve({ ok: true }))
    goOnline()
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('the phone wrongly says it is offline: a tap checks, and reloads when Dogleg can be reached', async () => {
    for (const standalone of [false, true]) {
      const B = boot({ standalone, online: false })
      scriptError(MAIN_JS)
      await flush()
      expect(window.fetch).not.toHaveBeenCalled() // nothing automatic while offline
      tapTryAgain()
      await flush()
      expect(window.fetch).toHaveBeenCalledTimes(1)
      expect(B.reload).toHaveBeenCalledTimes(1)
    }
  })

  test('browser tab: coming back online without a tap does nothing', async () => {
    const B = boot({ standalone: false, online: false })
    scriptError(MAIN_JS)
    goOnline()
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    expect(box().textContent).toMatch(/Dogleg didn.t load/)
  })
})

describe('main.js fails while starting (E2)', () => {
  test('shows the message only after 1.5 s, then retries in the installed app', async () => {
    const B = boot({ standalone: true })
    startError()
    jest.advanceTimersByTime(1499)
    expect(B.failed).toBeNull()
    expect(box().className).toBe('')
    jest.advanceTimersByTime(1)
    expect(box().textContent).toMatch(/Dogleg didn.t load/)
    expect(box().textContent).toMatch(/E2/)
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('nothing if React started in the meantime', async () => {
    const B = boot({ standalone: true })
    startError()
    jest.advanceTimersByTime(500)
    reactStarts()
    jest.advanceTimersByTime(1000)
    await flush()
    expect(B.failed).toBeNull()
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('errors from other files are ignored', () => {
    const B = boot({ standalone: true })
    window.dispatchEvent(new ErrorEvent('error', { message: 'x', filename: 'https://www.googletagmanager.com/gtag/js' }))
    window.dispatchEvent(new ErrorEvent('error', { message: 'x', filename: 'https://www.dogleg.io/static/js/77.abc12345.chunk.js' }))
    jest.advanceTimersByTime(2000)
    expect(B.failed).toBeNull()
  })
})

describe('slow start (E3)', () => {
  test('a slow but working load: spinner only, then "still loading" (spinner kept) at 12 s, never "didn\'t load", never a reload from a timer', async () => {
    const B = boot({ standalone: true })
    jest.advanceTimersByTime(11999)
    expect(box().className).toBe('')
    jest.advanceTimersByTime(1)
    expect(box().textContent).toMatch(/Still loading Dogleg/)
    expect(box().textContent).not.toMatch(/didn.t load/)
    expect(box().textContent).toMatch(/E3 · 12 s/)
    // The spinner keeps going, and Try again is the quieter, secondary button
    expect(box().querySelector('.dogleg-boot-ring .dogleg-boot-spin')).not.toBeNull()
    expect(box().querySelector('button').className).toBe('dogleg-boot-secondary')
    expect(html).toMatch(/#dogleg-boot\.dogleg-boot-failed>\.dogleg-boot-ring/) // only the placeholder's own ring is hidden
    jest.advanceTimersByTime(120000)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    expect(window.fetch).not.toHaveBeenCalled()
    // The code arrives after all: React replaces the message
    reactStarts()
    await flush()
    expect(box()).toBeNull()
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('is checked again when the app comes back to the front (timers stop in the background)', async () => {
    const B = boot({ standalone: true })
    // 31 s pass while iOS keeps the app in the background and runs no timers
    jest.setSystemTime(Date.now() + 31000)
    setVisibility('visible')
    expect(box().textContent).toMatch(/Still loading Dogleg/)
    jest.advanceTimersByTime(1000)
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('a quick switch away and back before 30 s does not throw a slow download away', async () => {
    const B = boot({ standalone: true })
    jest.advanceTimersByTime(14000)
    expect(B.failed).toBe('E3')
    setVisibility('hidden'); setVisibility('visible')
    jest.advanceTimersByTime(5000)
    await flush()
    expect(window.fetch).not.toHaveBeenCalled()
    expect(B.reload).not.toHaveBeenCalled()
    expect(box().textContent).toMatch(/Still loading Dogleg/)
  })

  test('a real error after "taking a while" replaces it (and retries in the installed app)', async () => {
    const B = boot({ standalone: true })
    jest.advanceTimersByTime(12000)
    expect(B.failed).toBe('E3')
    scriptError(MAIN_JS)
    expect(B.failed).toBe('E1')
    expect(box().textContent).toMatch(/didn.t load/)
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

})

// The browser draws nothing at all (pure white, the splash included) until
// main.css has arrived
describe('main.css', () => {
  const addMainCss = () => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'https://www.dogleg.io/static/css/main.abc12345.css'
    document.head.appendChild(link)
    return link
  }
  const stylesheets = () => [...document.querySelectorAll('link[rel="stylesheet"]')]

  test('not here after 5 s: a second copy starts without blocking anything, and takes over once it has loaded', () => {
    boot({ standalone: true })
    const link = addMainCss()
    jest.advanceTimersByTime(4999)
    expect(stylesheets()).toEqual([link])
    jest.advanceTimersByTime(1)
    const [copy, original] = stylesheets()
    expect(original).toBe(link) // still downloading: left alone
    expect(copy.href).toMatch(/\/static\/css\/main\.abc12345\.css\?r=\d+$/)
    expect(copy.media).toBe('print') // doesn't block drawing
    copy.onload()
    expect(copy.media).toBe('all')
    expect(stylesheets()).toEqual([copy]) // the stuck one no longer blocks drawing
    jest.advanceTimersByTime(7000)
    expect(stylesheets()).toEqual([copy]) // no third copy
  })

  test('still stuck at 12 s: stop waiting for it, so the page can draw (the second copy keeps loading)', () => {
    boot()
    const link = addMainCss()
    jest.advanceTimersByTime(12000)
    const links = stylesheets()
    expect(links).toHaveLength(1)
    expect(links[0]).not.toBe(link)
    expect(links[0].href).toMatch(/\/static\/css\/main\.abc12345\.css\?r=\d+$/)
    expect(links[0].media).toBe('print')
    links[0].onload()
    expect(links[0].media).toBe('all')
  })

  test('a main.css that has arrived is never touched', () => {
    boot()
    const link = addMainCss()
    Object.defineProperty(link, 'sheet', { value: {}, configurable: true })
    jest.advanceTimersByTime(13000)
    expect(stylesheets()).toEqual([link])
  })

  test('a download error is retried once, straight away', () => {
    boot()
    const link = addMainCss()
    link.dispatchEvent(new Event('error'))
    const fresh = document.querySelector('link[rel="stylesheet"]')
    expect(fresh).not.toBe(link)
    fresh.dispatchEvent(new Event('error'))
    jest.advanceTimersByTime(13000)
    expect(stylesheets()).toEqual([fresh]) // once per page
    expect(window.__doglegBoot.failed).toBe('E3') // no message of its own for CSS
  })

  test('a message already showing (main.js failed) can still be seen: a stuck main.css is dropped at 12 s', () => {
    const B = boot()
    const link = addMainCss()
    scriptError(MAIN_JS)
    expect(B.failed).toBe('E1')
    jest.advanceTimersByTime(12000)
    expect(stylesheets()).not.toContain(link)
    expect(B.failed).toBe('E1') // the real problem stays on screen
    expect(box().textContent).toMatch(/Dogleg didn.t load/)
  })
})

describe('checking again after a failed automatic check (network still waking up)', () => {
  const fetches = () => window.fetch.mock.calls.length
  const tick = async (ms) => { jest.advanceTimersByTime(ms); await flush() }

  test('installed app, E1: checks again after 5, 10 and 20 s, then every 30 s, and reloads once a check succeeds', async () => {
    const B = boot({ standalone: true, probeOk: false })
    scriptError(MAIN_JS)
    await flush()
    expect(fetches()).toBe(1)
    await tick(4999)
    expect(fetches()).toBe(1)
    await tick(1)
    expect(fetches()).toBe(2)
    await tick(10000)
    expect(fetches()).toBe(3)
    await tick(20000)
    expect(fetches()).toBe(4)
    await tick(30000)
    expect(fetches()).toBe(5)
    await tick(30000)
    expect(fetches()).toBe(6)
    expect(B.reload).not.toHaveBeenCalled()
    expect(box().textContent).toMatch(/Dogleg didn.t load/)

    window.fetch.mockImplementation(() => Promise.resolve({ ok: true })) // the network works now
    await tick(30000)
    expect(B.reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('dogleg-boot-retry')).toMatch(/^\d+$/)
  })

  test('E2 is checked again too', async () => {
    const B = boot({ standalone: true, probeOk: false })
    startError()
    await tick(1500)
    expect(fetches()).toBe(1)
    window.fetch.mockImplementation(() => Promise.resolve({ ok: true }))
    await tick(5000)
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('the offline message: "online" comes before the network works; a later check reloads', async () => {
    const B = boot({ standalone: true, online: false })
    scriptError(MAIN_JS)
    expect(box().textContent).toMatch(/as soon as you.re back online/)
    window.fetch.mockImplementationOnce(() => Promise.resolve({ ok: false }))
    goOnline()
    await flush()
    expect(fetches()).toBe(1)
    expect(B.reload).not.toHaveBeenCalled()
    await tick(5000)
    expect(fetches()).toBe(2)
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('paused while the app is in the background or offline; coming back starts again', async () => {
    const B = boot({ standalone: true, probeOk: false })
    scriptError(MAIN_JS)
    await flush()
    setVisibility('hidden')
    await tick(120000)
    expect(fetches()).toBe(1)
    setVisibility('visible')
    await tick(1000)
    expect(fetches()).toBe(2)
    setNav('onLine', false)
    await tick(120000)
    expect(fetches()).toBe(2)
    window.fetch.mockImplementation(() => Promise.resolve({ ok: true }))
    goOnline()
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('browser tab: never checks or reloads by itself', async () => {
    const B = boot({ standalone: false, probeOk: false })
    scriptError(MAIN_JS)
    await tick(120000)
    expect(fetches()).toBe(0)
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('E3 (the code may still be downloading): no repeated checks', async () => {
    const B = boot({ standalone: true, probeOk: false })
    await tick(12000)
    expect(B.failed).toBe('E3')
    setVisibility('hidden'); setVisibility('visible')
    await tick(1000)
    expect(fetches()).toBe(0) // too soon (under 30 s): the download may still arrive
    await tick(20000)
    setVisibility('hidden'); setVisibility('visible')
    await tick(1000)
    expect(fetches()).toBe(1) // the one check on coming back to the front
    await tick(120000)
    expect(fetches()).toBe(1)
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('main.js fails twice in a row (flaky network on waking): tries again when the 15 s gap is over', async () => {
    let B = boot({ standalone: true })
    scriptError(MAIN_JS)
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
    await tick(2000)
    B = boot({ standalone: true })
    scriptError(MAIN_JS)
    await tick(12999)
    expect(B.reload).not.toHaveBeenCalled()
    await tick(1)
    expect(B.reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('dogleg-boot-retries')).toBe('2')
  })

  test('main.js missing for good: at most 3 automatic reloads, 15, 30 and 60 s apart, then it waits (no loop)', async () => {
    const reloadsAt = []
    let t = 0
    let B = boot({ standalone: true })
    for (let page = 0; page < 6; page++) {
      scriptError(MAIN_JS)
      await flush()
      let waited = 0
      while (!B.reload.mock.calls.length && waited < 300000) { await tick(1000); waited += 1000 }
      t += waited
      if (!B.reload.mock.calls.length) break
      reloadsAt.push(t)
      await tick(1000); t += 1000 // the reloaded page arrives
      B = boot({ standalone: true })
    }
    expect(reloadsAt).toHaveLength(3)
    expect(reloadsAt[1] - reloadsAt[0]).toBeGreaterThanOrEqual(15000)
    expect(reloadsAt[2] - reloadsAt[1]).toBeGreaterThanOrEqual(30000)
    expect(sessionStorage.getItem('dogleg-boot-retries')).toBe('3')
    // Reopening the app (or a tap) still tries again, once the gap is over
    await tick(60000)
    setVisibility('hidden'); setVisibility('visible')
    await tick(1000)
    expect(B.reload).toHaveBeenCalledTimes(1)
  })
})

describe('the page was cut short before the placeholder arrived', () => {
  const cutShort = (readyState) => {
    const B = boot({ attach: false })
    document.getElementById('root').innerHTML = ''
    Object.defineProperty(document, 'readyState', { value: readyState, configurable: true })
    return B
  }
  afterEach(() => { delete document.readyState })

  test('at 12 s the message is drawn on <body>; if the placeholder arrives after all, it takes the message over', async () => {
    const B = cutShort('loading')
    jest.advanceTimersByTime(12000)
    expect(B.failed).toBe('E3')
    expect(B.started).toBe(false)
    expect(box().parentNode).toBe(document.body)
    expect(box().textContent).toMatch(/Still loading Dogleg/)

    document.getElementById('root').innerHTML = placeholder
    B.attach()
    expect(document.querySelectorAll('#dogleg-boot')).toHaveLength(1)
    expect(box().parentNode.id).toBe('root')
    expect(box().textContent).toMatch(/Still loading Dogleg/)

    reactStarts()
    await flush()
    expect(B.started).toBe(true)
    expect(box()).toBeNull()
  })

  test('the message on <body> goes as soon as React draws, even without attach()', async () => {
    const B = cutShort('interactive')
    jest.advanceTimersByTime(12000)
    expect(B.started).toBe(false)
    expect(box().parentNode).toBe(document.body)
    reactStarts()
    await flush()
    expect(B.started).toBe(true)
    expect(box()).toBeNull()
    expect(document.getElementById('root').textContent).toBe('the app')
  })

  test('Try again works from the message on <body>', async () => {
    const B = cutShort('loading')
    jest.advanceTimersByTime(12000)
    tapTryAgain()
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('no <body> yet: nothing is drawn and nothing breaks', () => {
    const B = cutShort('loading')
    const body = document.body
    document.documentElement.removeChild(body)
    try {
      expect(() => jest.advanceTimersByTime(12000)).not.toThrow()
      expect(B.failed).toBe('E3')
      expect(document.getElementById('dogleg-boot')).toBeNull()
    } finally {
      document.documentElement.appendChild(body)
    }
  })
})

describe('Try again', () => {
  test('a failed check: the first tap does not reload, a second tap within 60 s does', async () => {
    const B = boot({ standalone: false, probeOk: false })
    scriptError(MAIN_JS)
    tapTryAgain()
    expect(box().textContent).toMatch(/Checking your connection/)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    expect(box().textContent).toMatch(/Still can.t reach Dogleg. Tap Try again to reload anyway/)
    jest.advanceTimersByTime(30000)
    tapTryAgain()
    await flush()
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('after 60 s the second tap checks again first', async () => {
    const B = boot({ standalone: false, probeOk: false })
    scriptError(MAIN_JS)
    tapTryAgain()
    await flush()
    jest.advanceTimersByTime(61000)
    tapTryAgain()
    await flush()
    expect(window.fetch).toHaveBeenCalledTimes(2)
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('with a service worker in charge, the tap removes it and its copy of the app first', async () => {
    const unregister = jest.fn(() => Promise.resolve(true))
    const other = jest.fn(() => Promise.resolve(true))
    window.navigator.serviceWorker = {
      controller: {},
      getRegistrations: jest.fn(() => Promise.resolve([
        { active: { scriptURL: 'https://www.dogleg.io/service-worker.js' }, unregister },
        { active: { scriptURL: 'https://www.dogleg.io/other-worker.js' }, unregister: other },
      ])),
    }
    const del = jest.fn(() => Promise.resolve(true))
    window.caches = { keys: jest.fn(() => Promise.resolve(['workbox-precache-v2-https://www.dogleg.io/', 'something-else'])), delete: del }
    const B = boot({ standalone: false })
    scriptError(MAIN_JS)
    expect(box().textContent).toMatch(/E1 · 0 s · sw/)
    tapTryAgain()
    await flush()
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
    expect(del).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledWith('workbox-precache-v2-https://www.dogleg.io/')
    expect(B.reload).toHaveBeenCalledTimes(1)
  })

  test('removing the service worker never holds up the reload for more than 2 s', async () => {
    window.navigator.serviceWorker = { controller: {}, getRegistrations: jest.fn(() => new Promise(() => {})) }
    const B = boot({ standalone: false })
    scriptError(MAIN_JS)
    tapTryAgain()
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
    jest.advanceTimersByTime(2000)
    expect(B.reload).toHaveBeenCalledTimes(1)
  })
})

describe('React crashed after starting (E5)', () => {
  test('draws a full-screen message on <body>, even though the app had started', async () => {
    const B = boot({ standalone: true })
    reactStarts()
    await flush()
    document.getElementById('root').innerHTML = '' // React removed everything
    B.crashed()
    expect(box().parentNode).toBe(document.body)
    expect(box().className).toBe('dogleg-boot-failed')
    expect(box().textContent).toMatch(/Something went wrong/)
    expect(box().textContent).toMatch(/E5/)
    expect(box().querySelector('a').getAttribute('href')).toBe('/')
    // No automatic reload: the same error would likely happen again
    jest.advanceTimersByTime(60000)
    setVisibility('hidden'); setVisibility('visible')
    jest.advanceTimersByTime(2000)
    await flush()
    expect(B.reload).not.toHaveBeenCalled()
  })

  test('Try again checks, then reloads, and leaves the service worker alone', async () => {
    const unregister = jest.fn(() => Promise.resolve(true))
    window.navigator.serviceWorker = {
      controller: {},
      getRegistrations: jest.fn(() => Promise.resolve([{ active: { scriptURL: '/service-worker.js' }, unregister }])),
    }
    const B = boot({ standalone: true })
    reactStarts()
    await flush()
    B.crashed()
    tapTryAgain()
    await flush()
    expect(window.fetch).toHaveBeenCalledTimes(1)
    expect(B.reload).toHaveBeenCalledTimes(1)
    expect(unregister).not.toHaveBeenCalled()
  })

  test('a crash before React drew anything still shows the message, outside #root', () => {
    const B = boot({ standalone: true })
    B.crashed()
    expect(box().parentNode).toBe(document.body)
    expect(document.querySelectorAll('#dogleg-boot')).toHaveLength(1)
    expect(box().textContent).toMatch(/Something went wrong/)
  })
})

test('a failure noticed before the placeholder exists is drawn once attach() runs', () => {
  const B = boot({ attach: false })
  document.getElementById('root').innerHTML = '' // the placeholder hasn't arrived yet
  Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true })
  try {
    scriptError(MAIN_JS)
    expect(B.failed).toBe('E1')
    expect(B.started).toBe(false)
    document.getElementById('root').innerHTML = placeholder
    B.attach()
    expect(document.querySelectorAll('#dogleg-boot')).toHaveLength(1)
    expect(box().parentNode.id).toBe('root')
    expect(box().textContent).toMatch(/Dogleg didn.t load/)
  } finally {
    delete document.readyState
  }
})
