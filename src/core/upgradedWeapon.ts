const MARK = '|upgraded:'

/**
 * The profile ID of the one copy of a weapon an Enhancement improves (`withWeaponUpgrade`): its printed profile's, marked
 * with the Enhancement.
 */
export const upgradedWeaponId = (profileId: string, enhancement: string) => `${profileId}${MARK}${enhancement}`

/** The printed profile an improved copy's stands beside, or undefined for a profile no Enhancement improves. */
export const upgradedFrom = (profileId: string) => {
  const at = profileId.indexOf(MARK)
  return at < 0 ? undefined : profileId.slice(0, at)
}
