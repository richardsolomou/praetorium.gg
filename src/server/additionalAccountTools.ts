import { z } from 'zod'
import * as forms from '../contracts/schemas'
import type { AgentTools } from './agentTools'
import { read, write } from './accountToolDefinition'
import { app } from './app'
import { captureMutation, joinInvitedBattle, removePlayerFromBattle, shareBattleLink, stopSharingBattleLink } from './mutationTelemetry'
import { GROUP_DOOR } from '../core/group'
import { battlePath, groupPath, hiddenListGamePath } from './pagePaths'
import { productActions, publishGroupLeague } from './productActions'
import { leagueFixtureUnfinished } from '../core/groupLeague'
import { battleInvitePath } from '../core/notifications'
import { feedbackAccountTools } from './feedbackTools'
import { workflowAccountTools } from './workflowAccountTools'
import { rosterVersionAccountTools } from './rosterVersionTools'

const publicAdd = { destructive: false, public: true }
const publicChange = { destructive: true, public: true }
const inviteInput = forms.battleInviteSchema.extend({
  invite: forms.battleInviteSchema.shape.invite.describe('The invite token in the last path segment of the Praetorium join link.'),
})

async function eventForApproval(owner: string, input: { token: string; eventToken?: string }) {
  const event = await app().service.sealedEventService.sealedEvent(input.token, owner, input.eventToken)
  if (!event) throw new Response('Hidden-list game not found.', { status: 404 })
  return event
}

function entrantName(event: Awaited<ReturnType<typeof eventForApproval>>, id: string) {
  const entrant = event.entries.find(({ userId }) => userId === id)
  if (!entrant) throw new Response('Entrant not found.', { status: 404 })
  return entrant.name
}

const tools = {
  ...workflowAccountTools,
  ...feedbackAccountTools,
  ...rosterVersionAccountTools,
  get_battle_invite: read(
    'Read a battle invite',
    'Shows who is at the table, the open places on each side and whether the battle has begun. Side indexes start at 0. Use before join_battle.',
    inviteInput,
    async (owner, { invite }) => {
      const result = await app().service.battleInvitation(invite, owner)
      if (!result) throw new Response('This link no longer joins a battle.', { status: 404 })
      return {
        ...result,
        url: result.token ? battlePath(result.token) : null,
        sides: result.sides.map((side) => side.map(({ name, army }) => ({ name, army }))),
      }
    },
  ),
  join_battle: write(
    'Join a battle from an invite',
    'Takes an open place on side 0 or 1 from get_battle_invite. Confirm the host and side with the player before joining.',
    forms.joinBattleSchema.extend(inviteInput.shape),
    async (owner, { invite, side }) => {
      const { token } = await joinInvitedBattle(owner, invite, side)
      return { token, url: battlePath(token) }
    },
    publicAdd,
    async (owner, input) => {
      const { invite, side } = forms.joinBattleSchema.parse(input)
      const battle = await app().service.battleInvitation(invite, owner)
      if (!battle) throw new Response('This link no longer joins a battle.', { status: 404 })
      return `Join ${battle.hostName ?? 'the host'}’s battle on side ${side + 1}.`
    },
  ),
  share_battle_invite: write(
    'Create a battle join link',
    'Creates or returns the join link for a battle the player can share. Anyone who has the link can use it to take an open place.',
    forms.tokenSchema,
    async (owner, { token }) => {
      const { invite } = await shareBattleLink(owner, token)
      return { joinUrl: battleInvitePath(invite) }
    },
    publicAdd,
  ),
  stop_sharing_battle_invite: write(
    'Retire a battle join link',
    'Disables a battle’s existing join link. People already seated keep their places.',
    forms.tokenSchema,
    async (owner, { token }) => {
      await stopSharingBattleLink(owner, token)
    },
    publicChange,
  ),
  play_both_battle_sides: write(
    'Play both sides of a battle',
    'Fills the open places in a draft with practice seats the signed-in player can control. Use create_battle with bothSides when starting a fresh draft.',
    forms.tokenSchema,
    async (owner, { token }) => {
      await app().service.playBothSides(token, owner)
    },
    publicChange,
  ),
  remove_battle_player: write(
    'Remove a player from a battle draft',
    'The creator removes a named player from a draft that has not started. This retires the current join link. Confirm the player and battle.',
    forms.removeBattlePlayerSchema,
    async (owner, { token, playerId }) => {
      await removePlayerFromBattle(owner, token, playerId)
    },
    publicChange,
    async (owner, input) => {
      const { token, playerId } = forms.removeBattlePlayerSchema.parse(input)
      const { screen } = await app().service.seatedBattle(token, owner)
      const player = screen.view.players.find(({ id }) => id === playerId)
      if (!player) throw new Response('That player is not seated in this battle.', { status: 404 })
      return `Remove ${player.name} from ${screen.view.players.map(({ name }) => name).join(' vs ')} and retire its join link.`
    },
  ),
  set_collection_models: write(
    'Set owned model count',
    'Sets the total number of models owned for a datasheet. Use its id from list_units or get_my_collection. Confirm the unit and count with the player.',
    forms.collectionModelsSchema,
    async (owner, data) => {
      await productActions.setCollectionModels(owner, data)
    },
    publicChange,
  ),
  set_collection_progress: write(
    'Set built and painted model counts',
    'Sets a datasheet’s built and painted totals. Read get_my_collection first and use the datasheet id it returns.',
    forms.collectionProgressSchema,
    async (owner, data) => {
      await productActions.setCollectionProgress(owner, data)
    },
    publicChange,
  ),
  set_collection_counts_as: write(
    'Set what a model collection entry counts as',
    'Replaces the alternative datasheets a unit’s models can be fielded as. Use datasheet ids from list_units. An empty list clears the alternatives.',
    forms.collectionCountsAsSchema,
    async (owner, data) => {
      await productActions.setCollectionCountsAs(owner, data)
    },
    publicChange,
  ),
  set_collection_wanted: write(
    'Set a wishlist model count',
    'Sets how many more models the player wants for a datasheet. Use its id from list_units; zero clears it.',
    forms.collectionWantedSchema,
    async (owner, data) => {
      await productActions.setCollectionWanted(owner, data)
    },
    publicChange,
  ),
  get_roster_loans: read(
    'Read loans of a saved roster',
    'Lists who holds a loan of the signed-in player’s own roster, by roster id from list_my_rosters.',
    forms.rosterIdSchema,
    async (owner, { id }) => ({ loans: await app().service.rosterService.rosterLoans(owner, id) }),
  ),
  list_borrowed_rosters: read(
    'List rosters friends lent you',
    'Lists rosters the signed-in player has borrowed from friends. Use a borrowed roster’s id to field or seal it where the site allows.',
    z.object({}),
    async (owner) => ({
      rosters: (await app().service.rosterService.rostersLentTo(owner)).map(({ summary, owner: lender }) => ({
        id: summary.id,
        name: summary.name,
        lender,
        url: `/rosters/${encodeURIComponent(summary.id)}`,
      })),
    }),
  ),
  lend_roster: write(
    'Lend a roster to a friend',
    'Lets a friend use an owned roster. Get the roster id from list_my_rosters and the borrower id from list_my_opponents. Confirm the roster and recipient.',
    forms.rosterLoanSchema,
    async (owner, { id, borrowerId }) => {
      await app().service.rosterService.lendRoster(owner, id, borrowerId)
      captureMutation(owner, 'roster_lent')
    },
    publicAdd,
    async (owner, input) => {
      const { id, borrowerId } = forms.rosterLoanSchema.parse(input)
      const instance = app()
      const [roster, opponents] = await Promise.all([
        instance.service.sealedEventService.ownRoster(owner, id),
        instance.service.socialService.opponents(owner),
      ])
      const friend = opponents.find((opponent) => opponent.id === borrowerId)
      if (!roster || !friend) throw new Response('Roster or friend not found.', { status: 404 })
      return `Lend “${roster.name}” to ${friend.name}.`
    },
  ),
  end_roster_loan: write(
    'End a roster loan',
    'Revokes a loan if the player owns the roster, or returns it if the player is the borrower. Confirm who loses access before calling.',
    forms.rosterLoanSchema,
    async (owner, { id, borrowerId }) => {
      await app().service.rosterService.endRosterLoan(owner, id, borrowerId)
      captureMutation(owner, 'roster_loan_ended', { by: owner === borrowerId ? 'borrower' : 'owner' })
    },
    publicChange,
  ),
  set_roster_locked: write(
    'Lock or unlock a roster',
    'Changes the saved roster’s edit lock. This does not change its army or visibility.',
    forms.rosterLockSchema,
    async (owner, { id, locked }) => {
      await app().service.rosterService.setRosterLocked(owner, id, locked)
      captureMutation(owner, 'roster_lock_updated', { locked })
      return { id, locked }
    },
    publicAdd,
  ),
  split_roster_variant: write(
    'Separate a roster variant',
    'Makes a saved variant a standalone roster without changing its army.',
    forms.rosterSplitSchema,
    async (owner, { id }) => {
      await app().service.rosterService.splitRosterVariant(owner, id)
      captureMutation(owner, 'roster_variant_split')
    },
    publicChange,
  ),
  create_group: write(
    'Create a group',
    'Creates a private group with the specified name. memberIds adds the player’s own friends at once; anyone else joins from the group’s link.',
    forms.createGroupSchema,
    async (owner, data) => {
      const { token } = await app().service.groupService.createGroup(owner, { ...data, ...GROUP_DOOR })
      captureMutation(owner, 'group_created', { members: data.memberIds.length })
      return { token, url: groupPath(token) }
    },
    publicAdd,
  ),
  update_group: write(
    'Update group details',
    'Anyone in a group replaces its name and description. Read get_my_group first and keep any fields the player did not ask to change.',
    forms.updateGroupSchema,
    async (owner, { token, name, description }) => {
      await app().service.groupService.updateGroup(token, owner, { name, description })
      captureMutation(owner, 'group_updated')
    },
    publicChange,
  ),
  leave_group: write(
    'Leave a group',
    'Removes the signed-in player’s own group membership. Confirm the group before calling.',
    forms.tokenSchema,
    async (owner, { token }) => {
      await app().service.groupService.leaveGroup(token, owner)
      captureMutation(owner, 'group_left')
    },
    publicChange,
  ),
  moderate_group_member: write(
    'Approve or decline a group request',
    'Anyone in a group accepts or declines a membership request. Use the pending member’s id from get_my_group.',
    forms.moderateGroupMemberSchema,
    async (owner, { token, userId, accept }) => {
      const result = await app().service.groupService.moderateGroupMember(token, owner, userId, accept)
      captureMutation(owner, 'group_member_moderated', { result })
      return { result }
    },
    publicChange,
  ),
  remove_group_member: write(
    'Remove a group member',
    'The player who made a group removes a named member from it. This also removes their entry from hidden-list games still sealing.',
    forms.groupMemberSchema,
    async (owner, { token, userId }) => {
      await app().service.groupService.removeGroupMember(token, owner, userId)
      captureMutation(owner, 'group_member_removed')
    },
    publicChange,
  ),
  get_league_fixtures: read(
    'Read a round’s fixtures',
    'Lists the pairings, fixture keys and results in one round of a group’s round robin. The first open round is the default. Only organizers can read a draft draw.',
    forms.tokenSchema.extend({ round: forms.groupLeagueDeadlineSchema.shape.round.optional() }),
    async (owner, { token, round }) => {
      const league = await app().service.groupResultsService.groupLeague(token, owner)
      if (!league || (!league.published && !league.organizer)) throw new Response('No fixtures are available.', { status: 404 })
      const selectedRound =
        round ?? league.fixtures.find(({ status }) => leagueFixtureUnfinished(status))?.round ?? league.fixtures[0]?.round ?? null
      const names = new Map(league.players.map(({ userId, name }) => [userId, name]))
      return {
        round: selectedRound,
        published: league.published,
        rounds: [...new Set(league.fixtures.map((fixture) => fixture.round))],
        fixtures: league.fixtures
          .filter((fixture) => fixture.round === selectedRound)
          .map(({ key, table, aId, bId, status, battle, lists }) => ({
            key,
            table,
            status,
            // Which of their lists each player of a list elimination game brought, in the same order, once both have chosen.
            ...(lists ? { lists } : {}),
            players: [aId, bId].map((id) => (id === null ? null : { id, name: names.get(id) ?? null })),
            battle: battle && { url: battlePath(battle.token), status: battle.status, scores: battle.scores },
          })),
      }
    },
  ),
  draw_league: write(
    'Start a round robin draft',
    'A group organizer starts a round robin draft. Read the draft fixtures with get_my_group before publishing.',
    forms.tokenSchema,
    async (owner, { token }) => {
      await app().service.groupService.drawLeague(token, owner)
      captureMutation(owner, 'group_league_drawn')
    },
    publicAdd,
  ),
  start_sealed_league: write(
    'Start a round robin or last list standing with sealed lists',
    'A group organizer starts a game in which players seal rosters before the draw is published: a round robin, or with elimination, last list standing, where each player seals several lists, picks one each round, and loses for good any list that loses; the last player with a list wins.',
    forms.startSealedGroupLeagueSchema,
    async (owner, { token, ...rule }) => {
      await app().service.sealedEventService.startSealedLeague(owner, { groupToken: token, ...rule })
      captureMutation(owner, 'group_league_drawn', {
        sealed_lists: true,
        roster_limit: rule.rosterLimit,
        lists_each: rule.elimination?.listsEach ?? 1,
      })
    },
    publicAdd,
  ),
  start_league_round: write(
    'Start the next round of last list standing',
    'Someone in the group pairs the next round once every game of the last one is finished.',
    forms.startGroupLeagueRoundSchema,
    async (owner, { token, round }) => {
      await app().service.groupService.startLeagueRound(token, owner, round)
      captureMutation(owner, 'group_league_round_started', { round })
    },
    publicAdd,
  ),
  pick_league_list: write(
    'Choose a list for last list standing',
    'Chooses which of the player’s remaining lists plays their game, by its number from get_my_group. It stays secret until both players have chosen, then neither can change. Someone in the group who isn’t in that game may name a player who can’t choose.',
    forms.pickGroupLeagueListSchema,
    async (owner, { token, userId, ...pick }) => {
      const result = await app().service.groupService.pickLeagueList(token, owner, { ...pick, userId: userId ?? owner })
      captureMutation(owner, 'group_league_list_picked', { for_another: userId !== undefined && userId !== owner })
      return result
    },
    publicChange,
  ),
  publish_league: write(
    'Publish a round robin’s fixtures',
    'A group organizer publishes the reviewed draw. Use the seed and ordered playerIds from get_my_group. Confirm the fixtures before publishing.',
    forms.publishGroupLeagueSchema,
    publishGroupLeague,
    publicChange,
  ),
  set_league_deadline: write(
    'Set a round deadline',
    'A group organizer sets the deadline for one round of the group’s round robin. Give milliseconds since the Unix epoch, or null to clear it.',
    forms.groupLeagueDeadlineSchema,
    async (owner, { token, round, deadline }) => {
      await app().service.groupService.setLeagueDeadline(token, owner, round, deadline)
      captureMutation(owner, 'group_league_deadline_set', { round, cleared: deadline === null })
    },
    publicChange,
  ),
  set_league_clock: write(
    'Set the round robin chess clock',
    'A group organizer sets the chess-clock minutes for round robin games that have not started, or null to clear the limit.',
    forms.groupLeagueClockSchema,
    async (owner, { token, minutes }) => {
      await app().service.groupService.setLeagueClock(token, owner, minutes)
      captureMutation(owner, 'group_league_clock_set', { minutes })
    },
    publicChange,
  ),
  leave_league: write(
    'Withdraw from a round robin',
    'Withdraws the signed-in player from the group’s current round robin. Confirm before withdrawing.',
    forms.tokenSchema,
    async (owner, { token }) => {
      await app().service.groupService.leaveLeague(token, owner)
      captureMutation(owner, 'group_league_left')
    },
    publicChange,
  ),
  report_league_result: write(
    'Report a fixture’s result',
    'A group organizer records a score for a game played outside Praetorium. Use the fixture key and scores in the exact seat order shown by get_league_fixtures. Confirm both player names and final scores.',
    forms.reportFixtureResultSchema,
    async (owner, { token, fixture, vp, missionPackId }) => {
      await app().service.reportFixtureResult(token, fixture, vp, missionPackId, owner)
      captureMutation(owner, 'group_league_result_reported', {})
    },
    publicChange,
    async (owner, input) => {
      const { token, fixture, vp } = forms.reportFixtureResultSchema.parse(input)
      const league = await app().service.groupResultsService.groupLeague(token, owner)
      const table = league?.fixtures.find(({ key }) => key === fixture)
      if (!league?.organizer || !table?.bId) throw new Response('Fixture not found or you do not organize it.', { status: 404 })
      const name = (id: string) => league.players.find((player) => player.userId === id)?.name ?? id
      return `Report ${name(table.aId)} ${vp[0]}–${vp[1]} ${name(table.bId)} in round ${table.round}.`
    },
  ),
  create_hidden_list_game: write(
    'Create a hidden-list game',
    'A group organizer starts a game where players seal their lists before the reveal. Use the group’s token and confirm the format and points.',
    forms.createHiddenListGameSchema,
    async (owner, data) => {
      const { token } = await app().service.sealedEventService.createHiddenListGame(owner, data)
      captureMutation(owner, 'hidden_list_game_created', { format: data.format, roster_limit: data.rosterLimit })
      return { token, url: hiddenListGamePath(data.groupToken, token) }
    },
    publicAdd,
  ),
  update_event: write(
    'Update a hidden-list game',
    'A group organizer changes a hidden-list game’s format, points, schedule or chess clock. Read get_my_event first.',
    forms.updateSealedEventSchema,
    (owner, data) => productActions.updateSealedEvent(owner, data),
    publicChange,
  ),
  choose_hidden_list_side: write(
    'Choose a side in a hidden-list game',
    'Chooses the signed-in player’s seat in a hidden-list game before the reveal. Null steps out of the game.',
    forms.chooseSealedEventSideSchema,
    (owner, data) => productActions.chooseSealedEventSide(owner, data),
    publicChange,
  ),
  set_event_team_disposition: write(
    'Set a sealed team’s Force Disposition',
    'Chooses a Force Disposition the allied sealed lists offer before reveal. Use the Force Disposition id from the rules reference.',
    forms.setSealedEventTeamDispositionSchema,
    (owner, data) => productActions.setSealedEventTeamDisposition(owner, data),
    publicChange,
  ),
  set_event_team_warlord: write(
    'Choose which allied Warlord leads',
    'Sets whose Warlord leads a side made from allied sealed lists. Use a teammate’s entrant id from get_my_event.',
    forms.setSealedEventTeamWarlordSchema,
    (owner, data) => productActions.setSealedEventTeamWarlord(owner, data),
    publicChange,
  ),
  unseal_event_roster: write(
    'Unseal an entrant’s roster',
    'Clears the named entrant’s sealed roster so they can seal again, where their role and the event state allow it. Confirm before calling.',
    forms.sealedEventRosterSchema,
    (owner, data) => productActions.unsealSealedEventRoster(owner, data),
    publicChange,
    async (owner, input) => {
      const data = forms.sealedEventRosterSchema.parse(input)
      const event = await eventForApproval(owner, data)
      return `Unseal ${entrantName(event, data.userId)}’s roster in this hidden-list game.`
    },
  ),
  reveal_event_rosters: write(
    'Reveal sealed rosters',
    'Irreversibly reveals sealed rosters in a hidden-list game, where the signed-in player has permission. Ask for explicit confirmation to reveal now.',
    forms.sealedEventSchema,
    (owner, data) => productActions.revealSealedEvent(owner, data),
    publicChange,
    async (owner, input) => {
      await eventForApproval(owner, forms.sealedEventSchema.parse(input))
      return 'Reveal all sealed rosters for this hidden-list game. This cannot be undone.'
    },
  ),
  get_event_roster: read(
    'Read an entrant’s sealed roster',
    'Reads a sealed roster the signed-in player may see, by event token and entrant id from get_my_event. The site applies its rules for access before and after reveal.',
    forms.sealedEventRosterSchema,
    async (owner, { token, eventToken, userId }) => {
      const roster = await app().service.sealedEventService.sealedEventRoster(token, userId, eventToken, owner)
      if (!roster) throw new Response('This sealed roster is unavailable to you.', { status: 404 })
      return { roster }
    },
  ),
}

const accountTools = new Map(Object.entries(tools))
export const additionalAccountScopes = Object.fromEntries([...accountTools].map(([name, tool]) => [name, tool.scope]))

export function registerAdditionalAccountTools(server: AgentTools, userId: string | null) {
  for (const [name, tool] of accountTools) tool.register(server, name, userId)
}

export function additionalAccountApproval(name: string, owner: string, input: Record<string, unknown>) {
  return accountTools.get(name)?.approval(owner, input)
}
