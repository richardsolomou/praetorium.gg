import { Label } from '@/components/ui/label'
import { battleSizeOptionLabel, GAME_SIZES, isKotcLimit } from '../../../../core/battle'
import { Choice } from '../../../components/Choice'
import { SearchableSelect, type SearchableGroup } from '../../../components/SearchableSelect'
import { patrolPlayable } from './patrol'
import type { BattleSetup } from './useBattleSetup'

/** Every matched-play size, named and priced, for the one control that asks for it; King of the Colosseum is a duel. */
const sizeOptions = (teamBattle: boolean): SearchableGroup[] => [
  {
    label: '',
    items: GAME_SIZES.filter((size) => !teamBattle || !isKotcLimit(size.limit)).map((size) => ({
      label: battleSizeOptionLabel(size),
      value: String(size.limit),
    })),
  },
]

/** The one control that asks for a battle size, for the table's and for a faction-only army's where the table sets none. */
export function BattleSizeSelect({
  id,
  limit,
  onChange,
  teamBattle = false,
  labelClassName,
  className,
}: {
  id: string
  limit: number | null
  onChange: (limit: number) => void
  teamBattle?: boolean
  labelClassName: string
  className: string
}) {
  return (
    <div>
      <Label htmlFor={id} className={labelClassName}>
        Battle size
      </Label>
      <SearchableSelect
        id={id}
        ariaLabel="Battle size"
        groups={sizeOptions(teamBattle)}
        value={limit === null ? '' : String(limit)}
        onValueChange={(value) => onChange(Number(value))}
        placeholder="Choose a battle size"
        searchPlaceholder="Search sizes…"
        className={className}
      />
    </div>
  )
}

/** What plays no mission pack: the table enters its own VP and CP. */
const NO_PACK = 'none'

/** The mission pack the battle plays, or none, which leaves the table to score by hand. */
export function PackChoice({ setup, onChosen }: { setup: BattleSetup; onChosen: () => void }) {
  const { view, references } = setup
  // A pack whose sides pick their primaries by Detachment, as Combat Patrol, is a duel's alone; one already chosen stays
  // listed so the table can see it and choose another.
  const packs = [
    ...(references?.packs ?? []),
    ...(references?.detachmentPacks ?? []).filter((pack) => patrolPlayable(view.settings) || pack.id === view.settings.missionPackId),
  ]
  // Without the packs only None would show, one press from scoring a guided battle by hand.
  if (setup.loadingReferences) return <p className="text-sm text-dim">Loading the mission packs…</p>
  return (
    <Choice
      label="Mission pack"
      value={view.settings.missionPackId ?? NO_PACK}
      columns={1}
      disabled={setup.busy}
      options={[
        ...packs.map((pack) => ({
          value: pack.id,
          name: pack.name,
          detail: 'Deals your mission cards, asks what you scored and keeps your CP.',
        })),
        // An event's battle plays its event's pack, and a group's table counts battles with missions alone.
        ...(view.sealedEventToken || view.groupId
          ? []
          : [{ value: NO_PACK, name: 'None', detail: 'You score by hand: enter VP and CP from your own cards.' }]),
      ]}
      onChange={(value) => {
        const missionPackId = value === NO_PACK ? null : value
        if (missionPackId !== view.settings.missionPackId)
          setup.configure({
            missionPackId,
            twistId: null,
            twistPrimaryId: null,
            ...(missionPackId === null ? { terrainLayoutId: null } : {}),
          })
        onChosen()
      }}
    />
  )
}

/** Stands for the size the armies set themselves. */
const FROM_ARMIES = 'armies'

/** The battle size: the one the armies set, or one the table names, which every list then has to fit. */
export function SizeChoice({ setup, onChosen }: { setup: BattleSetup; onChosen: () => void }) {
  const { settings } = setup.view
  const inPlay = !setup.settingUp
  return (
    <>
      <Choice
        label="Battle size"
        value={settings.sizeFromRosters ? FROM_ARMIES : String(settings.limit)}
        columns={1}
        disabled={setup.busy}
        options={[
          ...(inPlay && !settings.sizeFromRosters
            ? []
            : [{ value: FROM_ARMIES, name: 'Set by the armies', detail: 'The bigger side’s lists decide it.' }]),
          ...GAME_SIZES.filter((size) => !settings.teamBattle || !isKotcLimit(size.limit)).map((size) => ({
            value: String(size.limit),
            name: battleSizeOptionLabel(size),
          })),
        ]}
        onChange={(value) => {
          setup.configure({ limit: value === FROM_ARMIES ? null : Number(value) })
          onChosen()
        }}
      />
      {setup.settingUp ? (
        <p className="text-xs text-dim">A list that doesn’t fit the size you name leaves the table, and you choose another.</p>
      ) : null}
    </>
  )
}
