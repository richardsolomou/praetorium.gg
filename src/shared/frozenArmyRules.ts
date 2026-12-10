import type { Stratagem } from '../core/battle'
import { catalogueEditionId, editionCatalogueId, editionFamilyId } from '../core/catalogueEdition'
import { commandSchema, type FrozenArmyRules, rosterSnapshotOrNull } from '../core/commands'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { historyList } from '../core/historyIds'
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
    keywordRules: selected.keywordRules.map(({ name }) => ({ name })),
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
 * The rules version a new base replaced, which a plain book ID meant before `until`, the base's release, and on any of
 * the catalogue `revisions` it was served on, however late the army was fielded.
 */
export type ReplacedRulesVersion = { edition: string; until: number; revisions: ReadonlySet<string> }

type ComposedEdition = { base?: boolean; edition: { id: string; status: string; releases: readonly { at: number; status: string }[] } }

/**
 * The rules version the composition's base replaced, retired as the base was first released, and the catalogue revisions
 * it was served on: every one an army (`attached`, each command's time and body) or a sealed list (`sealed`, each
 * submission time and stored snapshot) recorded before that release. No server of the new base produces one, while an old
 * server still running through the deploy, and a list sealed then and fielded later, record one of them.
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
 * How the freeze treats an army, read as its battle reads it: a plain book ID is dated by when the battle took it and by
 * the Detachments and picks it was built with. `retired` names the catalogue to freeze it from; `unknown` is a rules
 * version the snapshot has no record of, which the freeze refuses rather than mistakes for the current one.
 */
export function fieldedArmyVersion(
  built: { catalogueId: string; revision: string; detachmentIds?: readonly string[]; picks?: readonly RosterPick[] },
  fieldedAt: number | undefined,
  editions: ReadonlyMap<string, 'retired' | 'served'>,
  replaced?: ReplacedRulesVersion,
): { kind: 'retired'; catalogueId: string } | { kind: 'current' } | { kind: 'unknown' } {
  const read = historyList({
    catalogueId: built.catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    ...(built.picks ? { picks: built.picks } : {}),
  }).catalogueId
  // A freeze run after the code folds a version still runs on a snapshot that retires it: the army stays on its own version.
  const own = catalogueEditionId(built.catalogueId)
  const catalogueId =
    own && editions.get(own) === 'retired' && !catalogueEditionId(read) ? editionCatalogueId(own, editionFamilyId(read)) : read
  const edition = catalogueEditionId(catalogueId)
  // A plain book ID names whichever version was the base then, so an army fielded before the base changed played the
  // version it replaced, as does one priced on that version's catalogue later, by an old server during the deploy or as a
  // list sealed before it. That version's data holds every book, advertised or not, so the freeze reads it there.
  if (
    !edition &&
    replaced &&
    editions.get(replaced.edition) === 'retired' &&
    ((fieldedAt !== undefined && fieldedAt < replaced.until) || replaced.revisions.has(built.revision))
  )
    return { kind: 'retired', catalogueId: editionCatalogueId(replaced.edition, catalogueId) }
  if (!edition) return { kind: 'current' }
  const status = editions.get(edition)
  return status === 'retired' ? { kind: 'retired', catalogueId } : status === 'served' ? { kind: 'current' } : { kind: 'unknown' }
}

/** A frozen army's faction as a reader shows it: its Detachments name no reference page, which left with its rules version. */
export const frozenFaction = (frozen: FrozenArmyRules) => ({
  ...frozen.faction,
  detachments: frozen.faction.detachments.map((detachment) => ({ ...detachment, referenceRoute: null })),
})
