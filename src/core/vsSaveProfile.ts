/** A VS Data profile keeps its record when a bearer or an attached member gets its own line. */
export function vsSaveProfile(id: string) {
  const profile = id.replace(/^attached:\d+:/, '').split('|')[0]!
  return profile.startsWith('vs:') ? profile.slice('vs:'.length) : undefined
}
