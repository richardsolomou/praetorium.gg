import { useQuery } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import type { RosterConversionRecord } from '../../../core/rosterConversions'
import { rosterConversionQuery } from '../../queries'
import { countLabel } from '../../text'
import { RETIRED_DATASHEET_NAME } from '../../../shared/retiredDatasheet'

const NAMED = 5
const RETIRED_UNIT = 'a retired unit'
const UNNAMED_UNIT = 'an unnamed unit'

type Conversion = RosterConversionRecord & { convertedAt: number }
/** A run of the line, and the pick whose card it selects. */
type Part = { text: string; pick?: number }

/** A unit's name as its owner: a plural name such as Custodian Wardens takes the apostrophe alone. */
const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`)

/** An older row predates the move, and a newer one has been saved since. */
export const conversionShown = (conversion: Pick<Conversion, 'convertedAt'>, savedAt: number | undefined) =>
  savedAt === conversion.convertedAt

/**
 * The record counts picks as the list opened, so each is found by the session key its pick was given then, and nothing
 * is once a list is taken in whole (`takenIn`).
 */
export function conversionPick(picks: readonly { key: number }[], key: number, takenIn: number) {
  if (takenIn) return undefined
  const at = picks.findIndex((pick) => pick.key === key)
  return at < 0 ? undefined : at
}

/**
 * The session's own saves keep the adopted row's date; taking in a row it did not save (`takenIn`) ends it, as nothing
 * then says the list is as the move left it.
 */
export function useConversionRow(updatedAt: number | undefined, takenIn: number) {
  const [adopted] = useState(updatedAt)
  return takenIn ? undefined : adopted
}

/** What the line reads from the list as it is now. */
export type LineContext = {
  rulesVersion: string
  unitName: (pick: number) => string | undefined
  /** Whether a recorded pick still has a priced card to open. */
  hasCard: (pick: number) => boolean
  /** A force disposition's name, where the list's faction still has it. */
  dispositionName: (id: string) => string | undefined
  /** The name the list's price gives a saved datasheet it can no longer build. */
  retiredName: (entryId: string) => string | undefined
  /** The force disposition the list plays now and the ones it may choose, as its header reads them; undefined until priced. */
  playing?: { disposition: string | null; choices: readonly string[] }
}

/**
 * Things to choose again come first, then a cleared force disposition, then each kept unit whose points changed; units
 * that kept their loadout (`carried`) are left out.
 */
export function conversionLine(
  conversion: Conversion,
  { rulesVersion, unitName, hasCard, dispositionName, retiredName, playing }: LineContext,
): Part[] {
  const { units, enhancements, wargear, detachments, warlord } = conversion.repick
  // The writer stores no name where the retired rules could not name a datasheet, so the list's price is asked, which
  // may only echo the ID back.
  const unit = ({ name, entryId }: { name?: string; entryId?: string }) => {
    if (name) return name
    const priced = entryId && retiredName(entryId)
    // Pricing's own placeholder starts an error; mid-line the unit is said in the line's words.
    return priced && priced !== entryId && priced !== RETIRED_DATASHEET_NAME ? priced : RETIRED_UNIT
  }
  // A force disposition the faction no longer names comes back as its own ID, which is never printed.
  const dispositionNamed = (id: string) => {
    const shown = dispositionName(id)
    return shown && shown !== id ? shown : undefined
  }
  // A recorded pick opens its card while the list still prices one there, named or not.
  const onCard = (pick: number, text: string): Part => (hasCard(pick) ? { text, pick } : { text })
  const unnamed = (pick: number) => (hasCard(pick) ? UNNAMED_UNIT : RETIRED_UNIT)
  const held = (pick: number, name: string | undefined) => {
    if (!hasCard(pick)) return { text: name ?? 'a retired Enhancement' }
    return { text: `${possessive(unitName(pick) ?? UNNAMED_UNIT)} ${name ?? 'Enhancement'}`, pick }
  }
  const repick: Part[] = [
    ...units.map((entry) => ({ text: unit(entry) })),
    ...enhancements.map(({ pick, name }) => held(pick, name)),
    ...wargear.map(({ pick, name }) => onCard(pick, `${possessive(unitName(pick) ?? name ?? unnamed(pick))} wargear`)),
    ...detachments.map(({ name }) => ({ text: name ?? 'a retired Detachment' })),
    ...(warlord ? [onCard(warlord.pick, `Warlord (${warlord.name ?? unitName(warlord.pick) ?? unnamed(warlord.pick)})`)] : []),
  ]
  const points = conversion.points.map(
    ({ pick, name, models, before, after }) =>
      `${name ?? unitName(pick) ?? unnamed(pick)} ${countLabel(models, 'model')} ${before} → ${after} pts`,
  )
  // One cap across both lists: what to pick again comes first, and the count follows whatever was named last.
  const namedRepick = repick.slice(0, NAMED)
  const namedPoints = points.slice(0, NAMED - namedRepick.length)
  const more = repick.length + points.length - namedRepick.length - namedPoints.length
  const line: Part[] = [{ text: `Moved to ${rulesVersion}.` }]
  if (namedRepick.length) {
    line.push({ text: ' Re-pick: ' })
    namedRepick.forEach((part, at) => line.push(...(at ? [{ text: ', ' }] : []), part))
    line.push({ text: more > 0 && !namedPoints.length ? `, and ${more} more.` : '.' })
  }
  // Two stored blanks say nothing, whatever either version played by default, so only a change the record holds is told.
  const { dispositionBefore, dispositionAfter } = conversion
  if (playing && dispositionBefore !== dispositionAfter && playing.disposition !== dispositionBefore) {
    const now = playing.disposition
    const before = dispositionBefore ? (dispositionNamed(dispositionBefore) ?? 'a retired force disposition') : 'none'
    const after = now ? (dispositionNamed(now) ?? 'an unnamed force disposition') : playing.choices.length > 1 ? 'none chosen' : 'none'
    line.push({ text: ` Force disposition: ${before} → ${after}.` })
  }
  if (namedPoints.length) line.push({ text: ` ${namedPoints.join('; ')}${more > 0 ? `; and ${more} more` : ''}.` })
  return line.length > 1 ? line : []
}

/** What moving this list from a retired rules version changed, until the list is next saved. */
export function RosterConversionChanges({
  rosterId,
  savedAt,
  onSelectUnit,
  ...context
}: LineContext & {
  rosterId: string
  /** When the list as opened was saved. */
  savedAt: number | undefined
  /** Opens the card of the unit at a recorded pick. */
  onSelectUnit: (pick: number) => void
}) {
  const { data: conversion } = useQuery(rosterConversionQuery(rosterId))
  if (!conversion || !conversionShown(conversion, savedAt)) return null
  const line = conversionLine(conversion, context)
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
