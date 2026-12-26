import { bcpTable } from '../core/bcpBattle'
import { app } from './app'
import {
  bcpAccountLabel,
  bcpBattles,
  bcpBudget,
  bcpUser,
  discardBcpChallenge,
  hasBcpChallenge,
  invalidateBcpChallenges,
  issueBcpChallenge,
  matchBcpChallenge,
} from './bcp'
import { bcpArmyRoster } from './bcpImport'
import { ProductRequestError } from './product/dispatch'
import { EXTERNAL_LINK_CHANGED } from './product/procedures/social'
import type { ExternalLinkState } from './productOperator/battles'
import { inTurn } from './rpc'

export async function linkedBcpAccount(userId: string) {
  const accounts = await app().repository.externalAccountsByUser(userId)
  return accounts.find((account) => account.source === 'bcp') ?? null
}

/** Bound to the BCP account's link revision and holder, and to the BCP account this player holds, as they are now. */
export async function bcpChallenge(userId: string, bcpUserId: string) {
  return issueBcpChallenge(userId, bcpUserId, await app().repository.externalAccountLinkState('bcp', bcpUserId, userId))
}

/**
 * One import at a time for each player and BCP account, so two runs never share out BCP's answers or race to link one
 * account; process memory is enough, as one process serves the app.
 */
const running = new Set<string>()

/**
 * Links the account once its bio carries the player's code, then streams each tournament game's outcome and the totals;
 * without an id it imports again from the account already linked.
 */
export async function importBcpHistory(userId: string, bcpUserId?: string) {
  const held: string[] = []
  const hold = (key: string) => {
    if (running.has(key)) throw new Response('A Best Coast Pairings import is already running. Wait for it to finish.', { status: 409 })
    running.add(key)
    held.push(key)
  }
  const release = () => {
    for (const key of held) running.delete(key)
  }
  let streaming = false
  try {
    hold(`user:${userId}`)
    const instance = app()
    const linked = await linkedBcpAccount(userId)
    const requested = bcpUserId ?? null
    const proving = !linked || (requested !== null && requested !== linked.playerId)
    const budget = bcpBudget()
    let account: { id: string; name: string }
    let proof: { code: string; expectedLink: ExternalLinkState } | undefined
    if (proving) {
      if (!requested) return { outcome: 'not-found' as const }
      hold(`bcp:${requested}`)
      const user = await bcpUser(requested, budget)
      if (!user) return { outcome: 'not-found' as const }
      if (user.id !== requested) hold(`bcp:${user.id}`)
      const matched = matchBcpChallenge(userId, user.id, user.bio)
      if (!matched) return { outcome: 'unverified' as const }
      account = { id: user.id, name: bcpAccountLabel(user) }
      proof = matched
    } else {
      account = { id: linked.playerId, name: linked.name }
      hold(`bcp:${account.id}`)
    }
    const loaded = instance.catalogue()
    if (!loaded) throw new Response('Army data is unavailable. Try again later.', { status: 503 })
    const { battles, truncated, leftOut } = await bcpBattles(account.id, budget)
    /** Set only when this run proves the account, which it links before importing anything. */
    let linkedSeats = new Set<string>()
    if (proof) {
      // The code can expire, or give way to one this player asked for since, while the history is read.
      if (!hasBcpChallenge(userId, account.id, proof.code)) return { outcome: 'unverified' as const }
      try {
        linkedSeats = new Set(
          await instance.repository.linkExternalAccount({
            source: 'bcp',
            playerId: account.id,
            userId,
            name: account.name,
            expectedLink: proof.expectedLink,
          }),
        )
      } catch (error) {
        if (!(error instanceof ProductRequestError && error.message.endsWith(EXTERNAL_LINK_CHANGED))) throw error
        // The link changed since this code was shown, so it proves nothing more; only this player's code goes, as
        // another player's code for the account, or one shown since the change, still counts.
        discardBcpChallenge(userId, proof.code)
        return { outcome: 'unverified' as const }
      }
      // A code left in the bio from before this link never links the account again; one bound to the revision this link
      // made still does.
      invalidateBcpChallenges(account.id, proof.expectedLink.revision)
    }
    const translations = instance.catalogueTranslations()
    /** Each counted once among those the player joined. */
    const reported = new Set<string>()
    const outcomes = inTurn(battles, async ({ event, pairing }) => {
      const table = bcpTable(event, pairing, account.id)
      if (typeof table === 'string') return table === 'unfinished' ? table : 'skipped'
      const outcome = await instance.service.importBcpBattle(userId, account.id, table, {
        own: bcpArmyRoster(table.ownFaction, table.limit, loaded, translations),
        opponent: bcpArmyRoster(table.opponentFaction, table.limit, loaded, translations),
      })
      // This run's link seated the player there, so they joined the game rather than having it already.
      if (outcome === 'alreadyImported' && linkedSeats.has(table.sourceId) && !reported.has(table.sourceId)) {
        reported.add(table.sourceId)
        return 'joined' as const
      }
      return outcome
    })
    const counts = Promise.all(outcomes).then((done) => {
      const tally = { imported: 0, joined: 0, alreadyImported: 0, unfinished: 0, skipped: 0 }
      for (const outcome of done) tally[outcome]++
      // Linking can seat the player in games beyond what this run read.
      return { ...tally, joined: tally.joined + linkedSeats.size - reported.size }
    })
    void counts.then(release, release)
    streaming = true
    return { outcome: 'imported' as const, accountName: account.name, truncated, leftOut, outcomes, counts }
  } finally {
    if (!streaming) release()
  }
}
