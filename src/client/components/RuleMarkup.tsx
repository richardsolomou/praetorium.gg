import { type ReactNode, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { parseRuleMarkup, type RuleInline, type RuleMarkupBlock } from '../ruleMarkup'

/**
 * Markup the app writes itself, such as a table, read into blocks first so nothing here is given to the browser
 * as markup.
 */
export function RuleMarkup({ markup, className }: { markup: string; className?: string }) {
  const blocks = useMemo(() => parseRuleMarkup(markup), [markup])
  return (
    <div className={cn('space-y-2 font-rules text-sm text-dim', className)}>
      <Blocks blocks={blocks} />
    </div>
  )
}

function Blocks({ blocks }: { blocks: RuleMarkupBlock[] }) {
  return blocks.map((block, at) => {
    const key = `${block.kind}-${at}`
    if (block.kind === 'paragraph')
      return (
        <p key={key}>
          <Inlines content={block.content} />
        </p>
      )
    if (block.kind === 'list') {
      return (
        <ul key={key} className="list-disc space-y-1 pl-5">
          {block.items.map((item, index) => {
            const bullet = `${key}-item-${index}`
            return (
              <li key={bullet} className="space-y-1">
                <Blocks blocks={item} />
              </li>
            )
          })}
        </ul>
      )
    }
    return (
      <div key={key} className="overflow-x-auto">
        <table className="w-full min-w-md border border-edge text-left">
          <tbody>
            {block.rows.map((row, index) => {
              const line = `${key}-row-${index}`
              return (
                <tr key={line} className="border-b border-edge last:border-b-0">
                  {row.map((cell, column) => {
                    const field = `${line}-${column}`
                    return cell.header ? (
                      <th key={field} className="eyebrow border-r border-edge px-2 py-1.5 text-left last:border-r-0">
                        <Inlines content={cell.content} />
                      </th>
                    ) : (
                      <td key={field} className="border-r border-edge px-2 py-1.5 align-top last:border-r-0">
                        <Inlines content={cell.content} />
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  })
}

function Inlines({ content }: { content: RuleInline[] }): ReactNode {
  return content.map((inline, at) => {
    const key = `${inline.kind}-${at}`
    switch (inline.kind) {
      case 'text':
        return inline.text
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-bone">
            <Inlines content={inline.children} />
          </strong>
        )
      case 'emphasis':
        // A slanted last letter leans into the next word, so italics end on a hair of
        // room. The space after them is in the text; this is what makes it legible.
        return (
          <em key={key} className="pe-[0.08em]">
            <Inlines content={inline.children} />
          </em>
        )
      case 'underline':
        return (
          <u key={key} className="underline decoration-runner underline-offset-2">
            <Inlines content={inline.children} />
          </u>
        )
      case 'keyword':
        return (
          <span key={key} className="font-semibold text-parchment">
            <Inlines content={inline.children} />
          </span>
        )
      case 'reference':
        return <span key={key}>{inline.text}</span>
    }
  })
}
