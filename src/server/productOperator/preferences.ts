import { z } from 'zod'
import type { PlayerDefaults } from '../../core/playerDefaults'
import type { CalendarFeedDates } from '../../core/calendarFeed'
import { listPreferencesSchema, type ListFilterScope, type ListPreferences } from '../../core/listFilter'
import { playerDefaultsSchema } from '../../contracts/schemas'
import { rosterFolderDocumentSchema, rosterTagsSchema, type RosterTagChange } from '../../core/rosterTags'
import { recentMatchupSchema, type RecentMatchup } from '../../core/recentMatchups'
import { abilityReminderSchema, type AbilityReminder } from '../../core/reminders'
import { battleChoicePicksSchema, type BattleChoicePicks } from '../../core/battleChoicePicks'
import { unitLoadoutSchema, type UnitLoadout } from '../../core/unitLoadouts'
import type { DiscoverList } from '../../core/rosterTrending'
import { deploymentPlacementsSchema, type DeploymentPlanSave } from '../../contracts/deploymentPlans'
import type { ProductBase } from './client'

const calendarFeedDates = z.object({
  leagues: z.array(
    z.object({ groupToken: z.string(), groupName: z.string(), publishedAt: z.number(), deadlines: z.array(z.number().nullable()) }),
  ),
  tournaments: z.array(z.object({ token: z.string(), name: z.string(), playsAt: z.number().nullable(), sealBy: z.number().nullable() })),
}) satisfies z.ZodType<CalendarFeedDates>
const recentMatchupRow = recentMatchupSchema.extend({ at: z.number().int() })
const favouriteDatasheetRow = z.object({ userId: z.string(), entryId: z.string(), at: z.number().int() })
const favouriteFactionRow = z.object({ userId: z.string(), catalogueId: z.string(), at: z.number().int() })
const favouriteDetachmentRow = z.object({
  userId: z.string(),
  catalogueId: z.string(),
  detachmentId: z.string(),
  at: z.number().int(),
})
const savedListRow = z.object({ listKey: z.string(), list: z.string(), savedAt: z.number().int() })
const deploymentPlanSummaryRow = z.object({
  id: z.string(),
  name: z.string(),
  side: z.string(),
  savedAt: z.number().int(),
  unitsChanged: z.boolean(),
  layoutFingerprint: z.string().nullable(),
})
// A stored plan's placements read through the schema its save was checked by.
const deploymentPlanRow = deploymentPlanSummaryRow.extend({
  rosterId: z.string(),
  layoutId: z.string(),
  placements: deploymentPlacementsSchema,
})
const unitLoadoutRow = unitLoadoutSchema.extend({ id: z.string(), name: z.string(), catalogueId: z.string(), createdAt: z.number().int() })

export function withPreferences<B extends ProductBase>(Base: B) {
  return class PreferenceOperations extends Base {
    async favouriteFactionsByUser(userId: string) {
      return this.read('favourite_factions_by_user', [userId], z.array(favouriteFactionRow))
    }

    async addFavouriteFaction(input: { userId: string; catalogueId: string; now: number }) {
      await this.call('add_favourite_faction', [input.userId, input.catalogueId, input.now])
    }

    /** `previews` are the faction IDs served beside the default rules (`previewFactionIds`); each removes only its own rows. */
    async removeFavouriteFaction(userId: string, catalogueId: string, previews: readonly string[] = []) {
      await this.call('remove_favourite_faction', [userId, catalogueId, previews])
    }

    async favouriteDetachmentsByUser(userId: string) {
      return this.read('favourite_detachments_by_user', [userId], z.array(favouriteDetachmentRow))
    }

    async addFavouriteDetachment(input: { userId: string; catalogueId: string; detachmentId: string; now: number }) {
      await this.call('add_favourite_detachment', [input.userId, input.catalogueId, input.detachmentId, input.now])
    }

    async removeFavouriteDetachment(userId: string, catalogueId: string, detachmentId: string, previews: readonly string[] = []) {
      await this.call('remove_favourite_detachment', [userId, catalogueId, detachmentId, previews])
    }

    async favouriteDatasheetsByUser(userId: string) {
      return this.read('favourite_datasheets_by_user', [userId], z.array(favouriteDatasheetRow))
    }

    async addFavouriteDatasheet(input: { userId: string; entryId: string; now: number }) {
      await this.call('add_favourite_datasheet', [input.userId, input.entryId, input.now])
    }

    async removeFavouriteDatasheet(userId: string, entryId: string) {
      await this.call('remove_favourite_datasheet', [userId, entryId])
    }

    /** Newest save first, each list as its stored `DiscoverList` JSON. */
    async savedListsByUser(userId: string) {
      return this.read('saved_lists_by_user', [userId], z.array(savedListRow))
    }

    async saveList(userId: string, list: DiscoverList) {
      return this.read('save_list', [userId, JSON.stringify(list)], z.enum(['saved', 'already', 'full']))
    }

    /** Whether the list was saved before. */
    async unsaveList(userId: string, listKey: string) {
      return this.read('unsave_list', [userId, listKey], z.boolean())
    }

    /** The player's plans for a roster on a layout, newest save first. */
    async deploymentPlansByRoster(userId: string, rosterId: string, layoutId: string) {
      return this.read('deployment_plans_by_roster', [userId, rosterId, layoutId], z.array(deploymentPlanSummaryRow))
    }

    /** The layout of the player's newest plan for a roster; null before their first. */
    async lastDeploymentPlanLayout(userId: string, rosterId: string) {
      return this.read('last_deployment_plan_layout', [userId, rosterId], z.string().nullable())
    }

    /** One of the player's plans; null for one that isn't theirs. */
    async deploymentPlan(id: string, userId: string) {
      return this.read('deployment_plan_of', [id, userId], deploymentPlanRow.nullable())
    }

    /** The fingerprint of a roster's units as stored now; null once it's gone. */
    async deploymentPlanUnits(rosterId: string) {
      return this.read('deployment_plan_units', [rosterId], z.string().nullable())
    }

    async deploymentPlanRosterCounts(userId: string) {
      return this.read('deployment_plan_roster_counts', [userId], z.array(z.object({ rosterId: z.string(), plans: z.number() })))
    }

    /** `hiddenRosterIds` are rosters the player can no longer open, whose plans don't count towards the limit. */
    async saveDeploymentPlan(userId: string, plan: DeploymentPlanSave, hiddenRosterIds: readonly string[] = []) {
      return this.read(
        'save_deployment_plan',
        [userId, JSON.stringify(plan), JSON.stringify(hiddenRosterIds)],
        z.enum(['saved', 'full', 'changed', 'refused']),
      )
    }

    /** Whether the player had this plan. */
    async deleteDeploymentPlan(id: string, userId: string) {
      return this.read('delete_deployment_plan', [id, userId], z.boolean())
    }

    async unitLoadoutsByUser(userId: string) {
      return this.read('unit_loadouts_by_user', [userId], z.array(unitLoadoutRow))
    }

    async saveUnitLoadout(id: string, userId: string, loadout: UnitLoadout, now: number) {
      return this.read('save_unit_loadout', [id, userId, JSON.stringify(loadout), now], z.enum(['saved', 'full', 'refused']))
    }

    async renameUnitLoadout(id: string, userId: string, name: string) {
      return this.read('rename_unit_loadout', [id, userId, name], z.boolean())
    }

    async deleteUnitLoadout(id: string, userId: string) {
      return this.read('delete_unit_loadout', [id, userId], z.boolean())
    }

    async recentMatchupsByUser(userId: string) {
      return this.read('recent_matchups_by_user', [userId], z.array(recentMatchupRow))
    }

    async rememberMatchup(input: RecentMatchup & { userId: string; pairing: string; now: number }, previews: readonly string[] = []) {
      await this.call('remember_matchup', [input.userId, input.pairing, input.shared, input.attacker, input.defender, input.now, previews])
    }

    async forgetMatchup(userId: string, pairing: string, previews: readonly string[] = []) {
      // Older sync receipts for a removal stored null.
      const result = await this.read('forget_matchup', [userId, pairing, previews], z.object({ removed: z.boolean() }).nullish())
      return result?.removed ?? false
    }

    async abilityRemindersByUser(userId: string) {
      return this.read('ability_reminders_by_user', [userId], z.array(abilityReminderSchema))
    }

    async saveAbilityReminder(userId: string, reminder: AbilityReminder, now: number) {
      return this.read('save_ability_reminder', [userId, JSON.stringify(reminder), now], z.enum(['saved', 'full']))
    }

    async deleteAbilityReminder(userId: string, key: string) {
      await this.call('delete_ability_reminder', [userId, key])
    }

    async listFilterPreferences(userId: string) {
      return this.read('list_filter_preferences', [userId], z.record(z.string(), listPreferencesSchema))
    }

    async setListFilterPreferences(userId: string, scope: ListFilterScope, preferences: ListPreferences, now: number) {
      return this.read('set_list_filter_preferences', [userId, scope, JSON.stringify(preferences), now], z.boolean())
    }

    async battleChoices(userId: string, scope: string) {
      return this.read('battle_choices', [userId, scope], battleChoicePicksSchema.nullable())
    }

    async setBattleChoices(userId: string, scope: string, picks: BattleChoicePicks, now: number) {
      await this.call('set_battle_choices', [userId, scope, JSON.stringify(picks), now])
    }

    /** The folders saved before tags, untouched, for an app opened before tags. */
    async rosterFolders(userId: string) {
      return this.read('roster_folders_by_user', [userId], rosterFolderDocumentSchema)
    }

    async rosterTags(userId: string) {
      return this.read('roster_tags_by_user', [userId], rosterTagsSchema)
    }

    async changeRosterTags(userId: string, change: RosterTagChange, now: number) {
      return this.read('change_roster_tags', [userId, JSON.stringify(change), now], rosterTagsSchema)
    }

    async playerDefaults(userId: string) {
      return this.read('player_defaults', [userId], playerDefaultsSchema)
    }

    async setPlayerDefaults(userId: string, defaults: PlayerDefaults, now: number) {
      return this.read('set_player_defaults', [userId, defaults.rosterVisibility, defaults.battleSize, now], playerDefaultsSchema)
    }

    async calendarFeedByUser(userId: string) {
      return this.read('calendar_feed_by_user', [userId], z.string().nullable())
    }

    async replaceCalendarFeed(userId: string, token: string, now: number) {
      await this.call('replace_calendar_feed', [userId, token, now])
    }

    async removeCalendarFeed(userId: string) {
      return this.read('remove_calendar_feed', [userId], z.boolean())
    }

    async calendarFeed(token: string) {
      return this.read('calendar_feed', [token], calendarFeedDates.nullable())
    }
  }
}
