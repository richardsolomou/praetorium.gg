import { z } from 'zod'
import { withAchievements } from './productOperator/achievements'
import { withBattles } from './productOperator/battles'
import { ProductClient } from './productOperator/client'
import { withCollection } from './productOperator/collection'
import { withGroupsAndTournaments } from './productOperator/groupsAndTournaments'
import { withNotifications } from './productOperator/notifications'
import { withPreferences } from './productOperator/preferences'
import { withRosters } from './productOperator/rosters'
import { withSocial } from './productOperator/social'
import { withStandings } from './productOperator/standings'

/** Each operation family lives in `./productOperator/`; this class composes them over one connection. */
export class ProductOperator extends withGroupsAndTournaments(
  withNotifications(withPreferences(withCollection(withRosters(withSocial(withAchievements(withStandings(withBattles(ProductClient)))))))),
) {
  async health() {
    return this.reply('operator_health', [], z.literal(true))
  }

  async expireRosterEngagement() {
    await this.call('expire_roster_engagement', [])
  }

  /** Refolds every battle summary that is missing or from another digest version, a batch per transaction. */
  async refreshBattleSummaries() {
    let refreshed
    do refreshed = await this.reply('refresh_battle_summaries', [100], z.number().int().nonnegative())
    while (refreshed === 100)
  }

  async deleteUserData(userId: string) {
    if (!userId || userId.length > 128) throw new Error('Invalid user ID')
    await this.call('delete_user_data', [userId])
  }

  async syncReceipt(id: string, owner: string, fingerprint: string) {
    return this.read(
      'sync_receipt',
      [id, owner, fingerprint],
      z.object({ outcome: z.enum(['applied', 'refused']), message: z.string() }).nullable(),
    )
  }
}
