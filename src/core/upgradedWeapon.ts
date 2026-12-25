const MARK = '|upgraded:'

/** Marks the printed profile's ID with the Enhancement, so the one improved copy stands apart (`withWeaponUpgrade`). */
export const upgradedWeaponId = (profileId: string, enhancement: string) => `${profileId}${MARK}${enhancement}`

/** The Enhancement's name comes first, since two names that differ only in a closing bracket read as one weapon's modes. */
export const upgradedWeaponName = (enhancement: string, weapon: string) => `${enhancement} (${weapon})`

/** Reverses `upgradedWeaponName`. */
export const upgradedBy = (name: string, weapon: string) => name.slice(0, -upgradedWeaponName('', weapon).length)

/** Undefined for a profile no Enhancement improves. */
export const upgradedFrom = (profileId: string) => {
  const at = profileId.indexOf(MARK)
  return at < 0 ? undefined : profileId.slice(0, at)
}
