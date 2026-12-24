import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ROSTER_NAME_MAX_LENGTH } from '../../../core/battle'
import {
  type CombatPatrol,
  patrolEnhancement,
  patrolIdOf,
  patrolModels,
  patrolPick,
  patrolWargear,
  startingPicks,
} from '../../../core/combatPatrol'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { errorMessage } from '../../queryClient'
import { factionIndexQuery, factionQuery, meQuery } from '../../queries'
import { useOrigin } from '../../useOrigin'
import { useAccountPrompt } from './AccountPrompt'
import { ChoiceMark } from './ArmyChoiceFields'
import { Pane } from './builder/Pane'
import { Section } from './builder/Section'
import { UnitCard } from './builder/UnitCard'
import type { ListBuilder } from './ListBuilder'
import { RosterActionsMenu } from './RosterActionsMenu'
import { RosterExchangeDialog } from './RosterExchangeDialog'
import { RosterExportDialog } from './RosterExportDialog'
import { RosterBody, RosterHeader, RosterOutline, RosterShell, RosterUnits } from './RosterPresentation'
import { type RosterSetup, RosterSetupDialog } from './RosterSetupDialog'
import { RosterShareDialog } from './RosterShareDialog'
import { rosterSetupOf } from './rosterDraft'
import { useRosterActions } from './useRosterActions'
import { useRosterAutosave } from './useRosterAutosave'
import { RosterLoanDialog } from './RosterLoanDialog'

/**
 * A Combat Patrol: a fixed force, so its units open filled in and locked, and only its Enhancement is the player's to change.
 */
export function PatrolRoster({
  prep,
  initial,
  initialFaction,
  editable = true,
  locked = false,
  guest,
  fielded = false,
}: ComponentProps<typeof ListBuilder>) {
  const { data: me } = useQuery(meQuery())
  const { data: factionIndex } = useQuery(factionIndexQuery())
  const [{ name: openedName, ...openedSetup }] = useState(() => rosterSetupOf(initial))
  const [name, setName] = useState(openedName)
  const [setup, setSetup] = useState(openedSetup)
  const [picks, setPicks] = useState(initial.picks)
  const [open, setOpen] = useState<number | null>(null)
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
  const patrol = faction?.patrols?.find((candidate) => candidate.id === patrolIdOf(setup))
  const label = patrol?.name ?? ''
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
  if (!faction) return <RosterOutline editable={false} guest={Boolean(guest)} />
  const enhancement = patrol && patrolEnhancement(patrol, picks)
  const ownsSaved = Boolean(savedId) && !fielded && ((editable && !guest) || locked)
  const choose = (id: string) => patrol && setPicks([patrolPick(patrol.id, id)])
  const unit = open === null ? undefined : patrol?.units[open]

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
        unitCount={patrol?.units.length}
        modelCount={patrol?.units.reduce((total, each) => total + patrolModels(each), 0)}
        detachments={patrol ? [{ id: patrol.id, name: patrol.name }] : []}
        actions={
          <RosterActionsMenu
            fixed
            editable={editable}
            locked={locked}
            guest={Boolean(guest)}
            signedIn={Boolean(me)}
            savedId={savedId}
            saving={saving}
            building
            hasUnits={Boolean(patrol)}
            frozen
            pricing={false}
            hasAttachedUnits={false}
            arrangement="role"
            layout="cards"
            compactLoadout={false}
            ownsSaved={ownsSaved}
            archived={initial.archived}
            visibility={setup.visibility}
            variantCount={0}
            actions={actions}
            variantMenu={null}
            onAsk={account.ask}
            onSetup={() => setEditing(true)}
            onShare={() => setSharing(true)}
            onLend={() => setLending(true)}
            onDelete={() => setDeleting(true)}
            onTestTargets={noop}
            onPlanDeployment={noop}
            onPhaseSheet={noop}
            onStats={noop}
            onReadOnlyMode={noop}
          />
        }
      />
      <RosterBody>
        <RosterUnits>
          {patrol ? (
            <>
              <EnhancementSection>
                <EnhancementChoice patrol={patrol} chosen={enhancement?.id} editable={editable} onChoose={choose} />
              </EnhancementSection>
              <Section title="Units" count={patrol.units.length}>
                <div className="phone-bleed">
                  {patrol.units.map((each, at) => (
                    <UnitCard
                      key={each.id}
                      unit={{
                        entryId: each.id,
                        name: each.name,
                        modelCount: patrolModels(each),
                        wargear: patrolWargear(each),
                        attachment: null,
                        enhancements: [],
                        upgrades: [],
                      }}
                      warlord={each.warlord}
                      editable={false}
                      selected={open === at}
                      onSelect={() => setOpen(at)}
                    />
                  ))}
                </div>
              </Section>
            </>
          ) : (
            <p className="py-4 text-sm text-dim">
              This Combat Patrol is no longer in the army data.
              {editable ? ' Choose another with Edit roster setup.' : ''}
            </p>
          )}
        </RosterUnits>
        <Pane variant="loadout" threeColumn={false} open={open !== null} title={unit?.name ?? 'Unit'} onClose={() => setOpen(null)}>
          {unit ? (
            <div className="px-3 pb-3 [--gutter:--spacing(3)]">
              {unit.models.map((model) => (
                <Section key={model.name} title={model.name} count={model.count}>
                  <ul className="space-y-0.5 text-sm text-dim">
                    {model.wargear.map((item) => (
                      <li key={item.name}>
                        {item.count > 1 ? <span className="readout">{item.count}x </span> : null}
                        {item.name}
                      </li>
                    ))}
                  </ul>
                </Section>
              ))}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center p-6">
              <p className="max-w-52 text-center text-xs text-faint">Select a unit from the roster to see its loadout.</p>
            </div>
          )}
        </Pane>
      </RosterBody>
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
      />
      <RosterExchangeDialog exchange={actions.exchangeCode} onClose={actions.closeExchange} />
      <RosterExportDialog exported={actions.exportText} onClose={actions.closeExport} />
      {account.prompt}
      {savedId && !guest ? <RosterLoanDialog rosterId={savedId} open={lending} onClose={() => setLending(false)} /> : null}
      <ConfirmDialog
        open={deleting}
        title={`Delete ${shownName || 'this roster'}?`}
        description="This removes the saved roster for good. Frozen copies in battles and tournaments are kept."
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

/** Headed as the list's shelves are, without their count, since a patrol always has one. */
const EnhancementSection = ({ children }: { children: ReactNode }) => (
  <section>
    <h2 className="phone-bleed bleed-px-0 border-b border-parchment/60 pt-3 pb-1.5 font-display text-xl leading-tight font-bold text-bone max-sm:w-auto">
      Enhancement
    </h2>
    <div className="pb-1">{children}</div>
  </section>
)

function EnhancementChoice({
  patrol,
  chosen,
  editable,
  onChoose,
}: {
  patrol: CombatPatrol
  chosen: string | undefined
  editable: boolean
  onChoose: (id: string) => void
}) {
  if (!editable)
    return <p className="py-1 text-sm font-semibold text-achieved">{patrol.enhancements.find((each) => each.id === chosen)?.name}</p>
  return (
    <fieldset aria-label="Enhancement" className="phone-bleed grid sm:grid-cols-2 sm:gap-x-4">
      {patrol.enhancements.map((each) => (
        <button
          key={each.id}
          type="button"
          aria-pressed={each.id === chosen}
          onClick={() => onChoose(each.id)}
          className={`flex min-h-12 items-center gap-3 border-b border-edge bleed-px-2 text-left text-sm font-medium text-bone transition-colors ${each.id === chosen ? 'bg-parchment/6' : 'hover:bg-raised'}`}
        >
          <ChoiceMark chosen={each.id === chosen} />
          {each.name}
        </button>
      ))}
    </fieldset>
  )
}
