import { z } from 'zod'
import * as forms from '../contracts/schemas'
import { read, write } from './accountToolDefinition'
import { app } from './app'
import { rosterActions } from './rosterActions'
import { rosterHistory, rosterVersionForAgent } from './rosterHistory'
import { reusableRoster } from './rosterTools'
import { rosterVersionKey } from './rosterVersionKey'

// Worded as the History pane words them, so an agent tells the player what the pane shows.
const POINTS_UNAVAILABLE = 'points unavailable'
const COMPARISON_UNAVAILABLE = 'comparison unavailable'
const notFound = () => new Response('You have no saved version with this id. Use an id from list_roster_versions.', { status: 404 })

/** What the copy's approval pins, so it runs as the player approved it. */
const copyVersionSchema = forms.copyRosterRevisionSchema.extend({
  name: forms.copyRosterRevisionSchema.shape.name.describe('The new roster’s name; omit for “Copy of” the list’s name.'),
  visibility: forms.rosterVisibilitySchema.shape.visibility
    .optional()
    .describe('Who can open the copy; omit for the player’s default visibility.'),
  versionKey: z
    .string()
    .max(100)
    .optional()
    .describe('Leave it out: approving the copy sets it, so a version that changes before the copy is made is refused.'),
})

async function versionSummary(owner: string, id: string) {
  const found = await app().service.rosterService.rosterRevision(owner, id)
  if (!found) throw notFound()
  return found
}

export const rosterVersionAccountTools = {
  list_roster_versions: read(
    'List versions of my roster',
    `Lists the versions of one of the signed-in player's own saved rosters, newest first, by an id from list_my_rosters. Each editing session is one version: id, the name the player gave it or null, startedAt and endedAt in milliseconds since the Unix epoch, points ("${POINTS_UNAVAILABLE}" when its rules no longer serve), and changes: what it changed from the version before it, null for the oldest kept. The first entry is the current version; an id of null there means it can't be named or restored. Pass olderBefore as before to read the next page. Only the player can read a list's history.`,
    forms.rosterRevisionsSchema.extend({
      before: forms.rosterRevisionsSchema.shape.before.describe('olderBefore from the previous page; omit for the newest versions.'),
    }),
    async (owner, { id, before }) => {
      const history = await rosterHistory(owner, id, before)
      if (!history) throw new Response('You have no saved roster with this id. Use an id from list_my_rosters.', { status: 404 })
      return {
        rosterId: id,
        updatedAt: history.updatedAt,
        locked: history.locked,
        versions: history.versions.map(({ id: versionId, name, startedAt, endedAt, current, points, budget, differences }) => ({
          id: versionId,
          name,
          startedAt,
          endedAt,
          current,
          points: points ?? POINTS_UNAVAILABLE,
          budget,
          changes: differences,
        })),
        olderBefore: history.olderBefore,
      }
    },
  ),
  get_roster_version: read(
    'Read a version of my roster',
    `Returns one version of the signed-in player's own roster, by an id from list_roster_versions: roster holds its choices in the shape save_roster takes, points its total, and changesSince what the list as it is now changed since this version. Points read "${POINTS_UNAVAILABLE}" and changesSince "${COMPARISON_UNAVAILABLE}" when the current army data can't build the version as it was saved.`,
    forms.rosterRevisionSchema,
    async (owner, { id }) => {
      const version = await rosterVersionForAgent(owner, id)
      if (!version) throw notFound()
      const { revision, rosterId } = version.found
      return {
        id: revision.id,
        rosterId,
        name: revision.name,
        startedAt: revision.startedAt,
        endedAt: revision.endedAt,
        points: version.points ?? POINTS_UNAVAILABLE,
        budget: version.budget,
        changesSince: version.changesSince ?? COMPARISON_UNAVAILABLE,
        roster: reusableRoster(version.list),
      }
    },
  ),
  restore_roster_version: write(
    'Restore a version of my roster',
    'Puts one of the signed-in player’s rosters back to a version from list_roster_versions. The list as it is now stays in its history, so the player can come back to it. Its sharing, visibility, lock and loans stay as they are. Send the updatedAt list_roster_versions returned: the restore is refused, and nothing changed, when the list has changed since. A locked list cannot be restored. Confirm the version with the player first.',
    forms.restoreRosterRevisionSchema.extend({
      expectedUpdatedAt: forms.restoreRosterRevisionSchema.shape.expectedUpdatedAt.describe(
        'updatedAt from list_roster_versions, or from an earlier save_roster.',
      ),
    }),
    async (owner, data) => {
      const restored = await rosterActions.restoreRevision(owner, data, 'agent')
      return { ...restored, url: `/rosters/${encodeURIComponent(restored.id)}` }
    },
    { destructive: true, public: true, scope: 'mcp:write' },
    async (owner, input) => {
      const { revision, rosterName } = await versionSummary(owner, forms.rosterRevisionSchema.parse(input).id)
      return `Restore “${rosterName}” to ${revision.name ? `the version “${revision.name}”` : 'an earlier version'}. The list as it is now stays in its history.`
    },
  ),
  copy_roster_version: write(
    'Make a roster from a version',
    'Saves a version from list_roster_versions as a roster of its own, leaving the original list and its history alone. Without visibility the copy takes the player’s default visibility, which is public unless they changed it: tell the player when it is public, and offer set_roster_visibility.',
    copyVersionSchema,
    async (owner, data) => {
      const copied = await rosterActions.copyRevision(owner, data, 'agent')
      return { ...copied, url: `/rosters/${encodeURIComponent(copied.id)}` }
    },
    { destructive: false, public: true, scope: 'mcp:write' },
    // The approval pins the visibility it shows and what the version holds now: the default can change before the player
    // approves, and so can a version whose edit session is still open.
    async (owner, input) => {
      const { id, name, visibility } = copyVersionSchema.parse(input)
      const { rosterName, revision } = await versionSummary(owner, id)
      const shown = visibility ?? (await app().repository.playerDefaults(owner)).rosterVisibility
      return {
        summary: `Save a version of “${rosterName}” as ${name ? `“${name}”` : 'a roster of its own'}. Visibility: ${shown}.`,
        input: { ...input, visibility: shown, versionKey: rosterVersionKey(revision.content) },
      }
    },
  ),
}
