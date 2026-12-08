import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { isMarkerPlacement, type MissionObjectiveRef, type MissionSelection, type OperationMarker } from '../../../core/missionSelections'
import type { Command } from '../../../core/battle'
import type { BattleView, MissionChoiceView } from '../../../core/battleView'
import { deploymentsQuery, terrainReferencesQuery } from '../../queries'
import { deploymentFor } from '../../battleSummary'
import { SearchableSelect } from '../../components/SearchableSelect'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { battlefieldObjectives, objectiveNames, pointInPolygon } from '../reference/missions/terrainGeometry'
import { battleMatchupIds, battlefieldLayout } from './battlefieldLayout'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import type { ReferenceCard } from './MissionCards'
import { MissionCardReference } from '../../components/MissionCardReference'
import { missionUnitChoice, missionUnitChoiceKey } from './missionUnitChoice'
import { attachedUnitName, joinedWith } from '../../../core/attachedUnits'
import { UndoLatest } from './UndoLatest'
import { withMember } from '../../../core/collections'
import { MARKER_PLACEMENT_COPY } from './markerPlacementCopy'
import { tint } from './battleTints'
import { DisclosureChevron } from '../../components/DisclosureChevron'

const markerValue = (marker: OperationMarker) => JSON.stringify([marker.playerId, marker.seq, marker.key])

export function MissionSelectionDialog({
  view,
  choice,
  pending,
  send,
  reference,
  onClose,
  onRecorded,
}: {
  view: BattleView
  choice: MissionChoiceView
  pending: boolean
  send: (command: Command) => void
  reference?: ReferenceCard
  onClose: () => void
  /** For a choice that stays open once recorded, such as a Beacon that can be moved. */
  onRecorded?: () => void
}) {
  const manualId = useId()
  const noteId = useId()
  const chooser = view.players.find((candidate) => candidate.id === choice.playerId)
  const records = chooser?.missionSelections ?? []
  const colours = tint(chooser?.side ?? 0)
  const latest = records.find(
    (record) => record.cardKey === choice.cardKey && record.occurrence === choice.occurrence && record.selection.kind === choice.kind,
  )
  const [openedAt] = useState(latest?.seq ?? 0)
  useEffect(() => {
    if (latest && latest.seq > openedAt) onRecorded?.()
  }, [latest, openedAt, onRecorded])
  const [selected, setSelected] = useState<string[]>([])
  const [fallback, setFallback] = useState(false)
  const [qualified, setQualified] = useState(false)
  const [objective, setObjective] = useState('')
  const [manualName, setManualName] = useState('')
  const [manualObjectives, setManualObjectives] = useState<MissionObjectiveRef[]>([])
  const [guards, setGuards] = useState<Record<string, string>>({})
  const [placed, setPlaced] = useState<string[]>([])
  const [surveilled, setSurveilled] = useState<string[]>([])
  const [beacon, setBeacon] = useState(() => {
    const saved = latest?.selection.kind === 'beacon' ? latest.selection.unit : null
    return saved ? missionUnitChoiceKey(saved) : ''
  })
  const [note, setNote] = useState(latest?.selection.kind === 'beacon' ? latest.selection.note : '')
  const [areaName, setAreaName] = useState('')
  const [areas, setAreas] = useState<MissionObjectiveRef[]>([])
  const [outsideZone, setOutsideZone] = useState(false)
  const [homeExcluded, setHomeExcluded] = useState(false)
  const [allEligible, setAllEligible] = useState(false)
  const [sweptMarker, setSweptMarker] = useState('')
  const query = terrainReferencesQuery(battleMatchupIds(view))
  const terrain = useQuery({ ...query, enabled: Boolean(view.settings.terrainLayoutId) && query.enabled })
  const layout = battlefieldLayout(view.settings.terrainLayoutId, terrain.data?.layouts)
  const deployments = useQuery(deploymentsQuery())
  const deployment = deploymentFor(view.deploymentId, deployments.data)
  const findingBattlefield = deployments.isLoading || (Boolean(view.settings.terrainLayoutId) && terrain.isLoading)
  const markers =
    !deployment || (view.settings.terrainLayoutId && !layout) ? [] : battlefieldObjectives(layout?.geometry ?? null, deployment.objectives)
  const attacker = view.players.find((player) => player.id === view.attackerId)
  const defender = attacker && view.players.find((player) => player.side !== attacker.side)
  const viewer = !attacker || chooser?.side === attacker.side ? 'attacker' : 'defender'
  const owner = (role: string) => (role === 'attacker' ? (attacker?.name ?? 'Attacker') : (defender?.name ?? 'Defender'))
  const names = objectiveNames(
    deployment?.zones ?? [],
    markers.map(({ position, central }) => ({ ...position, central })),
    viewer,
    owner,
  )
  const objectives: MissionObjectiveRef[] = markers.map((marker, index) => ({ key: marker.key, name: names[index]! }))
  const nonHomeObjectives = objectives.filter(
    (_, index) => !deployment?.zones.some((zone) => pointInPolygon(markers[index]!.position, zone.points)),
  )
  const ownHomeObjectives = new Set(
    objectives.flatMap((candidate, index) =>
      attacker &&
      chooser &&
      deployment?.zones.some((zone) => zone.player === viewer && pointInPolygon(markers[index]!.position, zone.points))
        ? [candidate.key]
        : [],
    ),
  )
  const marked = new Set(choice.marked?.map((candidate) => candidate.key))
  const maintainControl = choice.kind === 'maintain-control'
  // A download can add centre classifications while the player is naming centres by hand.
  const manualCentreDraft = maintainControl && (manualName.trim() !== '' || manualObjectives.length > 0)
  const centralObjectives =
    !manualCentreDraft && markers.length && markers.every((marker) => marker.central !== undefined)
      ? objectives.filter((_, index) => markers[index]!.central === true)
      : null
  const placementCopy = isMarkerPlacement(choice.kind) ? MARKER_PLACEMENT_COPY[choice.kind] : null
  const singleCentre = maintainControl && centralObjectives?.length === 1 ? centralObjectives[0] : undefined
  const placementPlaces = [
    ...(maintainControl ? (centralObjectives ?? manualObjectives) : [...(placementCopy?.terrain ? [] : objectives), ...manualObjectives]),
  ].filter((candidate) => !marked.has(candidate.key) && (maintainControl || !ownHomeObjectives.has(candidate.key)))
  const consecrating = choice.kind === 'consecrate'
  // A battlefield chosen without a Defender has zones but no owner for them, so nothing is left out as a home objective
  // and the player confirms they skipped their own before the choice records. While the deployment reference is still
  // loading the player can name objectives by hand, so the confirmation stays until a loaded deployment shows no zones.
  const homeZoneUnknown = Boolean(
    !attacker &&
    view.deploymentId &&
    (!deployment || deployment.zones.length > 0) &&
    ((placementCopy && !placementCopy.terrain && !maintainControl) || consecrating),
  )
  const homeNote = homeZoneUnknown ? (
    <p className="text-xs text-dim">Defender wasn’t recorded, so home zones aren’t excluded — skip your own home objective.</p>
  ) : null
  const homeSwitch = homeZoneUnknown ? (
    <FactSwitch label="None of these is my own home objective" checked={homeExcluded} disabled={pending} onChange={setHomeExcluded} />
  ) : null
  const pairedObjectives = [...objectives, ...manualObjectives].filter(
    (candidate) => !marked.has(candidate.key) && (!consecrating || !ownHomeObjectives.has(candidate.key)),
  )
  const named = manualName.trim()
  const manual = named ? { key: `manual-${named.toLocaleLowerCase()}`, name: named } : null
  const pickedObjective = objectives.find((candidate) => candidate.key === objective) ?? (!objectives.length ? manual : null)
  const choosingGuards = choice.kind === 'guards'
  const unitOptions = choice.units.map((unit) => {
    const army = view.players.find((player) => player.id === unit.playerId)?.name ?? 'Army'
    const prefix = choosingGuards && !view.settings.teamBattle ? '' : `${army} · `
    return {
      value: missionUnitChoiceKey(unit),
      label: `${prefix}${attachedUnitName(unit.name, unit.joined)}`,
      content:
        choosingGuards || unit.joined.length ? (
          <span className={choosingGuards ? 'min-w-0 [overflow-wrap:anywhere] whitespace-normal' : 'truncate'}>
            {prefix}
            {unit.name}
            {unit.joined.length ? (
              <>
                {' '}
                <span className="text-dim">{joinedWith(unit.joined)}</span>
              </>
            ) : null}
          </span>
        ) : undefined,
    }
  })
  const ref = (key: string) => missionUnitChoice(choice.units, key)
  let selection: MissionSelection | null = null
  if (choice.kind === 'punishment' && !choice.units.length)
    selection = { kind: 'punishment', units: [], fallback: false, qualified: false, unavailable: true }
  else if (
    choice.kind === 'punishment' &&
    qualified &&
    selected.length > 0 &&
    selected.length <= (fallback ? 1 : 3) &&
    selected.every((key) => ref(key))
  )
    selection = { kind: 'punishment', units: selected.flatMap((key) => ref(key) ?? []), fallback, qualified }
  else if (choice.kind === 'guards' || choice.kind === 'consecrate') {
    const pairs = pairedObjectives.flatMap((candidate) => {
      const unit = ref(guards[candidate.key] ?? '')
      return unit ? [{ objective: candidate, unit }] : []
    })
    selection = Object.values(guards).some((key) => key && !ref(key))
      ? null
      : choice.kind === 'guards'
        ? { kind: 'guards', guards: pairs }
        : pairs.length
          ? { kind: 'consecrate', consecrations: pairs, qualified: true, notHome: true }
          : null
  } else if (isMarkerPlacement(choice.kind)) {
    const targets = singleCentre ? [singleCentre] : placementPlaces.filter((candidate) => placed.includes(candidate.key))
    if (targets.length && (!maintainControl || !findingBattlefield)) selection = { kind: choice.kind, targets, confirmed: true }
  } else if (choice.kind === 'surveil')
    selection = {
      kind: 'surveil',
      markers: (choice.markers ?? [])
        .filter((marker) => surveilled.includes(markerValue(marker)))
        .map(({ playerId, key, name, seq }) => ({ playerId, key, name, seq })),
    }
  else if (choice.kind === 'locate-and-deny' && (!areas.length || outsideZone) && (areas.length === 5 || allEligible))
    selection = { kind: 'locate-and-deny', areas, outsideZone, allEligible: areas.length < 5 }
  else if (choice.kind === 'sensor-sweep') {
    const picked = choice.markers?.find((candidate) => markerValue(candidate) === sweptMarker)
    if (picked)
      selection = {
        kind: 'sensor-sweep',
        marker: { playerId: picked.playerId, key: picked.key, name: picked.name, seq: picked.seq },
        controlled: true,
      }
  } else if (choice.kind === 'tempting-target' && pickedObjective) selection = { kind: 'tempting-target', objective: pickedObjective }
  else if (choice.kind === 'beacon' && ref(beacon)) selection = { kind: 'beacon', unit: ref(beacon), note }
  // Picked objectives wait for the home confirmation instead of falling back to recording no action.
  const awaitingHome = Boolean(selection) && homeZoneUnknown && !homeExcluded
  if (awaitingHome) selection = null
  const noAction: MissionSelection | null =
    choice.kind === 'consecrate'
      ? { kind: 'consecrate', consecrations: [], qualified: false, notHome: false }
      : isMarkerPlacement(choice.kind) && (!maintainControl || !findingBattlefield)
        ? { kind: choice.kind, targets: [], confirmed: false }
        : null
  const record = (answer: MissionSelection) =>
    send({ kind: 'select-mission', playerId: choice.playerId, cardKey: choice.cardKey, occurrence: choice.occurrence, selection: answer })
  const staleUnits =
    selected.some((key) => !ref(key)) || Object.values(guards).some((key) => key && !ref(key)) || Boolean(beacon && !ref(beacon))
  const chooseUnit = (value: string, onValueChange: (value: string) => void, label: string) => (
    <SearchableSelect
      ariaLabel={label}
      groups={[
        {
          label: 'Units',
          items: unitOptions.filter(
            (unit) => choice.kind !== 'consecrate' || unit.value === value || !Object.values(guards).includes(unit.value),
          ),
        },
      ]}
      value={value}
      onValueChange={onValueChange}
      placeholder="Select a unit"
      emptyText="No unit left to choose."
      disabled={pending}
      className={choosingGuards ? 'h-auto min-h-10 py-2 [&>svg]:shrink-0' : undefined}
    />
  )
  return (
    <BattlePromptDialog
      open
      minimizedLabel={choice.cardName}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <BattleDialogContent minimizeDisabled={pending} className={colours.border}>
        <DialogHeader>
          <DialogTitle className={colours.text}>{choice.cardName} · choices</DialogTitle>
          <DialogDescription>
            {choice.kind === 'sensor-sweep' || choice.kind === 'surveil'
              ? 'Optional. Removes the chosen operation markers; scoring still asks you separately.'
              : 'Optional. Keeps the choice on the card for reference; scoring still asks you separately.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {staleUnits ? (
            <div className="space-y-2">
              <p className="text-sm">A selected unit or roster changed. Choose again before saving.</p>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  setSelected([])
                  setGuards({})
                  setBeacon('')
                  setQualified(false)
                }}
              >
                Clear changed choices
              </Button>
            </div>
          ) : null}
          {reference ? (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm text-dim hover:text-bone [&::-webkit-details-marker]:hidden">
                <DisclosureChevron />
                Read the mission card
              </summary>
              <div className="mt-3">
                <MissionCardReference card={reference} type="Mission" />
              </div>
            </details>
          ) : null}
          {choice.kind === 'punishment' ? (
            <>
              <p className="text-sm">
                {choice.units.length
                  ? 'Choose one to three enemy units on the battlefield.'
                  : 'No tracked enemy unit is on the battlefield. Record this without a target.'}
              </p>
              {choice.units.length ? (
                <>
                  <FactSwitch
                    label="No enemy unit qualifies; use the one-unit fallback"
                    checked={fallback}
                    disabled={pending}
                    onChange={(next) => {
                      setFallback(next)
                      setQualified(false)
                      if (next) setSelected((current) => current.slice(0, 1))
                    }}
                  />
                  <p className="eyebrow">{selected.length} selected</p>
                  {unitOptions.map((unit) => (
                    <Button
                      key={unit.value}
                      variant="outline"
                      aria-pressed={selected.includes(unit.value)}
                      className="aria-pressed:border-parchment/70 aria-pressed:bg-parchment/10 aria-pressed:text-parchment h-auto min-h-10 justify-start py-2 whitespace-normal"
                      disabled={pending || (!selected.includes(unit.value) && selected.length >= (fallback ? 1 : 3))}
                      onClick={() => {
                        setQualified(false)
                        setSelected((current) => withMember(current, unit.value))
                      }}
                    >
                      {unit.label}
                    </Button>
                  ))}
                  <FactSwitch
                    label={
                      fallback
                        ? 'I confirm no enemy unit meets either qualification'
                        : 'Each chosen unit is within objective range or destroyed a friendly unit in the previous turn'
                    }
                    checked={qualified}
                    disabled={pending}
                    onChange={setQualified}
                  />
                </>
              ) : null}
            </>
          ) : null}
          {choice.kind === 'guards' || choice.kind === 'tempting-target' || choice.kind === 'consecrate' ? (
            <>
              {!objectives.length ? (
                <label htmlFor={manualId} className="space-y-1 text-sm">
                  Objective name at the table
                  <Input
                    id={manualId}
                    aria-label="Objective name at the table"
                    maxLength={80}
                    value={manualName}
                    disabled={pending}
                    onChange={(event) => setManualName(event.target.value)}
                  />
                </label>
              ) : null}
              {choice.kind === 'tempting-target' ? (
                objectives.length ? (
                  <fieldset aria-label="Tempting target objective" className="grid grid-cols-2 gap-2">
                    {nonHomeObjectives.map((candidate) => (
                      <Button
                        key={candidate.key}
                        variant="outline"
                        className="aria-pressed:border-parchment/70 aria-pressed:bg-parchment/10 aria-pressed:text-parchment h-auto min-h-8 py-1.5 whitespace-normal"
                        aria-pressed={objective === candidate.key}
                        disabled={pending}
                        onClick={() => setObjective(candidate.key)}
                      >
                        {candidate.name}
                      </Button>
                    ))}
                  </fieldset>
                ) : null
              ) : (
                <>
                  <p className="text-sm">
                    {choice.kind === 'guards'
                      ? 'Guards are optional. Each objective has at most one guard; a unit within range of several can guard each of them.'
                      : 'Choose a unit for each objective it consecrated. Each unit must be within range and have destroyed a unit since it last consecrated. Your home objective does not count.'}
                  </p>
                  {consecrating ? homeNote : null}
                  {!objectives.length ? (
                    <Button
                      variant="outline"
                      disabled={
                        pending ||
                        !manual ||
                        manualObjectives.length >= 20 ||
                        manualObjectives.some((candidate) => candidate.key === manual?.key) ||
                        marked.has(manual.key)
                      }
                      onClick={() => {
                        if (manual) {
                          setManualObjectives((current) => [...current, manual])
                          setManualName('')
                        }
                      }}
                    >
                      Add table objective
                    </Button>
                  ) : null}
                  {pairedObjectives.map((candidate) => {
                    const label = `${choice.kind === 'guards' ? 'Guard' : 'Consecration unit'} for ${candidate.name}`
                    const pick = (value: string) => {
                      setGuards((current) => ({ ...current, [candidate.key]: value }))
                      // A changed pairing needs the player to rule out their own home objective again.
                      setHomeExcluded(false)
                    }
                    return (
                      <div
                        key={candidate.key}
                        className={
                          choosingGuards
                            ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1'
                            : 'grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2'
                        }
                      >
                        <p className={choosingGuards ? 'eyebrow col-span-2' : 'eyebrow'}>{candidate.name}</p>
                        {chooseUnit(guards[candidate.key] ?? '', pick, label)}
                        <Button
                          variant="ghost"
                          size={choosingGuards ? 'icon' : 'icon-xs'}
                          aria-label={`Clear ${label.charAt(0).toLocaleLowerCase()}${label.slice(1)}`}
                          disabled={pending || !guards[candidate.key]}
                          onClick={() => pick('')}
                        >
                          <X />
                        </Button>
                      </div>
                    )
                  })}
                  {consecrating ? homeSwitch : null}
                  {choice.marked?.length ? (
                    <p className="text-xs text-faint">Already consecrated: {choice.marked.map((candidate) => candidate.name).join(', ')}</p>
                  ) : null}
                </>
              )}
            </>
          ) : null}
          {placementCopy ? homeNote : null}
          {placementCopy ? (
            maintainControl && findingBattlefield ? (
              <p className="text-sm">Loading battlefield objectives…</p>
            ) : singleCentre ? (
              <p className="text-sm">Did you place a marker at the centre this turn and control it at the end of your turn?</p>
            ) : maintainControl && centralObjectives?.length === 0 ? (
              <p className="text-sm">This layout has no central objectives.</p>
            ) : (
              <MarkerPlacement
                copy={placementCopy}
                places={placementPlaces}
                ruledOut={choice.marked ?? []}
                manualName={
                  (maintainControl ? centralObjectives === null : placementCopy.terrain || !objectives.length) ? manualName : null
                }
                central={maintainControl}
                onManualName={setManualName}
                onAdd={() => {
                  if (!manual || marked.has(manual.key) || manualObjectives.some((candidate) => candidate.key === manual.key)) return
                  setManualObjectives((current) => [...current, manual])
                  setPlaced((current) => [...current, manual.key])
                  setHomeExcluded(false)
                  setManualName('')
                }}
                picked={placed}
                onToggle={(key) => {
                  setPlaced((current) => withMember(current, key))
                  // A changed set of places needs the player to rule out their own home objective again.
                  setHomeExcluded(false)
                }}
                pending={pending}
              />
            )
          ) : null}
          {placementCopy ? homeSwitch : null}
          {choice.kind === 'surveil' ? (
            <>
              <p className="text-sm">Choose each opposing operation marker your units removed this turn.</p>
              <fieldset aria-label="Removed operation markers" className="grid grid-cols-2 gap-2">
                {(choice.markers ?? []).map((marker) => (
                  <Button
                    key={markerValue(marker)}
                    variant="outline"
                    className="aria-pressed:border-parchment/70 aria-pressed:bg-parchment/10 aria-pressed:text-parchment h-auto min-h-8 py-1.5 whitespace-normal"
                    aria-pressed={surveilled.includes(markerValue(marker))}
                    disabled={pending}
                    onClick={() => setSurveilled((current) => withMember(current, markerValue(marker)))}
                  >
                    {marker.name} · R{marker.placedRound}
                  </Button>
                ))}
              </fieldset>
            </>
          ) : null}
          {choice.kind === 'locate-and-deny' ? (
            <>
              <p className="text-sm">Name the five terrain areas outside your deployment zone where you placed operation markers.</p>
              <label htmlFor={manualId} className="space-y-1 text-sm">
                Terrain area at the table
                <Input
                  id={manualId}
                  aria-label="Terrain area at the table"
                  maxLength={80}
                  value={areaName}
                  disabled={pending || areas.length >= 5}
                  onChange={(event) => setAreaName(event.target.value)}
                />
              </label>
              <Button
                variant="outline"
                disabled={
                  pending ||
                  !areaName.trim() ||
                  areas.length >= 5 ||
                  areas.some((candidate) => candidate.key === `manual-${areaName.trim().toLocaleLowerCase()}`)
                }
                onClick={() => {
                  const name = areaName.trim()
                  setAreas((current) => [...current, { key: `manual-${name.toLocaleLowerCase()}`, name }])
                  setAreaName('')
                  setOutsideZone(false)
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
                    onClick={() => {
                      setAreas((current) => current.filter((area) => area.key !== candidate.key))
                      setAllEligible(false)
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {areas.length ? (
                <FactSwitch
                  label="Each terrain area is outside my deployment zone"
                  checked={outsideZone}
                  disabled={pending}
                  onChange={setOutsideZone}
                />
              ) : null}
              {areas.length < 5 ? (
                <FactSwitch
                  label="No other terrain area is outside my deployment zone"
                  checked={allEligible}
                  disabled={pending}
                  onChange={setAllEligible}
                />
              ) : null}
            </>
          ) : null}
          {choice.kind === 'sensor-sweep' ? (
            <>
              <p className="text-sm">
                Choose the marker your sweep removed. The sweeping unit must have started within range of a central objective and controlled
                it at the end of your turn.
              </p>
              <SearchableSelect
                ariaLabel="Operation marker to remove"
                groups={[
                  {
                    label: 'Operation markers',
                    items: (choice.markers ?? []).map((candidate) => ({
                      value: markerValue(candidate),
                      label: `${view.players.find((player) => player.id === candidate.playerId)?.name ?? 'Army'} · ${candidate.name}`,
                    })),
                  },
                ]}
                value={sweptMarker}
                onValueChange={setSweptMarker}
                placeholder="Choose a marker"
                disabled={pending}
              />
            </>
          ) : null}
          {choice.kind === 'beacon' ? (
            <>
              {chooseUnit(beacon, setBeacon, 'Beacon unit')}
              <label htmlFor={noteId} className="space-y-1 text-sm">
                Table note
                <Input
                  id={noteId}
                  aria-label="Beacon table note"
                  maxLength={200}
                  value={note}
                  disabled={pending}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <UndoLatest undo={view} send={send} pending={pending} />
          <Button variant="outline" disabled={pending} onClick={() => (singleCentre && noAction ? record(noAction) : onClose())}>
            {singleCentre ? 'No marker' : 'Skip'}
          </Button>
          <Button
            disabled={pending || staleUnits || awaitingHome || (!selection && !noAction)}
            onClick={() => {
              const answer = selection ?? noAction
              if (answer) record(answer)
            }}
          >
            {singleCentre
              ? 'Record centre marker'
              : choice.kind === 'sensor-sweep'
                ? 'Record sweep'
                : !selection && noAction && !awaitingHome
                  ? 'Record no action'
                  : 'Record choice'}
          </Button>
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

function FactSwitch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled: boolean
}) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
    </div>
  )
}

function MarkerPlacement({
  copy,
  places,
  ruledOut,
  manualName,
  central,
  onManualName,
  onAdd,
  picked,
  onToggle,
  pending,
}: {
  copy: (typeof MARKER_PLACEMENT_COPY)[keyof typeof MARKER_PLACEMENT_COPY]
  places: MissionObjectiveRef[]
  ruledOut: MissionObjectiveRef[]
  /** The typed place name, or null when the battlefield's objectives can be chosen directly. */
  manualName: string | null
  central: boolean
  onManualName: (name: string) => void
  onAdd: () => void
  picked: string[]
  onToggle: (key: string) => void
  pending: boolean
}) {
  const inputId = useId()
  const label = copy.terrain ? 'Terrain area at the table' : central ? 'Central objective name at the table' : 'Objective name at the table'
  return (
    <>
      <p className="text-sm">{copy.intro}</p>
      {manualName !== null ? (
        <div className="flex items-end gap-2">
          <label htmlFor={inputId} className="min-w-0 flex-1 space-y-1 text-sm">
            {label}
            <Input
              id={inputId}
              aria-label={label}
              maxLength={80}
              value={manualName}
              disabled={pending}
              onChange={(event) => onManualName(event.target.value)}
            />
          </label>
          <Button variant="outline" disabled={pending || !manualName.trim() || places.length >= 20} onClick={onAdd}>
            Add
          </Button>
        </div>
      ) : null}
      {places.length ? (
        <fieldset aria-label={central ? 'Central objectives with a new marker' : 'Places with a new marker'} className="grid gap-2">
          {places.map((place) => (
            <label
              key={place.key}
              className="flex min-h-10 items-center gap-3 rounded-lg border border-edge px-3 py-1.5 text-sm has-checked:border-parchment/70 has-checked:bg-parchment/10"
            >
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-parchment"
                checked={picked.includes(place.key)}
                disabled={pending}
                onChange={() => onToggle(place.key)}
              />
              <span>{place.name}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {ruledOut.length && copy.ruledOut ? (
        <p className="text-xs text-faint">
          {copy.ruledOut}: {ruledOut.map((place) => place.name).join(', ')}
        </p>
      ) : null}
    </>
  )
}
