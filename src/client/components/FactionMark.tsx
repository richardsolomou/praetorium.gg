import type { CSSProperties } from 'react'
import type { CatalogueEdition } from '../../core/catalogueEdition'
import { factionColour } from '../../core/factionColours'
import { RulesVersionBadge } from './RulesVersionBadge'

export type FactionPresentation = {
  slug: string
  displayName: string
  icon: string | null
  edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status' | 'description'> | null
}

export function FactionMark({
  faction,
  edition = faction.edition,
  size = 'md',
  className,
  colour = factionColour(faction.slug, faction.displayName),
  art = false,
}: {
  faction: FactionPresentation
  edition?: FactionPresentation['edition']
  size?: 'sm' | 'md' | 'lg'
  className?: string
  colour?: string
  /** Drawn faint behind something, where it doesn't name the faction. */
  art?: boolean
}) {
  const { slug: id, icon } = faction
  const mask = icon ? `url(${JSON.stringify(icon)})` : undefined
  const style = {
    backgroundColor: colour,
    maskImage: mask,
    WebkitMaskImage: mask,
    maskPosition: 'center',
    WebkitMaskPosition: 'center',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
    maskSize: 'contain',
    WebkitMaskSize: 'contain',
    clipPath: icon ? undefined : 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
  } as CSSProperties

  const mark = (
    <span
      aria-hidden
      data-faction-mark={art ? undefined : id}
      style={style}
      className={`${className ?? (size === 'lg' ? 'size-14' : size === 'sm' ? 'size-5' : 'size-9')} inline-block shrink-0`}
    />
  )
  return edition ? (
    <span className="relative inline-flex shrink-0">
      {mark}
      <RulesVersionBadge edition={edition} />
    </span>
  ) : (
    mark
  )
}

export function FactionLabel({
  faction,
  chip = false,
  edition = faction.edition,
}: {
  faction: FactionPresentation
  chip?: boolean
  edition?: FactionPresentation['edition']
}) {
  return (
    <span
      className={`inline-flex min-w-0 items-center gap-1.5 ${chip ? 'chip' : ''}`}
      style={chip ? { borderColor: factionColour(faction.slug, faction.displayName) } : undefined}
    >
      <FactionMark faction={faction} edition={edition} size="sm" />
      <span className="truncate">{faction.displayName}</span>
    </span>
  )
}
