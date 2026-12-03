import { useQuery } from '@tanstack/react-query'
import { Fragment } from 'react'
import type { RosterConversionRecord } from '../../../core/rosterConversions'
import { rosterConversionQuery } from '../../queries'

const NAMED = 5

type Conversion = RosterConversionRecord & { convertedAt: number }
/** A run of the line, and the pick whose card it selects. */
type Part = { text: string; pick?: number }

/** The line speaks for the list as the move left it, so a save since then retires it. */
export const conversionShown = (conversion: Pick<Conversion, 'convertedAt'>, savedAt: number | undefined) =>
  savedAt === undefined || savedAt <= conversion.convertedAt

/**
 * What the move changed, things to choose again first: units no longer available by name, as they have no card to open,
 * and an Enhancement or the Warlord by the card of the unit that holds it.
 */
export function conversionLine(
  conversion: Conversion,
  {
    rulesVersion,
    unitName,
  }: { rulesVersion: string; unitName: (pick: number) => string | undefined; dispositionName: (id: string) => string },
): Part[] {
  const { units, enhancements, detachments, warlord } = conversion.repick
  const held = (pick: number, name: string) => {
    const holder = unitName(pick)
    return holder ? { text: `${holder}’s ${name}`, pick } : { text: name }
  }
  const repick: Part[] = [
    ...units.map(({ name }) => ({ text: name })),
    ...enhancements.map(({ pick, name }) => held(pick, name)),
    ...detachments.map(({ name }) => ({ text: name })),
    ...(warlord ? [{ text: `Warlord (${warlord.name})`, ...(unitName(warlord.pick) ? { pick: warlord.pick } : {}) }] : []),
  ]
  const named = repick.slice(0, NAMED)
  const more = repick.length - named.length
  const { dispositionBefore, dispositionAfter, pointsBefore, pointsAfter } = conversion
  const line: Part[] = [{ text: `Moved to ${rulesVersion}.` }]
  if (named.length) {
    line.push({ text: ' Re-pick: ' })
    named.forEach((part, at) => line.push(...(at ? [{ text: ', ' }] : []), part))
    line.push({ text: more > 0 ? `, and ${more} more.` : '.' })
  }
  if (dispositionBefore !== dispositionAfter)
    line.push({ text: ` Force disposition: ${dispositionBefore ?? 'none'} → ${dispositionAfter ?? 'none'}.` })
  if (pointsBefore !== pointsAfter) line.push({ text: ` Points: ${pointsBefore} → ${pointsAfter}.` })
  return line.length > 1 ? line : []
}

/** What moving this list from a retired rules version changed, until the list is next saved. */
export function RosterConversionChanges({
  rosterId,
  savedAt,
  rulesVersion,
  unitName,
  onSelectUnit,
}: {
  rosterId: string
  /** When the list as opened was saved. */
  savedAt: number | undefined
  rulesVersion: string
  unitName: (pick: number) => string | undefined
  onSelectUnit: (pick: number) => void
}) {
  const { data: conversion } = useQuery(rosterConversionQuery(rosterId))
  if (!conversion || !conversionShown(conversion, savedAt)) return null
  const line = conversionLine(conversion, { rulesVersion, unitName, dispositionName: (id) => id })
  if (!line.length) return null
  return (
    <p data-roster-conversion className="mt-1 text-xs text-discarded">
      {line.map((part, at) => (
        <Fragment key={at}>
          {part.pick === undefined ? (
            part.text
          ) : (
            <button type="button" className="underline hover:text-bone" onClick={() => onSelectUnit(part.pick!)}>
              {part.text}
            </button>
          )}
        </Fragment>
      ))}
    </p>
  )
}
