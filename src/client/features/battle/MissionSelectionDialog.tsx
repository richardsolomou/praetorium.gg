import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { withMember } from '../../../core/collections'
import { isMarkerPlacement, type MissionObjectiveRef, type MissionSelection, type OperationMarker } from '../../../core/missionSelections'
import { SearchableSelect } from '../../components/SearchableSelect'
import {
  ChoiceButton,
  MissionChoiceDialog,
  type MissionChoiceProps,
  missionUnitOptions,
  MissionUnitSelect,
  tableNamed,
  TableNameInput,
} from './MissionChoiceDialog'
import { MarkerPlacementChoice, PairedUnitsChoice, TemptingTargetChoice, useChoiceBattlefield } from './MissionObjectiveChoices'
import { missionUnitChoice, missionUnitChoiceKey } from './missionUnitChoice'

type Props = MissionChoiceProps & {
  /** For a choice that stays open once recorded, such as a Beacon that can be moved. */
  onRecorded?: () => void
}

export function MissionSelectionDialog({ onRecorded, ...props }: Props) {
  const { view, choice } = props
  const latest = view.players
    .find((player) => player.id === choice.playerId)
    ?.missionSelections?.find(
      (record) => record.cardKey === choice.cardKey && record.occurrence === choice.occurrence && record.selection.kind === choice.kind,
    )
  const [openedAt] = useState(latest?.seq ?? 0)
  useEffect(() => {
    if (latest && latest.seq > openedAt) onRecorded?.()
  }, [latest, openedAt, onRecorded])
  const battlefield = useChoiceBattlefield(view, choice.playerId)
  const { kind } = choice
  if (isMarkerPlacement(kind)) return <MarkerPlacementChoice {...props} battlefield={battlefield} kind={kind} />
  switch (kind) {
    case 'guards':
    case 'consecrate':
      return <PairedUnitsChoice {...props} battlefield={battlefield} kind={kind} />
    case 'tempting-target':
      return <TemptingTargetChoice {...props} battlefield={battlefield} />
    case 'punishment':
      return <PunishmentChoice {...props} />
    case 'locate-and-deny':
      return <LocateAndDenyChoice {...props} />
    case 'surveil':
      return <SurveilChoice {...props} />
    case 'sensor-sweep':
      return <SensorSweepChoice {...props} />
    case 'beacon':
      return <BeaconChoice {...props} saved={latest?.selection.kind === 'beacon' ? latest.selection : undefined} />
  }
}

const markerValue = (marker: OperationMarker) => JSON.stringify([marker.playerId, marker.seq, marker.key])
const markerRef = ({ playerId, key, name, seq }: OperationMarker) => ({ playerId, key, name, seq })

function PunishmentChoice(props: MissionChoiceProps) {
  const { choice, pending } = props
  const switchId = useId()
  const [selected, setSelected] = useState<string[]>([])
  const [fallback, setFallback] = useState(false)
  const most = fallback ? 1 : 3
  const units = selected.flatMap((key) => missionUnitChoice(choice.units, key) ?? [])
  const stale = units.length < selected.length
  // Choosing a unit is the player's word that it qualifies, or under the fallback that none did, so nothing asks again.
  const selection: MissionSelection | null = !choice.units.length
    ? { kind: 'punishment', units: [], fallback: false, qualified: false, unavailable: true }
    : units.length && !stale && selected.length <= most
      ? { kind: 'punishment', units, fallback, qualified: true }
      : null
  return (
    <MissionChoiceDialog {...props} selection={selection} stale={stale} onClear={() => setSelected([])}>
      <p className="text-sm">
        {!choice.units.length
          ? 'No tracked enemy unit is on the battlefield. Record this without a target.'
          : fallback
            ? 'Choose any one enemy unit on the battlefield.'
            : 'Choose one to three enemy units on the battlefield that are within range of an objective or destroyed a friendly unit last turn.'}
      </p>
      {choice.units.length ? (
        <>
          <div className="flex items-start gap-3">
            <Switch
              id={switchId}
              checked={fallback}
              disabled={pending}
              onCheckedChange={(next) => {
                setFallback(next)
                if (next) setSelected((current) => current.slice(0, 1))
              }}
            />
            <label htmlFor={switchId} className="text-sm">
              No enemy unit qualifies; use the one-unit fallback
            </label>
          </div>
          <p className="eyebrow">{selected.length} selected</p>
          {missionUnitOptions(props).map((unit) => (
            <ChoiceButton
              key={unit.value}
              aria-pressed={selected.includes(unit.value)}
              className="min-h-10 justify-start py-2 text-left"
              disabled={pending || (!selected.includes(unit.value) && selected.length >= most)}
              onClick={() => setSelected((current) => withMember(current, unit.value))}
            >
              {unit.label}
            </ChoiceButton>
          ))}
        </>
      ) : null}
    </MissionChoiceDialog>
  )
}

const DENIED_AREAS = 5

function LocateAndDenyChoice(props: MissionChoiceProps) {
  const { pending } = props
  const [name, setName] = useState('')
  const [areas, setAreas] = useState<MissionObjectiveRef[]>([])
  const named = tableNamed(name)
  // The intro asks for areas outside the deployment zone, so naming fewer than five, or none, says no other
  // area qualified.
  const answer = (allEligible: boolean): MissionSelection => ({ kind: 'locate-and-deny', areas, outsideZone: true, allEligible })
  return (
    <MissionChoiceDialog {...props} selection={areas.length ? answer(areas.length < DENIED_AREAS) : null} noAction={answer(true)}>
      <p className="text-sm">Name the five terrain areas outside your deployment zone where you placed operation markers.</p>
      <TableNameInput
        label="Terrain area at the table"
        value={name}
        disabled={pending || areas.length >= DENIED_AREAS}
        onChange={setName}
      />
      <Button
        variant="outline"
        disabled={pending || !named || areas.length >= DENIED_AREAS || areas.some(({ key }) => key === named.key)}
        onClick={() => {
          if (!named) return
          setAreas((current) => [...current, named])
          setName('')
        }}
      >
        Add terrain area
      </Button>
      <p className="eyebrow">{areas.length} of 5 markers</p>
      {areas.map((candidate) => (
        <div key={candidate.key} className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 break-words">{candidate.name}</span>
          <Button
            size="xs"
            variant="ghost"
            disabled={pending}
            aria-label={`Remove ${candidate.name}`}
            onClick={() => setAreas((current) => current.filter((area) => area.key !== candidate.key))}
          >
            Remove
          </Button>
        </div>
      ))}
    </MissionChoiceDialog>
  )
}

function SurveilChoice(props: MissionChoiceProps) {
  const markers = props.choice.markers ?? []
  const [removed, setRemoved] = useState<string[]>([])
  const chosen = markers.filter((marker) => removed.includes(markerValue(marker)))
  return (
    <MissionChoiceDialog {...props} selection={{ kind: 'surveil', markers: chosen.map(markerRef) }}>
      <p className="text-sm">Choose each opposing operation marker your units removed this turn.</p>
      <fieldset aria-label="Removed operation markers" className="grid grid-cols-2 gap-2">
        {markers.map((marker) => (
          <ChoiceButton
            key={markerValue(marker)}
            aria-pressed={removed.includes(markerValue(marker))}
            disabled={props.pending}
            onClick={() => setRemoved((current) => withMember(current, markerValue(marker)))}
          >
            {marker.name} · R{marker.placedRound}
          </ChoiceButton>
        ))}
      </fieldset>
    </MissionChoiceDialog>
  )
}

function SensorSweepChoice(props: MissionChoiceProps) {
  const { view, pending } = props
  const markers = props.choice.markers ?? []
  const [swept, setSwept] = useState('')
  const marker = markers.find((candidate) => markerValue(candidate) === swept)
  return (
    <MissionChoiceDialog {...props} selection={marker ? { kind: 'sensor-sweep', marker: markerRef(marker), controlled: true } : null}>
      <p className="text-sm">
        Choose the marker your sweep removed. The sweeping unit must have started within range of a central objective and controlled it at
        the end of your turn.
      </p>
      <SearchableSelect
        ariaLabel="Operation marker to remove"
        groups={[
          {
            label: 'Operation markers',
            items: markers.map((candidate) => ({
              value: markerValue(candidate),
              label: `${view.players.find((player) => player.id === candidate.playerId)?.name ?? 'Army'} · ${candidate.name}`,
            })),
          },
        ]}
        value={swept}
        onValueChange={setSwept}
        placeholder="Choose a marker"
        disabled={pending}
      />
    </MissionChoiceDialog>
  )
}

function BeaconChoice({ saved, ...props }: MissionChoiceProps & { saved?: Extract<MissionSelection, { kind: 'beacon' }> }) {
  const [beacon, setBeacon] = useState(saved?.unit ? missionUnitChoiceKey(saved.unit) : '')
  const unit = missionUnitChoice(props.choice.units, beacon)
  return (
    <MissionChoiceDialog
      {...props}
      // Battles from before the table note was dropped keep the note they saved when their Beacon moves.
      selection={unit ? { kind: 'beacon', unit, note: saved?.note ?? '' } : null}
      stale={Boolean(beacon && !unit)}
      onClear={() => setBeacon('')}
    >
      <MissionUnitSelect
        label="Beacon unit"
        options={missionUnitOptions(props)}
        value={beacon}
        onChange={setBeacon}
        disabled={props.pending}
      />
    </MissionChoiceDialog>
  )
}
