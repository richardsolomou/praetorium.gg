import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { SectionHeading } from '../../components/SectionHeading'
import type { OnboardingTarget } from '../../onboardingTargets'
import { nameColour } from '../../playerName'

export type Person = { id: string; name: string; image?: string | null }

/** Only the pressed row waits: one mutation serves every row in its list. */
export const inFlight = (mutation: { isPending: boolean; variables: string | undefined }) =>
  mutation.isPending ? (mutation.variables ?? null) : null

export function People({
  title,
  people,
  action,
  onboarding,
  className,
  pendingId,
  onAction,
  secondaryAction,
  onSecondaryAction,
}: {
  title: string
  people: Person[]
  action: string
  onboarding?: OnboardingTarget
  className?: string
  pendingId: string | null
  onAction: (person: Person) => void
  secondaryAction?: string
  onSecondaryAction?: (person: Person) => void
}) {
  return (
    <section data-onboarding={onboarding} className={className}>
      <SectionHeading title={title} count={people.length} className="bleed-px-0" />
      <div className="mt-1 phone-bleed border-t border-edge">
        {people.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            action={action}
            pending={pendingId === person.id}
            onAction={() => onAction(person)}
            secondaryAction={secondaryAction}
            onSecondaryAction={onSecondaryAction ? () => onSecondaryAction(person) : undefined}
          />
        ))}
      </div>
    </section>
  )
}

export function PersonRowSkeleton() {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-edge bleed-px-1 py-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <Skeleton className="size-9 rounded-full" />
        <Skeleton className="h-4 w-32" />
      </div>
      <Skeleton className="h-8 w-24" />
    </div>
  )
}

export function PersonRow({
  person,
  action,
  pending,
  onAction,
  secondaryAction,
  onSecondaryAction,
}: {
  person: Person
  action: string
  pending: boolean
  onAction: () => void
  secondaryAction?: string
  onSecondaryAction?: () => void
}) {
  return (
    <div data-person={person.name} className="flex items-center justify-between gap-3 border-b border-edge bleed-px-1 py-2.5">
      <Link to="/users/$userId" params={{ userId: person.id }} className="flex min-w-0 items-center gap-3 hover:text-info">
        <PlayerAvatar name={person.name} image={person.image} className="size-9 text-xs" />
        <span className="truncate font-semibold" style={nameColour(person)}>
          {person.name}
        </span>
      </Link>
      <span className="flex shrink-0 gap-1">
        <Button variant="outline" size="sm" disabled={pending} onClick={onAction}>
          {action}
        </Button>
        {secondaryAction ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={onSecondaryAction}>
            {secondaryAction}
          </Button>
        ) : null}
      </span>
    </div>
  )
}
