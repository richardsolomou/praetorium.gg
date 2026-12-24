import { clipped, countLabel } from '../core/text'

/** Discord's limits on an embed: https://docs.discord.com/developers/resources/message#embed-object-embed-limits */
const TITLE_MAX = 256
export const DESCRIPTION_MAX = 4096
/** Well inside the 6,000 characters all of an embed's text shares, beside a full title and description. */
const FOOTER_MAX = 500

export type DiscordEmbed = { title: string; url?: string; description: string; footer?: { text: string } }

/** Lines under one heading; each entry is shown whole or not at all. */
export type Block = { heading?: string; entries: readonly string[] }

type Page = { title: string; url: string; blocks: readonly Block[]; attribution?: readonly string[] }

/**
 * An answer as one embed. An entry that does not fit is left out whole, never cut mid-rule, and the last line says how many
 * are only on the page.
 */
export function pageEmbed({ title, url, blocks, attribution = [] }: Page): DiscordEmbed {
  const more = (count: number) => `\n\n*${countLabel(count, 'more entry', 'more entries')} on [praetorium.gg](${url})*`
  const total = blocks.reduce((sum, block) => sum + block.entries.length, 0)
  const room = DESCRIPTION_MAX - more(total).length
  let description = ''
  let left = 0
  for (const { heading, entries } of blocks) {
    let opened = false
    for (const entry of entries) {
      const lead = opened ? '\n' : `${description ? '\n\n' : ''}${heading ? `**${heading}**\n` : ''}`
      if (description.length + lead.length + entry.length > room) {
        left += 1
        continue
      }
      description += lead + entry
      opened = true
    }
  }
  return {
    title: clipped(title, TITLE_MAX),
    url,
    description: left ? description + more(left) : description,
    ...(attribution.length ? { footer: { text: clipped(attribution.join(' · '), FOOTER_MAX) } } : {}),
  }
}

/** A Markdown link, whose text may not hold the brackets that end it, as a Legends datasheet's name does. */
export const link = (text: string, url: string) => `[${text.replaceAll('[', '(').replaceAll(']', ')')}](${url})`
