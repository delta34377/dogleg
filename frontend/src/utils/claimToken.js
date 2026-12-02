// A claim link's token (www.dogleg.io/c/<token>): 12 letters and digits
// from an alphabet without the look-alikes (no i, l, o, 0, 1). The database
// makes and checks them the same way (dogleg_claim_token in
// database/claim_links.sql); api/_lib/claimPreview.js keeps a copy for link
// previews. Kept in this small file so the sign-up code can check a token
// without loading the database client.
export const CLAIM_TOKEN_PATTERN = /^[abcdefghjkmnpqrstuvwxyz23456789]{12}$/

// The token as written in a link (trimmed, lower case), or null when it
// can't be one
export function cleanClaimToken(raw) {
  if (raw === null || raw === undefined) return null
  const token = String(raw).trim().toLowerCase()
  return CLAIM_TOKEN_PATTERN.test(token) ? token : null
}
