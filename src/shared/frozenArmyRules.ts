import type { Stratagem } from '../core/battle'
import { catalogueEditionId, editionCatalogueId } from '../core/catalogueEdition'
import { commandSchema, type FrozenArmyRules, rosterSnapshotOrNull } from '../core/commands'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { historyList } from '../core/historyIds'
import { currentCatalogueFamilyId } from '../core/retiredCatalogueIds'
import type { RosterPick } from '../core/roster'
import type { selectedBattleDetachmentData } from './battleDetachmentData'
import type { factionsFor } from './factionReferences'

type Faction = ReturnType<typeof factionsFor>['factions'][number]
type FrozenStratagem = FrozenArmyRules['stratagems'][number]

/** An army's rules as its battle keeps them once their rules version retires: no card's words, only what names it. */
export function frozenArmyRules(faction: Faction, selected: ReturnType<typeof selectedBattleDetachmentData>): FrozenArmyRules {
  const written = new Map(selected.written.map((card) => [card.key, card]))
  const frozen = (stratagem: Stratagem, core: boolean): FrozenStratagem => {
    // A card VS Data publishes is written under its VS Data ID, which a battle may hold by an older one.
    const card = written.get(currentStratagemId(stratagem.key))
    return { ...stratagem, type: card?.type ?? null, core, ...(card ? { vsDataId: card.key } : {}) }
  }
  return {
    faction: {
      id: faction.id,
      slug: faction.slug,
      name: faction.name,
      displayName: faction.displayName,
      icon: faction.icon,
      edition: faction.edition,
      ...(faction.withoutDetachments ? { withoutDetachments: faction.withoutDetachments } : {}),
      ...(faction.battleSizes ? { battleSizes: [...faction.battleSizes] } : {}),
      ...(faction.rulesName ? { rulesName: faction.rulesName } : {}),
      ...(faction.isDefault !== undefined ? { isDefault: faction.isDefault } : {}),
      detachments: faction.detachments.map(({ id, slug, name, points, dispositions, exclusiveWith, vsDataId }) => ({
        id,
        slug,
        name,
        points,
        dispositions: [...dispositions],
        exclusiveWith: [...exclusiveWith],
        ...(vsDataId ? { vsDataId } : {}),
      })),
    },
    stratagems: [
      ...selected.stratagems.map((stratagem) => frozen(stratagem, false)),
      ...selected.core.map((stratagem) => frozen(stratagem, true)),
    ],
    // A Stratagem's words are its VS Data summary, which names no keyword rule here; a battle frozen earlier keeps its own.
    keywordRules: [],
    dataslate: selected.dataslate,
  }
}

/**
 * A frozen army's rules in the shape the catalogue answers them. A card the freeze found in VS Data is written by
 * that ID, which is where its summary is looked up; the rest show their name, cost and timing alone.
 */
export function frozenDetachmentRules(frozen: FrozenArmyRules) {
  const played = ({ type: _type, core: _core, vsDataId: _vsDataId, ...stratagem }: FrozenStratagem): Stratagem => stratagem
  return {
    dataslate: frozen.dataslate,
    stratagems: frozen.stratagems.filter((stratagem) => !stratagem.core).map(played),
    core: frozen.stratagems.filter((stratagem) => stratagem.core).map(played),
    written: frozen.stratagems.flatMap(({ vsDataId, type }) => (vsDataId ? [{ key: vsDataId, type }] : [])),
  }
}

/**
 * The rules version a new base replaced, retired at `until`, the base's release, and the catalogue `revisions` a server
 * recorded before then, each of which a server of that version or an earlier base priced.
 */
export type ReplacedRulesVersion = { edition: string; until: number; revisions: ReadonlySet<string> }

/**
 * By catalogue revision, the base whose server stamped it on the armies it fielded, which is what their plain book IDs
 * named: `null` for one from before rules versions were named. A pin's revision hashes the composition, so no two bases
 * share one.
 */
export type ServedRevisions = ReadonlyMap<string, string | null>

type ComposedEdition = { base?: boolean; edition: { id: string; status: string; releases: readonly { at: number; status: string }[] } }

/**
 * The rules version the composition's base replaced, retired as the base was first released, and the catalogue revisions
 * it was served on: every one an army (`attached`, each command's time and body) or a sealed list (`sealed`, each
 * submission time and stored snapshot) recorded before that release. No server of the new base produces one. The freeze
 * reads them only for a revision no pin places (`ServedRevisions`), as a live refresh would give.
 */
export function replacedRulesVersion(
  editions: readonly ComposedEdition[],
  attached: readonly { at: number; body: string }[],
  sealed: readonly { at: number; snapshot: string | null }[],
): ReplacedRulesVersion | undefined {
  const until = editions.find((entry) => entry.base)?.edition.releases.find(({ status }) => status === 'released')?.at
  const replaced = editions.find(({ edition }) => edition.status === 'retired' && edition.releases.at(-1)?.at === until)?.edition
  if (until === undefined || !replaced) return undefined
  const revisions = new Set<string>()
  for (const { at, body } of attached) {
    // An offline command keeps its device's time (`$sync`), so a clock set behind can date one before the release while
    // the server checked it against the new base's revision: only a command the server timed shows an old revision.
    const raw = at < until ? (JSON.parse(body) as object) : null
    const parsed = raw && !('$sync' in raw) ? commandSchema.safeParse(raw) : null
    if (parsed?.success && parsed.data.kind === 'attach-roster' && parsed.data.roster.built)
      revisions.add(parsed.data.roster.built.revision)
  }
  for (const { at, snapshot } of sealed) {
    const revision = at < until ? rosterSnapshotOrNull(snapshot)?.built?.revision : undefined
    if (revision) revisions.add(revision)
  }
  return { edition: replaced.id, until, revisions }
}

/**
 * How the freeze treats an army, read as its battle reads it: a plain book ID is dated by the catalogue revision it was
 * priced on and by the Detachments and picks it was built with. `retired` names the catalogue to freeze it from; `unknown`
 * is a rules version, or a revision, the freeze has no record of, which it refuses rather than mistakes for another.
 */
export function fieldedArmyVersion(
  built: { catalogueId: string; revision: string; detachmentIds?: readonly string[]; picks?: readonly RosterPick[] },
  editions: ReadonlyMap<string, 'retired' | 'served'>,
  replaced?: ReplacedRulesVersion,
  served: ServedRevisions = new Map(),
): { kind: 'retired'; catalogueId: string } | { kind: 'current' } | { kind: 'unknown' } {
  const { catalogueId } = historyList({
    catalogueId: built.catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    ...(built.picks ? { picks: built.picks } : {}),
  })
  const edition = catalogueEditionId(catalogueId)
  if (!edition) {
    if (!replaced) return { kind: 'current' }
    // A plain book ID names whichever version was the base when the army was priced, which its catalogue revision records
    // whenever it was fielded: by an old server during the deploy, or as a list sealed earlier. Never by the command's time,
    // which an offline device's clock sets. A revision no pin and no server-timed record places is refused, since a
    // wrong freeze lasts.
    const base = served.has(built.revision)
      ? served.get(built.revision)
      : replaced.revisions.has(built.revision)
        ? replaced.edition
        : undefined
    if (base === undefined) return { kind: 'unknown' }
    // A base the snapshot no longer holds came before the replaced version, which its armies have read as since. That
    // version's data holds every book, advertised or not, so the freeze reads it there.
    const version = base !== null && editions.has(base) ? base : replaced.edition
    return editions.get(version) === 'retired'
      ? { kind: 'retired', catalogueId: editionCatalogueId(version, catalogueId) }
      : { kind: 'current' }
  }
  const status = editions.get(edition)
  return status === 'retired' ? { kind: 'retired', catalogueId } : status === 'served' ? { kind: 'current' } : { kind: 'unknown' }
}

/** A frozen army's faction as a reader shows it: its Detachments name no reference page, which left with its rules version. */
export const frozenFaction = (frozen: FrozenArmyRules) => ({
  ...frozen.faction,
  detachments: frozen.faction.detachments.map((detachment) => ({ ...detachment, referenceRoute: null })),
})

/**
 * The book a frozen army's Detachment rules are read in: its book on the base rules version. The freeze keeps each
 * Detachment by its ID, slug and VS Data ID, never its rule cards, and the version it froze from leaves the snapshot.
 */
export const frozenRulesBook = (catalogueId: string) => currentCatalogueFamilyId(catalogueId)
