import { sameSet } from '../../../core/collections'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import {
  effectiveSealedEventAllowances,
  isTeamFormat,
  sealedEventFormat,
  sealedEventTableShape,
  SEALED_EVENT_DEFAULT_ROSTER_LIMIT,
} from '../../../core/sealedEvent'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog'
import { clockLimitLabel } from '../../components/ClockLimitChoice'
import { useMoment } from '../../dates'
import { createHiddenListGame, updateSealedEvent } from '../../functions'
import { sealedEventQuery, sealedEventReadsKey, sealedEventsQuery } from '../../queries'
import { sealedEventFormValid, SealedEventFormFields, type SealedEventFormValue } from './SealedEventForm'
import { eventLink, sealedEventAllowances, type SealedEvent } from './sealedEvent'
import { Problem } from '../../components/Problem'

type SealedEventSettingsMode = { kind: 'create'; groupToken: string } | { kind: 'edit'; token: string }

const SAVE = ['sealed-event-settings']

export function EditSealedEventDialog({ token, onClose }: { token: string; onClose: () => void }) {
  const saving = useIsMutating({ mutationKey: SAVE }) > 0
  return (
    <Dialog sheet="tall" open onOpenChange={(open) => !open && !saving && onClose()}>
      <CurrentSettings token={token} onClose={onClose} />
    </Dialog>
  )
}

/** Reads the game on every open, because the form keeps its starting values and a cached copy can predate the save that just closed. */
function CurrentSettings({ token, onClose }: { token: string; onClose: () => void }) {
  const { data: sealedEvent, isFetchedAfterMount } = useQuery({ ...sealedEventQuery(token), refetchOnMount: 'always' })
  if (sealedEvent && isFetchedAfterMount) return <SettingsForm token={token} sealedEvent={sealedEvent} onClose={onClose} />
  return (
    <DialogContent aria-busy size="md">
      <DialogHeader>
        <DialogTitle className="text-2xl">Edit hidden-list game</DialogTitle>
        <DialogDescription>Loading the hidden-list game’s current settings…</DialogDescription>
      </DialogHeader>
    </DialogContent>
  )
}

/** An older event's form starts from what it accepts in effect, and saving it unchanged leaves it unrecorded. */
const currentAllowances = (sealedEvent: SealedEvent) =>
  effectiveSealedEventAllowances(
    sealedEventTableShape(sealedEvent.format),
    sealedEvent.rosterLimit ?? SEALED_EVENT_DEFAULT_ROSTER_LIMIT,
    sealedEvent.allowances,
  )

/** The settings' fields and how to save them, for a dialog that frames them itself. */
export function useSealedEventSettings({
  mode,
  sealedEvent,
  onClose,
}: {
  mode: SealedEventSettingsMode
  sealedEvent: SealedEvent | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const moment = useMoment()
  const current = sealedEvent ? sealedEventTableShape(sealedEvent.format) : '1v1'
  const [value, setValue] = useState<SealedEventFormValue>(() => ({
    format: current,
    rosterLimit: sealedEvent?.rosterLimit ?? SEALED_EVENT_DEFAULT_ROSTER_LIMIT,
    allowances: sealedEvent ? [...currentAllowances(sealedEvent)] : [],
    pointsBudget: sealedEvent?.pointsBudget ?? null,
    soloPoints: sealedEvent?.soloPoints ?? null,
    allyPoints: sealedEvent?.allyPoints ?? null,
    sharedPoints: sealedEvent?.sharedPoints ?? false,
    playsAt: sealedEvent?.playsAt ?? null,
    sealBy: sealedEvent?.sealBy ?? null,
    clockLimitMinutes: sealedEvent?.clockLimitMinutes ?? null,
  }))
  const ruleLock = sealedEvent?.revealedAt ? 'The rosters are out; start a new hidden-list game to play a different format.' : null
  const shapeLock = sealedEvent?.entries.some((entry) => entry.submitted)
    ? `Format and size are locked now that a list is sealed. ${isTeamFormat(current) ? 'Points per army and house rules' : 'House rules'} can still change, as long as every sealed list still fits them.`
    : null
  const shapeChanged = value.format !== current || value.rosterLimit !== sealedEvent?.rosterLimit
  const ruleChanged =
    shapeChanged ||
    (sealedEvent !== null &&
      (!sameSet(value.allowances, currentAllowances(sealedEvent)) ||
        value.pointsBudget !== sealedEvent.pointsBudget ||
        value.soloPoints !== sealedEvent.soloPoints ||
        value.allyPoints !== sealedEvent.allyPoints ||
        value.sharedPoints !== sealedEvent.sharedPoints))
  const clearsAssignments =
    shapeChanged && sealedEvent?.entries.some((entry) => entry.teamId || (sealedEvent.format === '2v1' && entry.requiredLimit))

  const save = useMutation({
    mutationKey: SAVE,
    onMutate: () => {
      if (mode.kind === 'create') posthog.capture('sealed_event_creation_submitted', { format: value.format })
    },
    onError: () => {
      if (mode.kind === 'create') posthog.capture('sealed_event_creation_failed', { reason: 'request' })
    },
    mutationFn: async () => {
      const { format, rosterLimit, allowances, pointsBudget, soloPoints, allyPoints, sharedPoints, playsAt, sealBy, clockLimitMinutes } =
        value
      const schedule = { playsAt, sealBy }
      const points = { pointsBudget, soloPoints, allyPoints, sharedPoints }
      if (mode.kind === 'create')
        return createHiddenListGame({
          data: {
            groupToken: mode.groupToken,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            format,
            rosterLimit,
            allowances,
            ...points,
            schedule,
            clockLimitMinutes,
          },
        })
      await updateSealedEvent({
        data: {
          token: mode.token,
          schedule,
          clockLimitMinutes,
          ...(ruleLock || !ruleChanged ? {} : { rule: { format, rosterLimit, allowances, ...points } }),
        },
      })
      return null
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: sealedEventsQuery().queryKey }),
        sealedEvent ? queryClient.invalidateQueries({ queryKey: sealedEventReadsKey(sealedEvent.token) }) : null,
      ]),
    onSuccess: async (created) => {
      onClose()
      if (created && mode.kind === 'create') await navigate(eventLink({ token: created.token, group: { token: mode.groupToken } }))
    },
  })

  return {
    save,
    valid: sealedEventFormValid(value),
    /** How it is set, in a line. */
    summary: [
      sealedEventFormat(value),
      sealedEventAllowances(value),
      value.playsAt && `Played ${moment(value.playsAt)}`,
      value.sealBy && `Lists due ${moment(value.sealBy)}`,
      value.clockLimitMinutes && clockLimitLabel(value.clockLimitMinutes),
    ]
      .filter(Boolean)
      .join(' · '),
    fields: (
      <>
        <SealedEventFormFields
          idPrefix={`${mode.kind}-sealed-event`}
          value={value}
          ruleLock={ruleLock}
          shapeLock={shapeLock}
          disabled={save.isPending}
          onChange={setValue}
        />
        {clearsAssignments ? <p className="text-xs text-parchment">Changing the format clears every seat players have taken.</p> : null}
      </>
    ),
    /** A save under way or refused, which shows even while the fields are folded. */
    status: (
      <>
        {save.isPending ? <output className="sr-only">{mode.kind === 'create' ? 'Starting…' : 'Saving…'}</output> : null}
        {save.error ? <Problem error={save.error} /> : null}
      </>
    ),
  }
}

function SettingsForm({ token, sealedEvent, onClose }: { token: string; sealedEvent: SealedEvent; onClose: () => void }) {
  const { save, valid, fields, status } = useSealedEventSettings({ mode: { kind: 'edit', token }, sealedEvent, onClose })
  return (
    <DialogContent showCloseButton={!save.isPending} aria-busy={save.isPending} size="md">
      <DialogHeader>
        <DialogTitle className="text-2xl">Edit hidden-list game</DialogTitle>
        <DialogDescription>Applies from now on. Nothing already sealed or played changes.</DialogDescription>
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate()
        }}
      >
        <DialogBody>
          {fields}
          {status}
        </DialogBody>
        <DialogFooter>
          <DialogClose disabled={save.isPending} render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button type="submit" disabled={save.isPending || !valid}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
