import { useQuery } from '@tanstack/react-query'
import { GAME_SIZES, isKotcLimit } from '../../../../core/battleFormat'
import { Choice } from '../../../components/Choice'
import { Segments } from '../../../components/Segments'
import { battleSizeOptions, PickRows } from '../../../components/SetupPicker'
import { battleGroupsQuery } from '../../../queries'
import { patrolPlayable } from './patrol'
import type { BattleSetup } from './useBattleSetup'

const NO_PACK = 'none'

export function PackChoice({ setup, onChosen }: { setup: BattleSetup; onChosen: () => void }) {
  const { view, references } = setup
  // A league's game keeps its group for good, so there is nothing to change first.
  const { data: groups } = useQuery(battleGroupsQuery(view.token))
  // A Detachment pack, as Combat Patrol, is a duel's alone; one already chosen stays listed so the table
  // can see it and choose another.
  const packs = [
    ...(references?.packs ?? []).map(({ id, name }) => ({
      value: id,
      name,
      detail: 'Your armies’ Force Dispositions set each side’s primary. You choose how to play secondaries.',
    })),
    ...(references?.detachmentPacks ?? [])
      .filter((pack) => patrolPlayable(view.settings) || pack.id === view.settings.missionPackId)
      .map(({ id, name }) => ({ value: id, name, detail: 'Each side picks a primary from its own Detachment. No secondaries.' })),
  ]
  // Without the packs only None would show, one press from scoring a guided battle by hand.
  if (setup.loadingReferences) return <p className="text-sm text-dim">Loading the mission packs…</p>
  return (
    <>
      <Choice
        label="Mission pack"
        labelled={false}
        value={view.settings.missionPackId ?? NO_PACK}
        columns={1}
        disabled={setup.busy}
        options={[
          ...packs,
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
      {view.groupId && !view.sealedEventToken && !view.referee && groups?.locked === false ? (
        <p className="text-xs text-dim">To score by hand instead, first set Group to No group.</p>
      ) : null}
    </>
  )
}

const FORMATS = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
] as const

/** Counts the viewer's side first, as only then does 2v1 say who has the ally. */
export function FormatChoice({ setup }: { setup: BattleSetup }) {
  const places = setup.view.settings.places
  if (!places) return null
  const first = setup.table.find((side) => side.isViewer)?.index ?? 0
  const yours = setup.view.refereeing ? 'The first side' : 'Your side'
  const theirs = setup.view.refereeing ? 'The second side' : 'Their side'
  const details = {
    '1v1': 'One player on each side.',
    '2v1': `${yours} has two players, who share its points.`,
    '1v2': `${theirs} has two players, who share its points.`,
    '2v2': 'Two players on each side, each with half its points.',
  }
  const options = FORMATS.map(([mine, other]) => {
    const wanted: [number, number] = first === 0 ? [mine, other] : [other, mine]
    const value = `${mine}v${other}` as const
    const current = wanted.every((count, side) => count === places[side])
    return { value, name: value, detail: details[value], change: setup.changeFormat(wanted), current }
  })
  const blocked = options.some((option) => !option.current && !option.change)
  return (
    <div className="space-y-1.5">
      <Segments
        label="Players on each side"
        value={options.find((option) => option.current)?.value ?? '1v1'}
        disabled={setup.busy}
        options={options.map(({ change, current, ...option }) => ({ ...option, disabled: !current && !change }))}
        onChange={(value) => options.find((option) => option.value === value && !option.current)?.change?.()}
      />
      {blocked ? <p className="text-xs text-dim">To play with fewer, remove a player first.</p> : null}
    </div>
  )
}

const FROM_ARMIES = 'armies'
/** King of the Colosseum is a duel, so a team battle isn't offered it. */
const TEAM_SIZES = GAME_SIZES.flatMap((size) => (isKotcLimit(size.limit) ? [] : [size.limit]))

export function SizeChoice({ setup, onChosen }: { setup: BattleSetup; onChosen: () => void }) {
  const { settings } = setup.view
  const inPlay = !setup.settingUp
  return (
    <>
      <PickRows
        label="Battle size"
        value={settings.sizeFromRosters ? FROM_ARMIES : String(settings.limit)}
        busy={setup.busy}
        options={[
          ...(inPlay && !settings.sizeFromRosters
            ? []
            : [{ value: FROM_ARMIES, name: 'Set by the armies', facts: 'By the bigger side’s lists' }]),
          ...battleSizeOptions({ limits: settings.teamBattle ? TEAM_SIZES : undefined }),
        ]}
        onChoose={(value) => {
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
