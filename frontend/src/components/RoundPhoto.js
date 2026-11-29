import { useState } from 'react'

// A round's photo, shown whole: never cropped to a fixed frame.
//
// The frame takes the photo's own shape once it has loaded, kept between
// 3:4 (a phone's portrait photo) and 16:9 (landscape), so a normal photo
// fills it exactly. Its height is capped (36rem, or 75% of the screen if that
// is less) so a tall photo can't take over a wide desktop feed. When the
// photo is taller or wider than the frame, it is shown whole and a soft,
// blurred copy of it fills the sides, like a photo mounted on a card.
//
// Before the photo loads the frame is 4:3. The shape is remembered per photo,
// so a card that re-renders (or comes back into view) doesn't jump.

export const MIN_RATIO = 3 / 4
export const MAX_RATIO = 16 / 9
export const DEFAULT_RATIO = 4 / 3

const knownRatios = new Map()

// The frame's width / height for a photo of this width / height
export function frameRatio(natural) {
  const n = Number(natural)
  if (natural === null || natural === undefined || !Number.isFinite(n) || n <= 0) return DEFAULT_RATIO
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, n))
}

// className adds to the frame (spacing, a fixed height...). fixedHeight: the
// caller sets the frame's height itself (say h-40), so it doesn't follow the
// photo's shape. children are drawn over the photo (a "Saving..." overlay).
export default function RoundPhoto({ src, alt = 'From this round', className = '', fixedHeight = false, children = null }) {
  const [loaded, setLoaded] = useState(null) // { src, ratio } of the last photo that loaded
  const ratio = loaded && loaded.src === src ? loaded.ratio : (knownRatios.get(src) ?? null)

  const onLoad = (event) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    if (!(width > 0 && height > 0)) return
    knownRatios.set(src, width / height)
    setLoaded({ src, ratio: width / height })
  }

  const frameClass = fixedHeight ? '' : 'w-full max-h-[min(36rem,75vh)]'
  const frameStyle = fixedHeight ? undefined : { aspectRatio: String(frameRatio(ratio)) }

  return (
    <div
      data-testid="round-photo"
      data-ratio={fixedHeight ? undefined : frameRatio(ratio).toFixed(4)}
      className={`relative overflow-hidden rounded-lg bg-gray-100 ${frameClass} ${className}`.trim()}
      style={frameStyle}
    >
      {/* The blurred fill, only seen where the photo doesn't reach */}
      <img
        src={src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-60"
      />
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onLoad={onLoad}
        className="relative w-full h-full object-contain"
      />
      {children}
    </div>
  )
}
