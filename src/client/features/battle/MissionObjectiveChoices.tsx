import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { BattleView } from '../../../core/battleView'
import { withMember } from '../../../core/collections'
import type { MarkerPlacementKind, MissionObjectiveRef, MissionSelection } from '../../../core/missionSelections'
import { deploymentFor } from '../../battleSummary'
import { deploymentsQuery, terrainReferencesQuery } from '../../queries'
import { battlefieldObjectives, objectiveNames, pointInPolygon } from '../reference/missions/terrainGeometry'
import { battleMatchupIds, battlefieldLayout, savedMatchupIds } from './battlefieldLayout'
import { MARKER_PLACEMENT_COPY } from './markerPlacementCopy'
import {
  ChoiceButton,
  MissionChoiceDialog,
  type MissionChoiceProps,
  missionUnitOptions,
  MissionUnitSelect,
  tableNamed,
  TableNameInput,
} from './MissionChoiceDialog'
import { missionUnitChoice } from './missionUnitChoice'

const OBJECTIVE_NAME = 'Objective name at the table'
const NAMED_MAX = 20

/** The battlefield's objectives as the choosing player names them, none until a battlefield is chosen and read. */
export function useChoiceBattlefield(view: BattleView, playerId: string) {
  const query = terrainReferencesQuery(savedMatchupIds(view.settings.terrainLayoutId, battleMatchupIds(view)))
  const terrain = useQuery({ ...query, enabled: Boolean(view.settings.terrainLayoutId) && query.enabled })
  const deployments = useQuery(deploymentsQuery())
  const deployment = deploymentFor(view.deploymentId, deployments.data)
  const layout = battlefieldLayout(view.settings.terrainLayoutId, deployment, terrain.data?.layouts)
  const markers =
    !deployment || (view.settings.terrainLayoutId && !layout) ? [] : battlefieldObjectives(layout?.geometry ?? null, deployment.objectives)
  const zones = deployment?.zones ?? []
  const chooser = view.players.find((player) => player.id === playerId)
  const attacker = view.players.find((player) => player.id === view.attackerId)
  const defender = attacker && view.players.find((player) => player.side !== attacker.side)
  const role = !attacker || chooser?.side === attacker.side ? 'attacker' : 'defender'
  const names = objectiveNames(
    zones,
    markers.map(({ position, central }) => ({ ...position, central })),
    role,
    (owner) => (owner === 'attacker' ? (attacker?.name ?? 'Attacker') : (defender?.name ?? 'Defender')),
  )
  const objectives: MissionObjectiveRef[] = markers.map((marker, index) => ({ key: marker.key, name: names[index]! }))
  const zonesOver = (index: number) => zones.filter((zone) => pointInPolygon(markers[index]!.position, zone.points))
  return {
    finding: deployments.isLoading || (Boolean(view.settings.terrainLayoutId) && terrain.isLoading),
    objectives,
    outsideZones: objectives.filter((_, index) => !zonesOver(index).length),
    ownHome: new Set(
      attacker && chooser
        ? objectives.flatMap(({ key }, index) => (zonesOver(index).some((zone) => zone.player === role) ? [key] : []))
        : [],
    ),
    /** The central objectives, or null where the layout doesn't say which are. */
    central:
      markers.length && markers.every((marker) => marker.central !== undefined)
        ? objectives.filter((_, index) => markers[index]!.central === true)
        : null,
    // A battlefield chosen without a Defender has zones but no owner, so nothing is left out as a home
    // objective; while the reference loads the player can name objectives by hand, so the note stays until a
    // loaded deployment shows no zones.
    homeZoneUnknown: Boolean(!attacker && view.deploymentId && (!deployment || zones.length)),
  }
}

type Props = MissionChoiceProps & { battlefield: ReturnType<typeof useChoiceBattlefield> }

const homeNote = <p className="text-xs text-dim">Defender wasn’t recorded, so home zones aren’t excluded — skip your own home objective.</p>

export function TemptingTargetChoice({ battlefield, ...props }: Props) {
  const { objectives, outsideZones } = battlefield
  const [picked, setPicked] = useState('')
  const [name, setName] = useState('')
  const objective = objectives.length ? objectives.find((candidate) => candidate.key === picked) : tableNamed(name)
  return (
    <MissionChoiceDialog {...props} selection={objective ? { kind: 'tempting-target', objective } : null}>
      {objectives.length ? (
        <fieldset aria-label="Tempting target objective" className="grid grid-cols-2 gap-2">
          {outsideZones.map((candidate) => (
            <ChoiceButton
              key={candidate.key}
              aria-pressed={picked === candidate.key}
              disabled={props.pending}
              onClick={() => setPicked(candidate.key)}
            >
              {candidate.name}
            </ChoiceButton>
          ))}
        </fieldset>
      ) : (
        <TableNameInput label={OBJECTIVE_NAME} value={name} disabled={props.pending} onChange={setName} />
      )}
    </MissionChoiceDialog>
  )
}

/** A unit for each objective: the ones guarding them, or the ones that consecrated them, of which each unit has only one. */
export function PairedUnitsChoice({ battlefield, kind, ...props }: Props & { kind: 'guards' | 'consecrate' }) {
  const { choice, pending } = props
  const { objectives, ownHome, homeZoneUnknown } = battlefield
  const guarding = kind === 'guards'
  const [units, setUnits] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [added, setAdded] = useState<MissionObjectiveRef[]>([])
  const named = tableNamed(name)
  const marked = new Set(choice.marked?.map(({ key }) => key))
  const offered = [...objectives, ...added].filter(({ key }) => !marked.has(key) && (guarding || !ownHome.has(key)))
  const options = missionUnitOptions(props)
  const stale = Object.values(units).some((key) => key && !missionUnitChoice(choice.units, key))
  const pairs = offered.flatMap((objective) => {
    const unit = missionUnitChoice(choice.units, units[objective.key] ?? '')
    return unit ? [{ objective, unit }] : []
  })
  const selection: MissionSelection | null = stale
    ? null
    : guarding
      ? { kind: 'guards', guards: pairs }
      : pairs.length
        ? { kind: 'consecrate', consecrations: pairs, qualified: true, notHome: true }
        : null
  return (
    <MissionChoiceDialog
      {...props}
      selection={selection}
      noAction={guarding ? null : { kind: 'consecrate', consecrations: [], qualified: false, notHome: false }}
      stale={stale}
      onClear={() => setUnits({})}
    >
      {objectives.length ? null : <TableNameInput label={OBJECTIVE_NAME} value={name} disabled={pending} onChange={setName} />}
      <p className="text-sm">
        {guarding
          ? 'Guards are optional. Each objective has at most one guard; a unit within range of several can guard each of them.'
          : 'Choose a unit for each objective it consecrated. Each unit must be within range and have destroyed a unit since it last consecrated. Your home objective does not count.'}
      </p>
      {!guarding && homeZoneUnknown ? homeNote : null}
      {objectives.length ? null : (
        <Button
          variant="outline"
          disabled={pending || !named || added.length >= NAMED_MAX || added.some(({ key }) => key === named.key) || marked.has(named.key)}
          onClick={() => {
            if (!named) return
            setAdded((current) => [...current, named])
            setName('')
          }}
        >
          Add table objective
        </Button>
      )}
      {offered.map((objective) => {
        const value = units[objective.key] ?? ''
        const pick = (next: string) => setUnits((current) => ({ ...current, [objective.key]: next }))
        return (
          <div
            key={objective.key}
            className={
              guarding
                ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1'
                : 'grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2'
            }
          >
            <p className={guarding ? 'eyebrow col-span-2' : 'eyebrow'}>{objective.name}</p>
            <MissionUnitSelect
              label={`${guarding ? 'Guard' : 'Consecration unit'} for ${objective.name}`}
              options={guarding ? options : options.filter((unit) => unit.value === value || !Object.values(units).includes(unit.value))}
              value={value}
              onChange={pick}
              disabled={pending}
              className={guarding ? 'h-auto min-h-10 py-2 [&>svg]:shrink-0' : undefined}
            />
            <Button
              variant="ghost"
              size={guarding ? 'icon' : 'icon-xs'}
              aria-label={`Clear ${guarding ? 'guard' : 'consecration unit'} for ${objective.name}`}
              disabled={pending || !value}
              onClick={() => pick('')}
            >
              <X />
            </Button>
          </div>
        )
      })}
      {choice.marked?.length ? (
        <p className="text-xs text-faint">Already consecrated: {choice.marked.map((objective) => objective.name).join(', ')}</p>
      ) : null}
    </MissionChoiceDialog>
  )
}

export function MarkerPlacementChoice({ battlefield, kind, ...props }: Props & { kind: MarkerPlacementKind }) {
  const { choice, pending } = props
  const { objectives, ownHome, finding, homeZoneUnknown } = battlefield
  const copy = MARKER_PLACEMENT_COPY[kind]
  const maintaining = kind === 'maintain-control'
  const [placed, setPlaced] = useState<string[]>([])
  const [name, setName] = useState('')
  const [added, setAdded] = useState<MissionObjectiveRef[]>([])
  const marked = new Set(choice.marked?.map(({ key }) => key))
  // A download can add centre classifications while the player is naming centres by hand.
  const central = name.trim() || added.length ? null : battlefield.central
  const centre = maintaining && central?.length === 1 ? central[0] : undefined
  const places = (maintaining ? (central ?? added) : [...(copy.terrain ? [] : objectives), ...added]).filter(
    ({ key }) => !marked.has(key) && (maintaining || !ownHome.has(key)),
  )
  const targets = centre ? [centre] : places.filter(({ key }) => placed.includes(key))
  const waiting = maintaining && finding
  const nameLabel = copy.terrain ? 'Terrain area at the table' : maintaining ? 'Central objective name at the table' : OBJECTIVE_NAME
  const add = () => {
    const named = tableNamed(name)
    if (!named || marked.has(named.key) || added.some(({ key }) => key === named.key)) return
    setAdded((current) => [...current, named])
    setPlaced((current) => [...current, named.key])
    setName('')
  }
  return (
    <MissionChoiceDialog
      {...props}
      selection={targets.length && !waiting ? { kind, targets, confirmed: true } : null}
      noAction={waiting ? null : { kind, targets: [], confirmed: false }}
      centre={centre !== undefined}
    >
      {homeZoneUnknown && !copy.terrain && !maintaining ? homeNote : null}
      {waiting ? (
        <p className="text-sm">Loading battlefield objectives…</p>
      ) : centre ? (
        <p className="text-sm">Did you place a marker at the centre this turn and control it at the end of your turn?</p>
      ) : maintaining && central?.length === 0 ? (
        <p className="text-sm">This layout has no central objectives.</p>
      ) : (
        <>
          <p className="text-sm">{copy.intro}</p>
          {(maintaining ? central === null : copy.terrain || !objectives.length) ? (
            <div className="flex items-end gap-2">
              <TableNameInput label={nameLabel} value={name} disabled={pending} onChange={setName} className="min-w-0 flex-1" />
              <Button variant="outline" disabled={pending || !name.trim() || places.length >= NAMED_MAX} onClick={add}>
                Add
              </Button>
            </div>
          ) : null}
          {places.length ? (
            <fieldset aria-label={maintaining ? 'Central objectives with a new marker' : 'Places with a new marker'} className="grid gap-2">
              {places.map((place) => (
                <label
                  key={place.key}
                  className="flex min-h-10 items-center gap-3 rounded-lg border border-edge px-3 py-1.5 text-sm has-checked:border-parchment/70 has-checked:bg-parchment/10"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-parchment"
                    checked={placed.includes(place.key)}
                    disabled={pending}
                    onChange={() => setPlaced((current) => withMember(current, place.key))}
                  />
                  <span>{place.name}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {choice.marked?.length && copy.ruledOut ? (
            <p className="text-xs text-faint">
              {copy.ruledOut}: {choice.marked.map((place) => place.name).join(', ')}
            </p>
          ) : null}
        </>
      )}
    </MissionChoiceDialog>
  )
}
