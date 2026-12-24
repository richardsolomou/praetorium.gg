import { memo } from 'react'
import type { Datasheet } from '../../../contracts/catalogue'
import type { RosterPick } from '../../../core/roster'
import type { DatasheetSource } from '../../datasheetSources'
import type { Fielded } from '../../queries'
import type { PickBases } from './builder/BaseSizes'
import { DatasheetPanel } from './builder/DatasheetPanel'
import { Loadout } from './builder/Loadout'
import type { LoadoutUnit } from './builder/loadoutModel'
import { UnitPhoto } from './builder/UnitPhoto'
import type { pickEditor } from './builder/usePicks'
import { paneCustomStats } from './customUnitEdits'
import { FieldedUnit } from './FieldedUnit'
import type { FrozenRoster } from './ListBuilder'
import type { useReminderEditor } from './useReminderEditor'

type DatasheetProps = Parameters<typeof DatasheetPanel>[0]

type Props = {
  /** The list's own book, whichever book the unit is read with (`unitCatalogueId`), as an allied unit's is. */
  catalogueId: string
  unitCatalogueId: string
  unit: LoadoutUnit | null
  loading: boolean
  selected: number | null
  /** The selected pick's customisation, none of it for a unit without one. */
  custom: RosterPick['custom']
  picks: readonly RosterPick[]
  detachmentIds: readonly string[]
  frozen: boolean
  frozenUnit: FrozenRoster['units'][number] | null
  fielded: Fielded
  editable: boolean
  building: boolean
  customising: boolean
  controlsDisabled: boolean
  battleChoices: string
  /** The saved row a reader's loadout is read from, by its id. */
  savedRow?: string
  edit: ReturnType<typeof pickEditor>
  onEdit?: () => void
  reminders?: ReturnType<typeof useReminderEditor>['controls']
  onBases: (bases: PickBases | null) => void
  hiddenAttachmentSources?: ReadonlySet<DatasheetSource>
  onInspect: (catalogueId: string, entryId: string, unitName: string) => void
  onReferenceRoute: (reference: { entryId: string; route: Datasheet['referenceRoute'] | undefined } | null) => void
} & Pick<DatasheetProps, 'detachmentRules' | 'detachmentRuleOwners' | 'scoutsFor'>

/**
 * The selected unit's loadout, with the rest of its datasheet below. Memoised: once it has drawn a unit, the builder draws
 * again for the pane's history entry and for the bases and reference page the loadout reports, none of which it shows.
 */
export const SelectedLoadout = memo(function SelectedLoadout({
  catalogueId,
  unitCatalogueId,
  unit,
  loading,
  selected,
  custom,
  picks,
  detachmentIds,
  frozen,
  frozenUnit,
  fielded,
  editable,
  building,
  customising,
  controlsDisabled,
  battleChoices,
  savedRow,
  edit,
  onEdit,
  reminders,
  onBases,
  hiddenAttachmentSources,
  onInspect,
  onReferenceRoute,
  detachmentRules,
  detachmentRuleOwners,
  scoutsFor,
}: Props) {
  const onCustomise =
    selected !== null && customising ? (next: Parameters<typeof edit.customise>[1]) => edit.customise(selected, next) : undefined
  return (
    <Loadout
      rosterEditor
      battleChoices={battleChoices}
      catalogueId={unitCatalogueId}
      listCatalogueId={catalogueId}
      unit={unit}
      loading={loading}
      detachmentIds={detachmentIds}
      picks={picks}
      pickIndex={selected}
      onChoose={(key, optionId) => selected !== null && edit.choose(selected, key, optionId)}
      onSpread={(key, update) => selected !== null && edit.spread(selected, key, update)}
      editable={building}
      controlsDisabled={controlsDisabled}
      showOptions={building}
      onEdit={onEdit}
      persistedRoster={savedRow === undefined ? undefined : { id: savedRow }}
      fielded={fielded}
      unavailable={frozenUnit ? <FieldedUnit unit={frozenUnit} /> : undefined}
      reminders={reminders}
      onBases={onBases}
      customStats={selected !== null && !frozen ? paneCustomStats(custom, onCustomise) : undefined}
      footer={unit ? <UnitPhoto entryId={unit.entryId} name={unit.name} /> : undefined}
      reference={
        <DatasheetPanel
          catalogueId={unitCatalogueId}
          listCatalogueId={catalogueId}
          entryId={unit?.entryId ?? null}
          detachmentIds={detachmentIds}
          picks={picks}
          pickIndex={selected}
          embedded
          hiddenAttachmentSources={editable ? hiddenAttachmentSources : undefined}
          onRelationshipSelect={(entryId, unitName) => onInspect(unitCatalogueId, entryId, unitName)}
          onReferenceRoute={onReferenceRoute}
          abilityReminders={reminders}
          detachmentRules={detachmentRules}
          detachmentRuleOwners={detachmentRuleOwners}
          fielded={fielded}
          scoutsFor={scoutsFor}
          written={
            // A battle's frozen list keeps each unit's customisation whole, so its readers see the abilities too.
            selected !== null && (customising || custom) ? { custom: custom ?? {}, onChange: onCustomise } : undefined
          }
        />
      }
    />
  )
})
