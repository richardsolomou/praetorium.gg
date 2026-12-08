import { parseBcpProfileUrl } from '../core/bcpBattle'
import { app } from './app'
import { bcpAccountLabel, bcpBattles, bcpCode, bcpUser } from './bcp'
import { bcpArmyRoster } from './bcpImport'
import { inTurn } from './rpc'

export async function linkedBcpAccount(userId: string) {
  const accounts = await app().repository.externalAccountsByUser(userId)
  return accounts.find((account) => account.source === 'bcp') ?? null
}

/**
 * Links the BCP account a profile link names once its bio carries this player's code, and imports
 * its finished 40k tournament games, streaming each one's outcome and then the totals. Without a
 * link it imports again from the account already linked.
 */
export async function importBcpHistory(userId: string, profileUrl?: string) {
  const instance = app()
  const linked = await linkedBcpAccount(userId)
  const requested = profileUrl === undefined ? null : parseBcpProfileUrl(profileUrl)
  const proving = !linked || (requested !== null && requested !== linked.playerId)
  const bcpUserId = proving ? requested : linked.playerId
  const user = bcpUserId ? await bcpUser(bcpUserId) : null
  if (!user) return { outcome: 'not-found' as const }
  if (proving && !user.bio?.includes(bcpCode(userId, user.id))) return { outcome: 'unverified' as const }
  const loaded = instance.catalogue()
  if (!loaded) throw new Response('Army data is unavailable. Try again later.', { status: 503 })
  const { battles, truncated } = await bcpBattles(user.id)
  const accountName = bcpAccountLabel(user)
  const joined = proving
    ? await instance.repository.linkExternalAccount({ source: 'bcp', playerId: user.id, userId, name: accountName })
    : 0
  const translations = instance.catalogueTranslations()
  const outcomes = inTurn(battles, async (battle) =>
    instance.service.importBcpBattle(userId, user.id, battle, (factions, limit) => ({
      own: bcpArmyRoster(factions.own, limit, loaded, translations),
      opponent: bcpArmyRoster(factions.opponent, limit, loaded, translations),
    })),
  )
  // Each game streams its outcome as it comes in; the totals follow the last.
  const counts = Promise.all(outcomes).then((done) => {
    const tally = { imported: 0, joined: 0, alreadyImported: 0, unfinished: 0, skipped: 0 }
    for (const outcome of done) tally[outcome]++
    // Linking can claim seats anywhere in the account's history, beyond what this run read.
    return { ...tally, joined: tally.joined + joined, alreadyImported: Math.max(0, tally.alreadyImported - joined) }
  })
  return { outcome: 'imported' as const, accountName, truncated, outcomes, counts }
}
