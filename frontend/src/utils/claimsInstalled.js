// Does the live database have "Claim your round" (database/claim_links.sql)?
// The founder pastes that SQL by hand, so for a while it may not. What this
// page load has found out so far:
//   true   a claim call worked
//   false  the claim functions are missing
//   null   not known yet
// services/claimService.js sets it from every call it makes. It lives here,
// in a file with no imports, so code loaded at start-up (utils/firstVisit.js)
// can read it without pulling in the Supabase client.

let installed = null

export function setClaimsInstalled(value) {
  installed = value === true ? true : value === false ? false : null
}

export function claimsKnownInstalled() {
  return installed
}
