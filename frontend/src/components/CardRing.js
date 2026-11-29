import { ringClass, ringLabel } from '../utils/weeklyCard'

// The weekly card's avatar ring (docs/weekly_card.md): a thin red ring all
// week after a card in the red last week (−4 or better), gold after Lights
// out (−6 or better). It goes around the round-card author avatar in the
// Feed and the profile header avatars, and nowhere else (not comments, the
// Cup, follower lists or search), so status doesn't follow people around.
//
// flair: { tier: 'red' | 'lights_out', to_par } from cardService
// (getCardFlair for round cards, the Card Book's last_week on profiles).
// Anything else (no flair, the call failed, the feature is missing, a
// voided card) leaves the avatar exactly as it was, with no wrapper.
// showTitle={false} drops the hover tooltip (the screen-reader text stays):
// on your own Profile the ring wraps AvatarUpload, whose "change photo"
// pop-up renders inside it and would otherwise show the tooltip too.

function CardRing({ flair, children, className = '', showTitle = true }) {
  const ring = ringClass(flair?.tier)
  if (!ring) return children ?? null
  const label = ringLabel(flair)
  return (
    <span className={`inline-flex flex-shrink-0 rounded-full ${ring} ${className}`.trim()} title={showTitle ? label : undefined}>
      {children}
      <span className="sr-only">{label}</span>
    </span>
  )
}

export default CardRing
