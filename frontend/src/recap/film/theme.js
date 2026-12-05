// The year film's look, "Daylight": Dogleg's own app look, bright and
// friendly. These are the canvas's colours; the DOM chrome around it
// (EndScreen, FilmView, SaveSheet, TextView, YearRecap) uses the same
// Tailwind colours as classes (white, gray-900/600, green-700), and
// FilmPlayer reads COLORS.bg for its opaque bars.
//
// White, the app's Tailwind greens (green-600 #16a34a is the brand), gray
// text, one warm orange (the pin flag, the hole of the year, and on the map
// the arc being drawn and the ring of the stop it reaches), the dog on the
// cover and the end card. Big numbers and titles in a bold rounded
// sans (Outfit ExtraBold, bundled); everything else in the system sans.
// No gradients, shadows, filters or emoji anywhere in the film.
//
// Contrast (small text needs 4.5:1): ink 17.7, ink2 7.6, ink3 4.8 and
// greenText 5.0 on white; white on `panel` 5.0; mint on `panel` 4.6;
// deep on `soft` 6.5; ink2 on `mist` 7.2; ink2 on `track` 6.9 (a map
// close-up's corner state; ink3 there is only 4.4).
// `green` (3.3 on white) is for big numbers, bars, lines and shapes only.
// The scorecard's marks: greenText and rust lines (5.0 and 5.2 on white);
// ink on their tints leaf, sprout and peach 14.6, 12.6 and 15.5.

const gray900 = (a) => `rgba(17, 24, 39, ${a})`

export const COLORS = Object.freeze({
  bg: '#FFFFFF',
  white: '#FFFFFF',
  // Greens (Tailwind green-50 ... green-800)
  mist: '#F0FDF4',
  soft: '#DCFCE7',
  leaf: '#BBF7D0',
  sprout: '#86EFAC',
  bright: '#22C55E',
  green: '#16A34A',
  greenText: '#15803D',
  panel: '#15803D',
  deep: '#166534',
  // On a panel: light text that still reads at 13 u
  mint: '#DCFCE7',
  // Grays (Tailwind gray-900 / 600 / 500 / 300 / 200 / 100)
  ink: '#111827',
  ink2: '#4B5563',
  ink3: '#6B7280',
  line: '#D1D5DB',
  hair: '#E5E7EB',
  track: '#F3F4F6',
  ink10: gray900(0.1),
  // The pin flag, the hole of the year, and on the map the arc being drawn
  // and the ring of the stop it reaches (orange-500); bunkers (amber-100)
  flag: '#F97316',
  sand: '#FEF3C7',
  // Over par on the best round's scorecard (kit SCORECARD): a bogey's
  // square in orange-700 (5.2:1 on white), filled with orange-100. The app
  // shows scores over par in orange (getScoreColor)
  rust: '#C2410C',
  peach: '#FFEDD5',
})

// The same tokens under CSS names (--bg, --green, ...); not used by the DOM
// chrome today, which uses Tailwind classes of the same colours
export const THEME = Object.freeze(Object.fromEntries(
  Object.entries(COLORS).map(([k, v]) => [`--${k.replace(/[A-Z0-9]+/g, (m) => `-${m.toLowerCase()}`)}`, v]),
))

// The app's own sans stack (0 KB)
export const SANS_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
// Outfit ExtraBold, registered by fonts.js as "Dogleg Display"
export const DISPLAY_FAMILY = 'Dogleg Display'
export const DISPLAY_WEIGHT = 800
export const DISPLAY_STACK = `"${DISPLAY_FAMILY}", ${SANS_STACK}`
// Without it: the system sans, at the same heavy weight
export const DISPLAY_FALLBACK = SANS_STACK

export const DEFAULT_FONTS = Object.freeze({ display: DISPLAY_FALLBACK, sans: SANS_STACK })
