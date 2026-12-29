import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { type ComponentProps, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ROSTER_NAME_MAX_LENGTH } from '../../../core/battle'
import { type CombatPatrol, patrolEnhancement, patrolIdOf, patrolPick, startingPicks } from '../../../core/combatPatrol'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'
import { errorMessage } from '../../queryClient'
import { combatPatrolQuery, factionIndexQuery, factionQuery, meQuery } from '../../queries'
import { useOrigin } from '../../useOrigin'
import { useAccountPrompt } from './AccountPrompt'
import { ChoiceMark } from '../../components/SetupPicker'
import type { ListBuilder } from './ListBuilder'
import { ChosenEnhancement, PatrolForce, patrolForce } from './PatrolForce'
import { RosterActionsMenu } from './RosterActionsMenu'
import { RosterExchangeDialog } from './RosterExchangeDialog'
import { RosterExportDialog } from './RosterExportDialog'
import { RosterBody, RosterHeader, RosterOutline, RosterShell, RosterUnits, RosterUnitSkeleton } from './RosterPresentation'
import { PatrolSetupBar } from './RosterSetupBar'
import { type RosterSetup, RosterSetupDialog } from './RosterSetupDialog'
import { RosterShareDialog } from './RosterShareDialog'
import { rosterSetupOf } from './rosterDraft'
import { usePrintWhenReady } from './usePrintWhenReady'
import { useRosterActions } from './useRosterActions'
import { useRosterAutosave } from './useRosterAutosave'
import { RosterLoanDialog } from './RosterLoanDialog'
import { EnhancementText } from './PatrolRules'
import { usePatrolRulesRead } from './usePatrolRulesRead'

/** A Combat Patrol is a fixed force: only its Enhancement is the player's to change. */
export function PatrolRoster({
  prep,
  initial,
  initialFaction,
  editable = true,
  locked = false,
  guest,
  fielded = false,
  print = false,
  revision,
}: ComponentProps<typeof ListBuilder>) {
  const { data: me } = useQuery(meQuery())
  const { data: factionIndex } = useQuery(factionIndexQuery())
  const [{ name: openedName, ...openedSetup }] = useState(() => rosterSetupOf(initial))
  const [name, setName] = useState(openedName)
  const [setup, setSetup] = useState(openedSetup)
  const [picks, setPicks] = useState(initial.picks)
  const [editing, setEditing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [lending, setLending] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const path = useRouterState({ select: (state) => state.location.pathname })
  const origin = useOrigin()
  const account = useAccountPrompt()
  const { data: loaded } = useQuery({ ...factionQuery(setup.catalogueId), enabled: initialFaction?.id !== setup.catalogueId })
  const faction = loaded ?? (initialFaction?.id === setup.catalogueId ? initialFaction : null)
  const savedId = initial.id
  const { storedPrep, save, saving, applied } = useRosterAutosave({
    initial,
    revision,
    prep,
    name,
    setup,
    savedPrep: prep,
    annotated: picks,
    editable,
    guest,
    remindersPending: false,
    reload: () => {
      const { name: nextName, ...next } = rosterSetupOf(initial)
      setName(nextName)
      setSetup(next)
      setPicks(initial.picks)
    },
  })
  const patrolId = patrolIdOf(setup)
  const { data: patrol, error: unread } = useQuery(combatPatrolQuery(setup.catalogueId, patrolId))
  // The faction names and counts the patrol, so the header stands while its units are read.
  const offered = faction?.patrols?.find(({ id }) => id === patrolId)
  const label = offered?.name ?? ''
  const shownName = name.trim() || label
  const actions = useRosterActions({
    savedId,
    fielded,
    signedIn: Boolean(me),
    setup,
    setSetup,
    listName: name.trim(),
    shownName,
    points: 0,
    picks: picks.map((pick, key) => ({ ...pick, key })),
    annotated: picks,
    storedPrep,
    source: initial.source,
    workspacePath: path,
    editable,
    applied,
    saveDraft: () => save.mutateAsync(),
  })
  const rulesRead = usePatrolRulesRead(setup.catalogueId, patrol)
  usePrintWhenReady(print && Boolean(patrol) && rulesRead)
  if (!faction) return <RosterOutline editable={false} guest={Boolean(guest)} />
  const enhancement = patrol && patrolEnhancement(patrol, picks)
  const ownsSaved = Boolean(savedId) && !fielded && ((editable && !guest) || locked)
  const choose = (id: string) => patrol && setPicks([patrolPick(patrol.id, id)])

  return (
    <RosterShell saving={saving} saveError={save.isError}>
      <RosterHeader
        name={name}
        nameId="listname"
        onNameChange={editable ? (event) => setName(event.target.value) : undefined}
        maxLength={ROSTER_NAME_MAX_LENGTH}
        placeholder={label}
        faction={faction}
        limit={setup.limit}
        unitCount={offered?.units}
        modelCount={offered?.models}
        detachments={offered ? [offered] : []}
        setupBar={editable ? <PatrolSetupBar faction={faction} patrolName={offered?.name} onOpen={() => setEditing(true)} /> : undefined}
        actions={
          <RosterActionsMenu
            fixed
            editable={editable}
            locked={locked}
            guest={Boolean(guest)}
            signedIn={Boolean(me)}
            savedId={savedId}
            name={name || 'this list'}
            saving={saving}
            building
            hasUnits={Boolean(offered)}
            frozen
            pricing={false}
            ownsSaved={ownsSaved}
            archived={initial.archived}
            visibility={setup.visibility}
            variantCount={0}
            actions={actions}
            variantMenu={null}
            historyButton={null}
            onAsk={account.ask}
            onShare={() => setSharing(true)}
            onDelete={() => setDeleting(true)}
            onTestTargets={noop}
            onPlanDeployment={noop}
            onPhaseSheet={noop}
            onStats={noop}
            onReadOnlyMode={noop}
          />
        }
      />
      {patrol ? (
        <PatrolForce
          catalogueId={setup.catalogueId}
          units={patrolForce(patrol)}
          patrol={patrol}
          enhancement={
            editable ? (
              <EnhancementChoice catalogueId={setup.catalogueId} patrol={patrol} chosen={enhancement?.id} onChoose={choose} />
            ) : (
              <ChosenEnhancement catalogueId={setup.catalogueId} name={enhancement?.name} rule={enhancement?.rule} />
            )
          }
        />
      ) : (
        <RosterBody>
          <RosterUnits>
            {patrol === null ? (
              <p className="py-4 text-sm text-dim">
                This Combat Patrol is no longer in the army data.
                {editable ? ' Choose another at the top of the roster.' : ''}
              </p>
            ) : unread ? (
              <Problem error={unread} className="py-4" />
            ) : (
              <RosterUnitSkeleton rows={UNREAD_ROWS} layout="cards" />
            )}
          </RosterUnits>
        </RosterBody>
      )}
      {guest?.onSave ? (
        <footer className="sticky bottom-0 z-20 flex items-center gap-3 border-t border-edge bg-void px-4 py-2.5">
          <p className="min-w-0 flex-1 text-2xs text-dim">Kept on this device until you save it to an account.</p>
          <Button className="h-9 px-4.5 text-base" onClick={guest.onSave}>
            Save roster
          </Button>
        </footer>
      ) : null}
      {editing ? (
        <RosterSetupDialog
          mode="edit"
          open
          onOpenChange={setEditing}
          factionOptions={factionIndex?.factions ?? []}
          initialFaction={faction}
          value={{ ...setup, name }}
          hasUnits={false}
          namePlaceholder={label}
          onSave={({ name: nextName, ...next }: RosterSetup) => {
            setName(nextName)
            if (next.detachmentIds[0] !== setup.detachmentIds[0]) setPicks(startingPicks(next))
            setSetup(next)
            setEditing(false)
          }}
        />
      ) : null}
      <RosterShareDialog
        open={sharing}
        onClose={() => setSharing(false)}
        title={shownName || 'Roster'}
        visibility={setup.visibility}
        patrol
        onVisibility={ownsSaved ? (next) => next !== setup.visibility && actions.access.mutate(next) : undefined}
        choosing={actions.access.isPending ? actions.access.variables : null}
        visibilityError={actions.access.isError ? actions.access.error : undefined}
        link={savedId && origin ? `${origin}${path}` : null}
        onCopy={() => actions.share.mutate(setup.visibility === 'private')}
        copied={actions.share.data ?? null}
        copying={actions.share.isPending}
        copyProblem={actions.share.isError ? errorMessage(actions.share.error) : undefined}
        onExport={() => actions.take.mutate()}
        exporting={actions.take.isPending}
        onExchange={() => actions.exchange.mutate()}
        exchanging={actions.exchange.isPending}
        onPrint={() => window.print()}
        printDisabled={false}
        onLend={editable && guest ? () => account.ask('lend') : savedId && (editable || locked) ? () => setLending(true) : undefined}
      />
      <RosterExchangeDialog exchange={actions.exchangeCode} onClose={actions.closeExchange} />
      <RosterExportDialog exported={actions.exportText} onClose={actions.closeExport} />
      {account.prompt}
      {savedId && !guest ? <RosterLoanDialog rosterId={savedId} open={lending} onClose={() => setLending(false)} /> : null}
      <ConfirmDialog
        open={deleting}
        title={`Delete ${shownName || 'this roster'}?`}
        description="This removes the saved roster for good. Frozen copies in battles and hidden-list games are kept."
        cancel="Keep roster"
        confirm="Delete roster"
        pendingLabel="Deleting…"
        destructive
        pending={actions.removeRoster.isPending}
        error={actions.removeRoster.error}
        onClose={() => setDeleting(false)}
        onConfirm={() => actions.removeRoster.mutate()}
      />
    </RosterShell>
  )
}

const noop = () => {}
const UNREAD_ROWS = [0, 1, 2, 3]

function EnhancementChoice({
  catalogueId,
  patrol,
  chosen,
  onChoose,
}: {
  catalogueId: string
  patrol: CombatPatrol
  chosen: string | undefined
  onChoose: (id: string) => void
}) {
  const taken = patrol.enhancements.find((each) => each.id === chosen)
  return (
    <>
      {/* Paper has no choice to make, so it holds the one taken. */}
      {taken?.rule ? (
        <div className="hidden print:block">
          <ChosenEnhancement catalogueId={catalogueId} name={taken.name} rule={taken.rule} />
        </div>
      ) : null}
      <fieldset aria-label="Enhancement" className={`phone-bleed grid sm:grid-cols-2 sm:gap-x-4 ${taken?.rule ? 'print:hidden' : ''}`}>
        {patrol.enhancements.map((each) => (
          <div
            key={each.id}
            className={`relative border-b border-edge bleed-px-2 transition-colors ${each.id === chosen ? 'bg-parchment/6' : 'hover:bg-raised'}`}
          >
            {/* The press covers the row; the text over it lets one through, except on the rules it links. */}
            <button
              type="button"
              aria-pressed={each.id === chosen}
              onClick={() => onChoose(each.id)}
              className="flex min-h-12 w-full items-center gap-3 text-left text-sm font-medium text-bone after:absolute after:inset-0"
            >
              <ChoiceMark chosen={each.id === chosen} />
              {each.name}
            </button>
            {each.rule ? (
              <div className="pointer-events-none relative -mt-2 pb-3 pl-7 [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
                <EnhancementText catalogueId={catalogueId} rule={each.rule} />
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>
    </>
  )
}
