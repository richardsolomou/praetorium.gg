import { isPatrolList } from '../core/combatPatrol'
import { rulesVersionLabel } from '../core/catalogueEdition'
import { LISTFORGE_SIMPLE_LOADOUT_NOTICE } from '../core/listForge'
import { encodeRosterExchange, ROSTER_EXCHANGE_MAX_CODE_LENGTH } from '../core/rosterExchange'
import { importRosterSchema } from '../contracts/schemas'
import { agentRosterSchema } from './rosterSources'
import { calculateRosterTotals } from '../shared/pricing'
import { savedRosterPriceInput } from '../shared/rosterPriceInput'
import { pricedRosterExport } from '../shared/rosterExport'
import { READ_ONLY_TOOL, refusalsAsErrors, structured, toolError, type AgentTools } from './agentTools'
import { app } from './app'
import { importedRosterDraft, importRosterInput } from './rosterImport'

type Imported = Awaited<ReturnType<typeof importRosterInput>>['result']

async function importReview(imported: Imported) {
  const faction = imported.catalogueId ? await app().factionFor(imported.catalogueId) : null
  return {
    format: imported.format,
    faction: imported.catalogueName?.split(' - ').at(-1) ?? null,
    rulesVersion: faction ? rulesVersionLabel(faction) : null,
    // An exchange code's entries kept only to be replaced are kept, not matched.
    matchedEntries: imported.units.length - ('toReplace' in imported ? imported.toReplace : 0),
    sourceEntries: imported.sourceUnitCount,
    reportedPoints: imported.reportedPoints,
    currentPoints: imported.currentPoints,
    battleSizeStated: isPatrolList(imported) || ('limit' in imported && Boolean(imported.limit)),
    notImported: imported.unknown,
    builtByDatasheet: imported.unplaced,
    ...(imported.format === 'listforge-simple' ? { loadoutNote: LISTFORGE_SIMPLE_LOADOUT_NOTICE } : {}),
    olderData: 'olderData' in imported ? (imported.olderData ?? null) : null,
    olderPoints: 'olderPoints' in imported ? (imported.olderPoints ?? null) : null,
  }
}

export function registerRosterFileTools(server: AgentTools) {
  server.registerTool(
    'import_roster',
    {
      title: 'Import an army list',
      description:
        "Reads a pasted army list into a roster draft without saving it or needing an account, as the site's import does. Takes the whole text export from the official Warhammer 40,000 app, New Recruit, BattleBase, ListForge, Warscribe, WTC layouts, Mini Headquarters or Praetorium, or a Praetorium exchange code (PR1./PR2.). draft is the list in the shape check_roster and save_roster take, or null when no faction matched. review is what the importing player sees: matchedEntries of sourceEntries, the points the text reported against currentPoints at the selected rules version, notImported (units, detachments or lines left out, each with why) and builtByDatasheet (units that imported but keep their datasheet defaults for the choices named, each with why). Tell the player about every row in both and relay loadoutNote when present before relying on the draft. When battleSizeStated is false the draft uses 2000 points; ask the player. Anything the import had to assume, such as a unit's god, is named in builtByDatasheet; nothing is substituted silently.",
      inputSchema: { file: importRosterSchema.shape.file.describe('The complete export text, or an exchange code.') },
      annotations: READ_ONLY_TOOL,
    },
    ({ file }) =>
      refusalsAsErrors(async () => {
        const { result } = await importRosterInput(file)
        const draft = importedRosterDraft(result)
        const review = await importReview(result)
        return structured(
          { draft, review },
          {
            matched: draft !== null,
            source_entries: review.sourceEntries,
            matched_entries: review.matchedEntries,
            not_imported: review.notImported.length,
            built_by_datasheet: review.builtByDatasheet.length,
          },
        )
      }),
  )
  server.registerTool(
    'export_roster',
    {
      title: 'Export a roster as text',
      description:
        "Writes a roster as the site's readable text export, without saving it or needing an account: each unit's models and what they carry, the wargear the unit holds, which unit each one joins, where each starts when the roster's startingPlanShown is true, allied units by their book, Enhancements, upgrades, allegiances, the Warlord and nicknames, beside the list's battle size, Detachments and Force Disposition. It names no rules version, so an import reads it on the current rules. It leaves out notes, preparation, waived rules, optional rules other than a borrowed Force Disposition, and legality errors. import_roster and the site's import read the text back. Takes the shape save_roster takes, such as import_roster's draft or get_my_roster's roster. text is the export; code is a Praetorium exchange code that carries the exact list into Praetorium, or null when the list is too large for one. omittedUnitCount counts entries the current army data no longer prices, which the text leaves out. omittedSelectionCount counts the saved detachments and options of printed units that the current army data no longer offers, which the text also leaves out. An empty name exports the title Praetorium generates from the army. Fails while the army data is unavailable.",
      inputSchema: {
        roster: agentRosterSchema.describe('A complete roster in the shape save_roster takes.'),
      },
      annotations: READ_ONLY_TOOL,
    },
    ({ roster }) =>
      refusalsAsErrors(async () => {
        const instance = app()
        const [faction, loaded, rules] = await Promise.all([
          instance.factionFor(roster.catalogueId),
          instance.catalogueFor(roster.catalogueId),
          instance.rulesFor(roster.catalogueId),
        ])
        if (!faction)
          return toolError('validation', 'No army uses this catalogueId. Take it from import_roster, get_my_roster or list_units.')
        const input = savedRosterPriceInput(roster)
        // An empty name is the title Praetorium generates from the army, as saving it gives.
        const name = roster.name || calculateRosterTotals(input, loaded ?? null, rules)?.label
        const data = { ...input, name: name ?? '', pointsBudget: roster.pointsBudget, startingPlanShown: roster.startingPlanShown === true }
        const exported = loaded && pricedRosterExport(data, loaded, rules)
        if (!exported || !name) return toolError('unavailable', 'Praetorium army data for this roster is not available just now.')
        const code = await encodeRosterExchange({ ...roster, points: exported.points }).catch(() => null)
        return structured({ ...exported.file, code: code && code.length <= ROSTER_EXCHANGE_MAX_CODE_LENGTH ? code : null })
      }),
  )
}
