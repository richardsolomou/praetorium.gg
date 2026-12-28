import { z } from 'zod'
import * as forms from '../contracts/schemas'
import { rosterTagChangeSchema } from '../core/rosterTags'
import { battleInvitePath } from '../core/notifications'
import { read, write } from './accountToolDefinition'
import { app } from './app'
import { battlefieldRules } from './battlefieldRules'
import { battlebaseCode } from './battlebase'
import { collectionNamesOf } from './collectionUnits'
import { importBattlebaseHistory, linkedBattlebaseAccount } from './battlebaseAccountImport'
import { captureMutation, inviteFriendToBattle } from './mutationTelemetry'
import { battlePath } from './pagePaths'
import { productActions } from './productActions'

const publicChange = { destructive: true, public: true }
const empty = z.object({})

// A hidden-list game plays on one table.
const ONLY_TABLE = { round: 0, table: 0 }
const battlefieldsInput = forms.tableBattlefieldsSchema.omit({ round: true, table: true })
const setBattlefieldInput = forms.setTableBattlefieldSchema.omit({ round: true, table: true })

export const workflowAccountTools = {
  list_my_battle_drafts: read(
    'List my battle drafts',
    'Finds unfinished setups the signed-in player has created or joined. Use a draft token with get_my_battle and submit_battle_action to resume it.',
    empty,
    async (owner) => {
      const drafts = await app().service.drafts(owner)
      return {
        drafts: drafts.map(({ token, playerDetails, settings }) => ({
          token,
          url: battlePath(token),
          size: settings.limit,
          missionPackId: settings.missionPackId,
          players: playerDetails.map(({ name }) => name),
        })),
      }
    },
  ),
  invite_friend_to_battle: write(
    'Send a battle invite to a friend',
    'Sends an in-app notification and returns the join link. Use the draft token from list_my_battle_drafts and the friend id from list_my_opponents. Confirm the recipient first.',
    forms.inviteToBattleSchema,
    async (owner, { token, friendId }) => {
      const { invite } = await inviteFriendToBattle(owner, token, friendId)
      return { joinUrl: battleInvitePath(invite) }
    },
    publicChange,
    async (owner, input) => {
      const { token, friendId } = forms.inviteToBattleSchema.parse(input)
      const instance = app()
      const [opponents, { screen }] = await Promise.all([
        instance.service.socialService.opponents(owner),
        instance.service.seatedBattle(token, owner),
      ])
      const friend = opponents.find(({ id }) => id === friendId)
      if (!friend) throw new Response('Friend not found.', { status: 404 })
      return `Send ${friend.name} an in-app invite to ${screen.view.players.map(({ name }) => name).join(' vs ')}.`
    },
  ),
  list_tournament_table_battlefields: read(
    'List battlefields for a hidden-list game',
    'Lists the allowed deployments and terrain layouts once a hidden-list game’s rosters are revealed, and the one assigned. Use the token from get_my_event.',
    battlefieldsInput,
    async (owner, { token, eventToken, missionPackId }) => {
      const instance = app()
      const event = await instance.service.sealedEventService.sealedEvent(token, owner, eventToken)
      if (!event) throw new Response('Hidden-list game not found.', { status: 404 })
      const { options } = await instance.service.sealedEventService.tableBattlefields(
        token,
        eventToken,
        owner,
        missionPackId,
        await battlefieldRules(),
      )
      return { options, assigned: event.battlefields[0] ?? null }
    },
  ),
  set_tournament_table_battlefield: write(
    'Assign a battlefield to a hidden-list game',
    'An organizer chooses a layout from list_tournament_table_battlefields. Use roll to draw an allowed layout or null to let the players choose.',
    setBattlefieldInput,
    async (owner, { token, eventToken, missionPackId, battlefield }) => {
      const assigned = await app().service.sealedEventService.setTableBattlefield(
        token,
        eventToken ?? token,
        owner,
        ONLY_TABLE.round,
        ONLY_TABLE.table,
        missionPackId,
        battlefield,
        await battlefieldRules(),
      )
      captureMutation(owner, 'sealed_event_battlefield_set', { rolled: battlefield === 'roll', cleared: battlefield === null })
      return { assigned }
    },
    publicChange,
  ),
  get_my_collection_wishlist: read(
    'Read my model wishlist',
    'Returns the models the player wants, with the datasheet id, name and wanted count. Includes models the player does not yet own.',
    empty,
    async (owner) => {
      const instance = app()
      const [wishes, units, simulator] = await Promise.all([
        instance.service.rosterService.collectionWishes(owner),
        instance.collectionUnitsFor(),
        instance.combatUnitsFor(),
      ])
      const names = collectionNamesOf(units, simulator)
      return {
        wishlist: Object.entries(wishes).map(([id, wanted]) => ({ id, name: names.get(id) ?? 'A datasheet from earlier rules', wanted })),
      }
    },
  ),
  import_collection: write(
    'Import multiple collection entries',
    'Saves collection counts in one operation. Match every row to a datasheet id with list_units. Use replace false to keep existing counts. Use true only after explicit confirmation to overwrite counts on matching entries. Entries omitted from the import stay in the collection, so imports can be split into batches.',
    forms.collectionImportSchema,
    async (owner, { rows, replace }) => {
      const result = await app().service.rosterService.importCollection(owner, rows, replace)
      captureMutation(owner, 'player_collection_imported', { rows: rows.length, replace, ...result })
      return result
    },
    publicChange,
    (_owner, input) => {
      const { rows, replace } = forms.collectionImportSchema.parse(input)
      return replace
        ? `Import ${rows.length} entries and overwrite matching collection counts.`
        : `Import ${rows.length} entries into your collection.`
    },
  ),
  change_rosters_in_bulk: write(
    'Apply an action to multiple rosters',
    'Archives, restores, locks, unlocks, changes visibility or deletes a named set of owned rosters in one operation. Confirm each roster and the exact action, especially deletion or publishing.',
    forms.rosterBatchSchema,
    async (owner, { ids, action }) => {
      const changed = await app().service.rosterService.changeRosters(owner, ids, action)
      captureMutation(owner, 'rosters_changed', { action, count: ids.length })
      return { action, changed }
    },
    publicChange,
    async (owner, input) => {
      const { ids, action } = forms.rosterBatchSchema.parse(input)
      const summaries = await app().service.rosterService.savedRosterSummaries(owner)
      const names = ids.map((id) => summaries.find((roster) => roster.id === id)?.name ?? id)
      return `Apply ${action} to ${names.map((name) => `“${name}”`).join(', ')}.`
    },
  ),
  list_roster_tags: read(
    'List my roster tags',
    'Returns the tag names on each saved roster group, keyed by the roster ids from list_my_rosters. A variant carries its base’s tags. A tag exists only while a roster carries it.',
    empty,
    async (owner) => app().repository.rosterTags(owner),
  ),
  change_roster_tags: write(
    'Organize my roster tags',
    'Adds or removes tag names on rosters by id from list_my_rosters, or renames or deletes a tag on every roster that carries it. Names match whatever their case, and a name already in use keeps its spelling. Untagged is kept for rosters with no tags. A roster carries at most 20 tags and a player keeps at most 200. Renaming a tag to another tag’s name merges them only with merge true; without it the rename is refused.',
    z.object({ change: rosterTagChangeSchema }),
    // The strict tags schema holds only the names on each list, as list_roster_tags gives them.
    async (owner, { change }) => productActions.changeRosterTags(owner, change),
    publicChange,
  ),
  list_saved_unit_loadouts: read(
    'List saved unit loadouts',
    'Lists the signed-in player’s saved unit loadouts with their ids, models and choices, including joined units.',
    empty,
    async (owner) => ({ loadouts: await app().service.rosterService.unitLoadouts(owner) }),
  ),
  save_unit_loadout: write(
    'Save a unit loadout',
    'Saves a named unit configuration using datasheet and choice ids from get_unit_options. Use a new UUID for a new configuration. Reusing an id keeps the first saved configuration. Use rename_unit_loadout to change its name.',
    forms.saveUnitLoadoutSchema,
    async (owner, data) => {
      await app().service.rosterService.saveUnitLoadout(owner, data)
      captureMutation(owner, 'unit_loadout_saved')
      return { id: data.id }
    },
    publicChange,
  ),
  rename_unit_loadout: write(
    'Rename a saved unit loadout',
    'Renames a loadout by id from list_saved_unit_loadouts.',
    forms.renameUnitLoadoutSchema,
    async (owner, { id, name }) => {
      await app().service.rosterService.renameUnitLoadout(owner, id, name)
      captureMutation(owner, 'unit_loadout_renamed')
      return { id, name }
    },
    publicChange,
  ),
  delete_unit_loadout: write(
    'Delete a saved unit loadout',
    'Deletes a loadout by id from list_saved_unit_loadouts. Confirm its name before deleting.',
    forms.unitLoadoutIdSchema,
    async (owner, { id }) => {
      await app().service.rosterService.deleteUnitLoadout(owner, id)
      captureMutation(owner, 'unit_loadout_deleted')
    },
    publicChange,
  ),
  get_linked_battlebase_account: read(
    'Read my linked BattleBase account',
    'Returns the BattleBase username previously verified by this player, or null.',
    empty,
    async (owner) => ({ username: (await linkedBattlebaseAccount(owner))?.name ?? null }),
  ),
  get_battlebase_link_code: read(
    'Get a BattleBase account verification code',
    'Returns the code the player must put in their BattleBase profile tagline before importing games for this username. The player updates the tagline on BattleBase.',
    forms.battlebaseUsernameSchema,
    async (owner, { username }) => ({ code: battlebaseCode(owner, username) }),
  ),
  import_battlebase_history: write(
    'Import finished games from BattleBase',
    'Imports up to 20 public games at a time from a verified BattleBase account, skipping unfinished or already imported games. Use a username when linking a new account after the player adds their verification code to their tagline. Confirm the import first, then repeat with nextCursor as before until nextCursor is null. Retrying the same page is safe.',
    forms.battlebaseImportSchema.extend({
      before: z.string().min(1).max(128).optional().describe('The nextCursor from an earlier import call. Omit on the first call.'),
    }),
    async (owner, { username, before }) => {
      if (!username && !(await linkedBattlebaseAccount(owner)))
        throw new Response('Name a BattleBase username to link, and first add its verification code to the tagline.', { status: 400 })
      const result = await importBattlebaseHistory(owner, username, { before })
      return result.outcome === 'imported'
        ? {
            outcome: result.outcome,
            username: result.username,
            counts: await result.counts,
            linkedSeats: result.linkedSeats,
            nextCursor: result.nextCursor,
          }
        : { outcome: result.outcome }
    },
    publicChange,
  ),
}
