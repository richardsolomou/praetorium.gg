import { sameMissionId } from '../../../../core/legacyIds'
import { Button } from '@/components/ui/button'
import { primaryUnapplied, PrimaryTwistNote, type Twist, TwistInfo } from '../MissionTwist'
import type { PrimaryReplacement } from '../../../../contracts/missions'
import { CHOOSABLE, CHOSEN, SelectRandom, SetupNote } from './chrome'

/** Offer only twists printed by the pack, including “No twist”; each option’s rule text is available before selection. */
export function TwistChoice({
  twists,
  chosenId,
  primaryId,
  twistPrimaries,
  disabled,
  primaryName,
  onChoose,
  onChoosePrimary,
}: {
  twists: readonly Twist[]
  chosenId: string | null
  /** The primary both sides play under a twist that gives them one. */
  primaryId: string | null
  /** Whether the battle applies its twist's primaries, which one set up before Praetorium did keeps off. */
  twistPrimaries: boolean
  disabled: boolean
  primaryName: (id: string) => string | undefined
  onChoose: (id: string | null) => void
  onChoosePrimary: (id: string) => void
}) {
  const chosen = twists.find((twist) => sameMissionId(twist.id, chosenId))

  return (
    <fieldset>
      <legend className="text-sm font-medium text-dim">
        Mission twist <span className="text-faint">· optional</span>
      </legend>
      <div className="mt-1 grid gap-2 sm:grid-cols-3">
        <Button
          variant="outline"
          aria-pressed={chosenId === null}
          disabled={disabled}
          className={`h-auto justify-start px-3 py-2 text-left text-sm font-medium whitespace-normal ${
            chosenId === null ? CHOSEN : CHOOSABLE
          }`}
          onClick={() => onChoose(null)}
        >
          No twist
        </Button>
        {twists.map((twist) => (
          // The mark that reads it is its own control beside the one that picks it,
          // so a press to find out what a twist does is never a press that takes it.
          <div key={twist.id} className="relative">
            <Button
              variant="outline"
              aria-pressed={sameMissionId(chosenId, twist.id)}
              disabled={disabled}
              className={`h-auto w-full justify-start py-2 pr-9 pl-3 text-left text-sm font-medium whitespace-normal ${
                sameMissionId(chosenId, twist.id) ? CHOSEN : CHOOSABLE
              }`}
              onClick={() => onChoose(twist.id)}
            >
              {twist.name}
            </Button>
            <TwistInfo twist={twist} />
          </div>
        ))}
      </div>
      {/*
       * Said plainly, and said again on the twist it is about: what a twist changes is
       * the table's to play, and a twist that rewrites the primaries is one this app
       * will go on contradicting for the whole battle if nobody is told.
       */}
      <SetupNote className="mt-3">
        A twist is played at the table. Praetorium records which one is in play and shows what it says. Apart from a twist that gives the
        players another primary, it doesn’t change the missions, cards or caps it tracks.
      </SetupNote>
      {chosen && primaryUnapplied(chosen, twistPrimaries) ? <PrimaryTwistNote twist={chosen} className="mt-2" /> : null}
      {chosen?.replacesPrimary?.with === 'shared' ? (
        <SharedPrimaryChoice
          replacement={chosen.replacesPrimary}
          chosenId={primaryId}
          disabled={disabled}
          primaryName={primaryName}
          onChoose={onChoosePrimary}
        />
      ) : null}
    </fieldset>
  )
}

/** The one primary a twist gives both sides, which the table agrees on or rolls for: each card names the faces that select it. */
function SharedPrimaryChoice({
  replacement,
  chosenId,
  disabled,
  primaryName,
  onChoose,
}: {
  replacement: Extract<PrimaryReplacement, { with: 'shared' }>
  chosenId: string | null
  disabled: boolean
  primaryName: (id: string) => string | undefined
  onChoose: (id: string) => void
}) {
  const { roll } = replacement
  const faces = (id: string) => roll.results.filter((result) => sameMissionId(result.primary, id)).map((result) => result.roll)
  const reroll = roll.reroll.length ? `, re-rolling a ${roll.reroll.join(' or ')}` : ''
  return (
    <fieldset className="mt-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <legend className="text-sm font-medium text-dim">Primary for both sides</legend>
          <p className="mt-0.5 text-xs text-dim">
            {replacement.agreement ? 'Agree on one, or roll' : 'Roll'} a {roll.die}
            {reroll}.
          </p>
        </div>
        {/* One option per face the die gives a primary on, so the spare faces it re-rolls weigh nothing. */}
        <SelectRandom options={roll.results.map((result) => result.primary)} disabled={disabled} onSelect={onChoose} />
      </div>
      <div className="mt-1 grid gap-2 sm:grid-cols-3">
        {replacement.candidates.map((id) => {
          const chosen = sameMissionId(chosenId, id)
          const rolled = faces(id)
          return (
            <Button
              key={id}
              variant="outline"
              aria-pressed={chosen}
              disabled={disabled}
              className={`h-auto justify-between gap-2 px-3 py-2 text-left text-sm font-medium whitespace-normal ${chosen ? CHOSEN : CHOOSABLE}`}
              onClick={() => onChoose(id)}
            >
              <span>{primaryName(id) ?? id}</span>
              {rolled.length ? (
                <span className="shrink-0 text-xs font-normal text-dim tabular-nums">
                  <span className="sr-only">Roll </span>
                  {rolled.join(', ')}
                </span>
              ) : null}
            </Button>
          )
        })}
      </div>
    </fieldset>
  )
}
