// Timing helpers for the film (SPEC 2.0). Pure.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
export const clamp01 = (v) => clamp(v, 0, 1)

// 0 before a, 1 after b, linear between
export const seg = (t, a, b) => (b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a)))

export const lerp = (a, b, k) => a + (b - a) * k

// Entrances
export const easeOutCubic = (x) => {
  const v = clamp01(x)
  return 1 - (1 - v) ** 3
}
// Paths and moves
export const easeInOutCubic = (x) => {
  const v = clamp01(x)
  return v < 0.5 ? 4 * v * v * v : 1 - ((-2 * v + 2) ** 3) / 2
}

export const out = easeOutCubic
export const inout = easeInOutCubic

// The time at which inout(seg(t, a, b)) reaches the fraction f (bisection;
// used once in prepare, never per frame)
export function inoutTimeAt(f, a, b) {
  const target = clamp01(f)
  let lo = 0
  let hi = 1
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2
    if (easeInOutCubic(mid) < target) lo = mid
    else hi = mid
  }
  return a + (b - a) * hi
}
