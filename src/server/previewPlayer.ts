import { app } from './app'

/** A player as their profile shows a reader with no account: their name and colour, and the record and rank it shows. */
export async function signedOutPlayer(userId: string) {
  const instance = app()
  const profile = await instance.service.profileService.userProfile(userId)
  if (!profile) return null
  const factions = (await instance.factionIndexFor())?.factions ?? []
  const rules = await instance.rulesFor()
  const [{ record }, rankings] = await Promise.all([
    instance.service.profileService.playerProfile(userId, null, {}, rules, factions),
    instance.service.standingsService.playerRankings(userId),
  ])
  return [profile, record, rankings] as const
}
