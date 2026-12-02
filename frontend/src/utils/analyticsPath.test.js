import { hideClaimToken } from './analyticsPath'

// Page views sent to Vercel Web Analytics never carry a claim link's token

test('a claim link is counted as /c (the query string is kept)', () => {
  expect(hideClaimToken({ type: 'pageview', url: 'https://www.dogleg.io/c/k7fx9mqa2bcd' }))
    .toEqual({ type: 'pageview', url: 'https://www.dogleg.io/c' })
  expect(hideClaimToken({ type: 'pageview', url: 'https://www.dogleg.io/c/K7FX9MQA2BCD/?gclid=abc' }).url)
    .toBe('https://www.dogleg.io/c?gclid=abc')
})

test("the Add Round page a claim opens is sent without the golfer's score", () => {
  expect(hideClaimToken({ type: 'pageview', url: 'https://www.dogleg.io/add?with=abc&claim=1&score=91&gclid=xyz' }).url)
    .toBe('https://www.dogleg.io/add?with=abc&claim=1&gclid=xyz')
})

test('every other page is sent exactly as it was', () => {
  for (const url of [
    'https://www.dogleg.io/',
    'https://www.dogleg.io/rounds/UM6QVL?via=mike&ch=partner',
    'https://www.dogleg.io/courses/c/abc',
    'https://www.dogleg.io/c',
    'https://www.dogleg.io/add?gclid=xyz',
    'https://www.dogleg.io/add?with=abc',
    'https://www.dogleg.io/add?with=abc&claim=1',
  ]) {
    const event = { type: 'pageview', url }
    expect(hideClaimToken(event)).toBe(event)
  }
})

test('anything odd is passed through untouched', () => {
  expect(hideClaimToken(null)).toBeNull()
  const noUrl = { type: 'pageview' }
  expect(hideClaimToken(noUrl)).toBe(noUrl)
  const bad = { type: 'pageview', url: 'not a url' }
  expect(hideClaimToken(bad)).toBe(bad)
})
