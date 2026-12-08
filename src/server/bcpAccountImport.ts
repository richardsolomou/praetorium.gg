import { bcpTable, parseBcpProfileUrl } from '../core/bcpBattle'
import { app } from './app'
import { bcpAccountLabel, bcpBattles, bcpBudget, bcpCode, bcpUser } from './bcp'
import { bcpArmyRoster } from './bcpImport'
import { inTurn } from './rpc'

export async function linkedBcpAccount(userId: string) {
  const accounts = await app().repository.externalAccountsByUser(userId)
  return accounts.find((account) => account.source === 'bcp') ?? null
}

/**
 * Links the BCP account a profile link names once its bio carries this player's code, and imports
 * its finished 40k tournament games, streaming each one's outcome and then the totals. Without a
 * link it imports again from the account already linked, as it was named when linked.
 */
export async function importBcpHistory(userId: string, profileUrl?: string) {
  const instance = app()
  const linked = await linkedBcpAccount(userId)
  const requested = profileUrl === undefined ? null : parseBcpProfileUrl(profileUrl)
  const proving = !linked || (requested !== null && requested !== linked.playerId)
  // One allowance for the whole run, the profile read included.
  const budget = bcpBudget()
  let account: { id: string; name: string }
  if (proving) {
    const user = requested ? await bcpUser(requested, budget) : null
    if (!user) return { outcome: 'not-found' as const }
    if (!user.bio?.includes(bcpCode(userId, user.id))) return { outcome: 'unverified' as const }
    account = { id: user.id, name: bcpAccountLabel(user) }
  } else account = { id: linked.playerId, name: linked.name }
  const loaded = instance.catalogue()
  if (!loaded) throw new Response('Army data is unavailable. Try again later.', { status: 503 })
  const { battles, truncated } = await bcpBattles(account.id, budget)
  const joined = proving
    ? await instance.repository.linkExternalAccount({ source: 'bcp', playerId: account.id, userId, name: account.name })
    : 0
  const translations = instance.catalogueTranslations()
  const outcomes = inTurn(battles, async ({ event, pairing }) => {
    const table = bcpTable(event, pairing, account.id)
    if (typeof table === 'string') return table === 'unfinished' ? table : 'skipped'
    return instance.service.importBcpBattle(userId, account.id, table, {
      own: bcpArmyRoster(table.ownFaction, table.limit, loaded, translations),
      opponent: bcpArmyRoster(table.opponentFaction, table.limit, loaded, translations),
    })
  })
  // Each game streams its outcome as it comes in; the totals follow the last.
  const counts = Promise.all(outcomes).then((done) => {
    const tally = { imported: 0, joined: 0, alreadyImported: 0, unfinished: 0, skipped: 0 }
    for (const outcome of done) tally[outcome]++
    // Linking can claim seats anywhere in the account's history, beyond what this run read.
    return { ...tally, joined: tally.joined + joined, alreadyImported: Math.max(0, tally.alreadyImported - joined) }
  })
  return { outcome: 'imported' as const, accountName: account.name, truncated, outcomes, counts }
}
