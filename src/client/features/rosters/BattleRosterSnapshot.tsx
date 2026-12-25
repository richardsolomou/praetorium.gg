import { useQuery } from '@tanstack/react-query'
import { builtDetachments, pointsSpent, type Roster, type BuiltRoster } from '../../../core/battle'
import type { SimulatorRosterSource } from '../../../contracts/simulatorState'
import { frozenFaction } from '../../../shared/frozenArmyRules'
import { historyList } from '../../../core/historyIds'
import { combatPatrolQuery, factionQuery } from '../../queries'
import { rosterWaivers } from '../../components/FormatWaivers'
import { useBattleSizes } from '../../components/battleSizes'
import { ListBuilder, type FrozenRoster } from './ListBuilder'
import { NO_PREP } from './rosterDraft'
import { ChosenEnhancement, frozenForce, PatrolForce } from './PatrolForce'
import { isPatrolList, patrolIdOf } from '../../../core/combatPatrol'
import { RosterBody, RosterHeader, RosterShell, RosterUnits } from './RosterPresentation'
import { usePatrolRulesRead } from './usePatrolRulesRead'
import { usePrintWhenReady } from './usePrintWhenReady'

/**
 * A list as a battle or a sealed event reveal holds it.
 *
 * The roster screen is one screen: the list is read through the builder in its
 * read-only state with the units and total it was fielded with, whatever its saved
 * roster or the catalogue say now, an army whose rules version retired included. Only a list with nothing but its text left —
 * pasted, on a log written before selections were recorded — is drawn here, because
 * there is no roster to draw.
 */
export function BattleRosterSnapshot({
  roster,
  print,
  simulatorSource,
}: {
  roster: Roster
  print?: boolean
  simulatorSource?: SimulatorRosterSource
}) {
  const built = roster.built
  const frozen = roster.frozenRules
  const factionResult = useQuery({ ...factionQuery(built?.catalogueId ?? ''), enabled: Boolean(built) && !frozen })
  const patrolResult = useQuery(combatPatrolQuery(built?.catalogueId ?? '', frozen ? null : patrolIdOf(built)))
  const servedSizes = useBattleSizes(built?.catalogueId)
  const battleSizes = frozen?.faction.battleSizes ?? servedSizes
  // A list fielded on plain book IDs while its rules version was the default stores no edition; its freeze still names it.
  const edition = built?.edition ?? frozen?.faction.edition ?? null
  const retiredFaction = frozen ? { ...frozenFaction(frozen), edition } : undefined
  const faction = retiredFaction ?? factionResult.data
  const reading = rosterReading(roster)
  const patrol = patrolResult.data
  const rulesRead = usePatrolRulesRead(built?.catalogueId ?? '', patrol)
  // A patrol prints with its datasheets and rules, so once every read answered.
  const patrolReady = isPatrolList(built) && !factionResult.isLoading && !patrolResult.isLoading && rulesRead
  usePrintWhenReady(Boolean(print) && (reading.kind === 'text' || patrolReady))

  if (built && isPatrolList(built))
    return (
      <main className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden">
        <RosterShell>
          <RosterHeader
            name={roster.name}
            faction={faction}
            factionLinked={!frozen}
            edition={edition}
            factionLoading={factionResult.isLoading}
            limit={built.limit}
            unitCount={built.units.length}
            modelCount={built.units.reduce((total, unit) => total + unit.models, 0)}
            detachments={detachments(built)}
          />
          <PatrolForce
            catalogueId={built.catalogueId}
            units={frozenForce(built.units, patrol)}
            patrol={patrol}
            enhancement={
              <ChosenEnhancement
                catalogueId={built.catalogueId}
                name={built.patrolEnhancement}
                // The battle keeps only the name, which finds what the Enhancement does in the patrol as it is now.
                rule={patrol?.enhancements.find(({ name }) => name === built.patrolEnhancement)?.rule}
              />
            }
          />
        </RosterShell>
      </main>
    )
  if (built && reading.kind === 'roster') {
    // The log keeps the IDs the list was fielded with; the builder prices and opens its units on the IDs served today, as
    // every reader of history does, so a pick a fold or the retired-ID map moved opens its datasheet.
    const served = historyList({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks: built.picks ?? [] })
    return (
      <main className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden">
        <ListBuilder
          key={roster.id ?? ''}
          prep={NO_PREP}
          initial={{
            id: roster.id ?? '',
            name: roster.name,
            catalogueId: served.catalogueId,
            detachmentIds: [...served.detachmentIds],
            disposition: built.disposition,
            limit: built.limit,
            pointsBudget: built.pointsBudget ?? null,
            picks: [...served.picks],
            waivedRules: built.waivedRules ?? [],
            visibility: 'private',
            source: 'editable',
          }}
          initialFaction={factionResult.data}
          snapshotEdition={edition}
          editable={false}
          resolvePersistedRoster={false}
          fielded
          simulatorSource={simulatorSource}
          print={print}
          frozen={reading.frozen}
          retiredFaction={retiredFaction}
        />
      </main>
    )
  }

  return (
    <main className="flex h-full w-full flex-col">
      <RosterShell>
        <RosterHeader
          name={roster.name}
          faction={faction}
          factionLinked={!frozen}
          edition={edition}
          factionLoading={Boolean(built) && factionResult.isLoading}
          points={built ? pointsSpent(built) : undefined}
          limit={built?.limit}
          pointsBudget={built?.pointsBudget}
          detachments={detachments(built)}
          disposition={built?.disposition}
          dispositions={built?.dispositions}
          waivers={rosterWaivers(built, battleSizes)}
        />
        <RosterBody>
          <RosterUnits>
            <pre className="my-3 overflow-auto whitespace-pre-wrap part p-3 font-rules text-sm select-text">{roster.text}</pre>
          </RosterUnits>
        </RosterBody>
      </RosterShell>
    </main>
  )
}

type Built = BuiltRoster

/**
 * Which of the two readings a fielded list gets.
 *
 * A list is read with the units and total it was fielded with, as long as those
 * units say what shelf they sit on — a log written before that, or a list that was
 * only ever pasted, has nothing to draw but its text.
 */
export function rosterReading(roster: Roster): { kind: 'text' } | { kind: 'roster'; frozen: FrozenRoster } {
  const built = roster.built
  // An army frozen on a retired rules version still draws: the cards, the total and the Detachments are the battle's own.
  if (!built) return { kind: 'text' }
  if (!built.units.some((unit) => unit.group !== undefined)) return { kind: 'text' }
  return {
    kind: 'roster',
    frozen: {
      units: built.units,
      points: pointsSpent(built),
      detachments: detachments(built),
      ...(roster.fieldedAt === undefined ? {} : { fieldedAt: roster.fieldedAt }),
    },
  }
}

const detachments = (built: Built | undefined) =>
  builtDetachments(built).map((detachment, index) => ({
    ...detachment,
    id: built?.detachmentIds?.[index],
  }))
