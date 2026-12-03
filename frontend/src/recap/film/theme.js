// The year film's look (SPEC 3.1): one set of tokens for the canvas and the
// DOM chrome around it (FilmPlayer, EndScreen use them as inline colours).
// Dark "clubhouse green" and cream, an editorial serif for the big numbers,
// the system sans for everything else. No gradients, shadows, filters or
// emoji anywhere in the film.

const cream = (a) => `rgba(243, 238, 223, ${a})`
const ink = (a) => `rgba(18, 48, 31, ${a})`

export const COLORS = Object.freeze({
  bg: '#10291C',
  stripe: '#143221',
  cream: '#F3EEDF',
  cream85: cream(0.85),
  cream64: cream(0.64),
  cream50: cream(0.5),
  cream25: cream(0.25),
  cream12: cream(0.12),
  hair: cream(0.18),
  accent: '#4ADE80',
  flag: '#E06A4E',
  paper: '#F1ECDD',
  ink: '#12301F',
  ink70: ink(0.7),
  ink60: ink(0.6),
  ink50: ink(0.5),
  ink18: ink(0.18),
  inkGreen: '#15803D',
})

// The same tokens under their CSS names (--bg, --cream-64, ...)
export const THEME = Object.freeze({
  '--bg': COLORS.bg,
  '--stripe': COLORS.stripe,
  '--cream': COLORS.cream,
  '--cream-85': COLORS.cream85,
  '--cream-64': COLORS.cream64,
  '--cream-50': COLORS.cream50,
  '--cream-25': COLORS.cream25,
  '--cream-12': COLORS.cream12,
  '--hair': COLORS.hair,
  '--accent': COLORS.accent,
  '--flag': COLORS.flag,
  '--paper': COLORS.paper,
  '--ink': COLORS.ink,
  '--ink-70': COLORS.ink70,
  '--ink-60': COLORS.ink60,
  '--ink-50': COLORS.ink50,
  '--ink-18': COLORS.ink18,
  '--ink-green': COLORS.inkGreen,
})

// The app's own sans stack (0 KB)
export const SANS_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
// Instrument Serif, registered by fonts.js as "Dogleg Display"
export const DISPLAY_FAMILY = 'Dogleg Display'
export const DISPLAY_STACK = `"${DISPLAY_FAMILY}", Georgia, serif`
export const DISPLAY_FALLBACK = 'Georgia, serif'

export const DEFAULT_FONTS = Object.freeze({ display: DISPLAY_FALLBACK, sans: SANS_STACK })
