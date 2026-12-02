import { isInAppBrowser } from './inAppBrowser'

// Instagram, Facebook, Messenger, TikTok and WhatsApp open links in their own
// small browsers, where Google refuses to sign anyone in (so the claim page
// and the sign-in screen hide "Continue with Google" there).

const IN_APP = {
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75 (iPhone15,2; iOS 18_0; en_US)',
  facebookIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.40.97;FBBV/1;FBDV/iPhone15,2]',
  facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.40.97;]',
  messenger: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MessengerForiOS',
  tiktok: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.0.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US',
  tiktokAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 trill_370 BytedanceWebview/d8a21c6',
  tiktokPlain: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 TikTok/37.0',
  whatsapp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.20.71',
}

const NORMAL = {
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1',
  desktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  gmailApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 GSA/340.0.677156553 Mobile/15E148 Safari/604.1',
}

describe('isInAppBrowser', () => {
  test.each(Object.entries(IN_APP))('%s is an in-app browser', (_name, ua) => {
    expect(isInAppBrowser(ua)).toBe(true)
  })

  test.each(Object.entries(NORMAL))('%s is a normal browser', (_name, ua) => {
    expect(isInAppBrowser(ua)).toBe(false)
  })

  test('nothing to go on means a normal browser', () => {
    for (const ua of ['', null, undefined, 42, {}, []]) expect(isInAppBrowser(ua)).toBe(false)
  })

  test("reads this browser's own user agent by default, and never throws", () => {
    const spy = jest.spyOn(window.navigator, 'userAgent', 'get')
    spy.mockReturnValue(IN_APP.instagram)
    expect(isInAppBrowser()).toBe(true)
    spy.mockReturnValue(NORMAL.safari)
    expect(isInAppBrowser()).toBe(false)
    spy.mockImplementation(() => { throw new Error('blocked') })
    expect(isInAppBrowser()).toBe(false)
    spy.mockRestore()
  })
})
