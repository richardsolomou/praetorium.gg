const MARK = '|upgraded:'

/**
 * The profile ID of the one copy of a weapon an Enhancement improves (`withWeaponUpgrade`): its printed profile's, marked
 * with the Enhancement.
 */
export const upgradedWeaponId = (profileId: string, enhancement: string) => `${profileId}${MARK}${enhancement}`

/**
 * An improved copy's name: the Enhancement's first, since two names that differ only in a closing bracket read as one
 * weapon's modes.
 */
export const upgradedWeaponName = (enhancement: string, weapon: string) => `${enhancement} (${weapon})`

/** The Enhancement an improved copy of `weapon` is named for (`upgradedWeaponName`). */
export const upgradedBy = (name: string, weapon: string) => name.slice(0, -upgradedWeaponName('', weapon).length)

/** The printed profile an improved copy's stands beside, or undefined for a profile no Enhancement improves. */
export const upgradedFrom = (profileId: string) => {
  const at = profileId.indexOf(MARK)
  return at < 0 ? undefined : profileId.slice(0, at)
}
