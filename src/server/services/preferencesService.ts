import type { PlayerDefaults } from '../../core/playerDefaults'
import type { RosterTagChange } from '../../core/rosterTags'
import type { RecentMatchup } from '../../core/recentMatchups'
import { ABILITY_REMINDERS_FULL, type AbilityReminder } from '../../core/reminders'
import type { PushPlatform } from '../../core/notificationConfig'
import { simulatorPairing } from '../../contracts/simulatorState'
import { currentMatchup, type ServedFactionId } from '../preferenceIds'
import { describeNotices } from '../pushNotifier'
import type { RepositoryPort } from '../productRepository'

export class PreferencesService {
  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
  ) {}

  async notices(userId: string) {
    const stored = await this.repository.noticesByUser(userId, this.clock())
    const described = await describeNotices(this.repository, stored)
    return stored.flatMap((notice, index) => {
      const message = described[index]
      return message ? [{ id: notice.id, kind: notice.kind, ...message, at: notice.at, read: notice.readAt !== null }] : []
    })
  }

  markNoticesRead(userId: string, ids: readonly string[]) {
    return this.repository.markNoticesRead(userId, ids, this.clock())
  }

  deletedNoticeIds(userId: string) {
    return this.repository.deletedNoticeIds(userId, this.clock())
  }

  deleteNotices(userId: string, ids: readonly string[]) {
    return this.repository.deleteNotices(userId, ids)
  }

  setPushEnabled(userId: string, enabled: boolean) {
    return this.repository.setPushEnabled(userId, enabled, this.clock())
  }

  changeRosterTags(userId: string, change: RosterTagChange) {
    return this.repository.changeRosterTags(userId, change, this.clock())
  }

  setPlayerDefaults(userId: string, defaults: PlayerDefaults) {
    return this.repository.setPlayerDefaults(userId, defaults, this.clock())
  }

  async recentMatchups(userId: string, served?: ServedFactionId): Promise<RecentMatchup[]> {
    const read = (await this.repository.recentMatchupsByUser(userId)).map(({ shared, attacker, defender }) => ({
      shared: currentMatchup(shared, served),
      attacker,
      defender,
    }))
    // A pairing remembered under earlier IDs and again under current ones reads as one, its newest.
    const pairings = read.map((entry) => simulatorPairing(entry.shared) ?? entry.shared)
    return read.filter((_entry, at) => pairings.indexOf(pairings[at]!) === at)
  }

  /** `previews` (`previewFactionIds`) keep a pairing on one rules version from replacing or removing another's. */
  rememberMatchup(userId: string, matchup: RecentMatchup, previews: readonly string[] = []) {
    const pairing = simulatorPairing(matchup.shared)
    if (!pairing) throw new Error('Choose both units before remembering a matchup.')
    return this.repository.rememberMatchup({ userId, pairing, ...matchup, now: this.clock() }, previews)
  }

  async forgetMatchup(userId: string, shared: string, previews: readonly string[] = []) {
    const pairing = simulatorPairing(shared)
    return pairing ? this.repository.forgetMatchup(userId, pairing, previews) : false
  }

  async setAbilityReminder(userId: string, reminder: AbilityReminder) {
    if ((await this.repository.saveAbilityReminder(userId, reminder, this.clock())) === 'full')
      throw new Response(ABILITY_REMINDERS_FULL, { status: 409 })
  }

  registerPushDevice(userId: string, device: { token: string; platform: PushPlatform }, sessionId: string) {
    return this.repository.registerPushToken({ userId, ...device, sessionId, now: this.clock() })
  }
}
