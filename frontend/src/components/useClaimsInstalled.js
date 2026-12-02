import { useEffect, useState } from 'react'
import { claimService } from '../services/claimService'

// Does the live database have "Claim your round" (database/claim_links.sql)?
// false until a check says yes (one shared check per page load:
// claimService.claimsInstalled). enabled false: never asks, always false.
// Kept apart from TagGroupSheet.js so a round card can ask without
// downloading the sheet (and the whole partner picker) up front.
export function useClaimsInstalled(enabled) {
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    Promise.resolve(claimService.claimsInstalled()).then((yes) => {
      if (!cancelled && yes === true) setInstalled(true)
    }, () => {})
    return () => { cancelled = true }
  }, [enabled])
  return enabled && installed
}
