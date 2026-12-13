/**
 * What a link preview image shows, already worded for a reader with no account.
 *
 * Built by the same functions that write the page's own metadata, so the picture a
 * chat unfurls and the title beneath it cannot describe two different things.
 */
/** A faction as a card draws it: its colour, and its icon as an SVG data URL where the instance has one. */
export type PreviewFaction = { colour: string; icon: string | null }

export type PreviewCard =
  | { kind: 'site'; title: string; description: string }
  | {
      kind: 'battle'
      /** Setting up, Live or Finished, in the words every battle list uses. */
      stage: string
      /** The round and phase, or how the battle ended. */
      status: string | null
      /** In side order; a score is absent while the table is still being set. A colour is absent while a side is still empty. */
      sides: {
        score: number | null
        armies: { player: string; faction: string | null; colour: string | null; mark: PreviewFaction | null }[]
      }[]
      footer: string | null
    }
  | {
      kind: 'roster'
      name: string
      faction: string | null
      detachments: string | null
      points: string | null
      /** How much of its limit the list spends, where its price is known. */
      spent: { points: number; limit: number } | null
      mark: PreviewFaction | null
    }
  /** A player; `label` names what the card is for where it is not their profile, such as a friend invite. */
  | { kind: 'player'; name: string; record: string | null; rank: string | null; colour: string; label?: string }
  | {
      kind: 'reference'
      label: 'Datasheet' | 'Detachment'
      name: string
      faction: string
      points: string | null
      mark: PreviewFaction | null
    }
  /** A reference page: where it sits on the site, its name, and what it holds, and the faction a faction's page is about. */
  | { kind: 'page'; section: string; title: string; description: string; mark: PreviewFaction | null }

/** The size every unfurling client expects of a large card. */
export const PREVIEW_SIZE = { width: 1200, height: 630 } as const

/** How the instance introduces itself wherever a page has nothing more particular to say. */
export const SITE = {
  name: 'Praetorium',
  title: 'Warhammer 40,000 army builder and battle tracker',
  description:
    'Build and check Warhammer 40,000 army lists, then track your games with CP, stratagem checks, scoring and a replay of every turn.',
} as const
