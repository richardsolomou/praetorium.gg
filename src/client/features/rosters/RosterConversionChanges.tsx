import { useQuery } from '@tanstack/react-query'
import { Fragment } from 'react'
import type { RosterConversionRecord } from '../../../core/rosterConversions'
import { rosterConversionQuery } from '../../queries'
import { countLabel } from '../../text'

const NAMED = 5

type Conversion = RosterConversionRecord & { convertedAt: number }
/** A run of the line, and the pick whose card it selects. */
type Part = { text: string; pick?: number }

/** A unit's name as its owner: a plural name such as Custodian Wardens takes the apostrophe alone. */
const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`)

/** The line speaks for the list as the move left it, so a save since then retires it. */
export const conversionShown = (conversion: Pick<Conversion, 'convertedAt'>, savedAt: number | undefined) =>
  savedAt === undefined || savedAt <= conversion.convertedAt

/** The pick a record names, by the key the list's pick had when it opened; scaffold: the recorded position. */
export const conversionPick = (_picks: readonly { key: number }[], key: number, _takenIn: number): number | undefined => key

/** What the line reads from the list as it is now. */
type LineContext = {
  rulesVersion: string
  /** The name of the unit at a recorded pick, while the list still holds it. */
  unitName: (pick: number) => string | undefined
  /** A force disposition's name, where the list's faction still has it. */
  dispositionName: (id: string) => string | undefined
  /** The name the list's price gives a saved datasheet it can no longer build. */
  retiredName: (entryId: string) => string | undefined
  /** The force disposition the list plays now and the ones it may choose, as its header reads them; undefined until priced. */
  playing?: { disposition: string | null; choices: readonly string[] }
}

/**
 * What the move changed: things to choose again, a cleared force disposition, then each kept unit whose points changed.
 * A unit no longer available is named only, as it has no card to open; an Enhancement, wargear or the Warlord opens the
 * card of the unit holding it. Units that kept the loadout they were built with (`carried`) are left out.
 */
export function conversionLine(conversion: Conversion, { rulesVersion, unitName, dispositionName, playing }: LineContext): Part[] {
  const { units, enhancements, wargear, detachments, warlord } = conversion.repick
  const onCard = (pick: number, text: string): Part => (unitName(pick) ? { text, pick } : { text })
  const held = (pick: number, name: string) => {
    const holder = unitName(pick)
    return holder ? { text: `${possessive(holder)} ${name}`, pick } : { text: name }
  }
  const repick: Part[] = [
    ...units.map(({ name }) => ({ text: name })),
    ...enhancements.map(({ pick, name }) => held(pick, name)),
    ...wargear.map(({ pick, name }) => onCard(pick, `${possessive(unitName(pick) ?? name)} wargear`)),
    ...detachments.map(({ name }) => ({ text: name })),
    ...(warlord ? [onCard(warlord.pick, `Warlord (${warlord.name})`)] : []),
  ]
  const points = conversion.points.map(
    ({ name, models, before, after }) => `${name} ${countLabel(models, 'model')} ${before} → ${after} pts`,
  )
  // One cap across both lists: what to pick again comes first, and the count follows whatever was named last.
  const namedRepick = repick.slice(0, NAMED)
  const namedPoints = points.slice(0, NAMED - namedRepick.length)
  const more = repick.length + points.length - namedRepick.length - namedPoints.length
  const { dispositionBefore } = conversion
  // A Detachment offering one force disposition plays it when the list stores none, as the header shows it.
  const dispositionNow = playing === undefined ? undefined : (conversion.dispositionAfter ?? playing.disposition)
  const disposition = (id: string | null) => (id ? (dispositionName(id) ?? id) : 'none')
  const line: Part[] = [{ text: `Moved to ${rulesVersion}.` }]
  if (namedRepick.length) {
    line.push({ text: ' Re-pick: ' })
    namedRepick.forEach((part, at) => line.push(...(at ? [{ text: ', ' }] : []), part))
    line.push({ text: more > 0 && !namedPoints.length ? `, and ${more} more.` : '.' })
  }
  if (dispositionNow !== undefined && dispositionBefore !== dispositionNow)
    line.push({ text: ` Force disposition: ${disposition(dispositionBefore)} → ${disposition(dispositionNow)}.` })
  if (namedPoints.length) line.push({ text: ` ${namedPoints.join('; ')}${more > 0 ? `; and ${more} more` : ''}.` })
  return line.length > 1 ? line : []
}

/** What moving this list from a retired rules version changed, until the list is next saved. */
export function RosterConversionChanges({
  rosterId,
  savedAt,
  rulesVersion,
  unitName,
  dispositionName,
  appliedDisposition,
  onSelectUnit,
}: {
  rosterId: string
  /** When the list as opened was saved. */
  savedAt: number | undefined
  rulesVersion: string
  unitName: (pick: number) => string | undefined
  /** A force disposition's name, from the ID the list stores. */
  dispositionName: (id: string) => string
  /** The force disposition the list plays now, as its header reads it; undefined until the list is priced. */
  appliedDisposition: string | null | undefined
  onSelectUnit: (pick: number) => void
}) {
  const { data: conversion } = useQuery(rosterConversionQuery(rosterId))
  if (!conversion || !conversionShown(conversion, savedAt)) return null
  const line = conversionLine(conversion, {
    rulesVersion,
    unitName,
    dispositionName,
    retiredName: () => undefined,
    playing: appliedDisposition === undefined ? undefined : { disposition: appliedDisposition, choices: [] },
  })
  if (!line.length) return null
  // Each run is keyed by where it starts in the line's text, as separators repeat.
  const starts = line.map((_part, at) => line.slice(0, at).reduce((length, before) => length + before.text.length, 0))
  return (
    <p data-roster-conversion className="mt-1 text-xs text-discarded">
      {line.map((part, at) => (
        <Fragment key={starts[at]}>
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
