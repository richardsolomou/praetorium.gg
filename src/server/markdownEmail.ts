import type { List, Nodes, Parents, Root } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { escapeHtml } from './escapeHtml'

// PostHog Support stores each reply as CommonMark, escapes included (`275\.`), and the app renders it with react-markdown.
// An email can't run React, so these read the same syntax tree into the two parts of an email.

/** Only web and mail links reach an email; anything else, such as `javascript:` or a path in the app, stays as text. */
const safeUrl = (url: string) => (/^(?:https?:|mailto:)/i.test(url.trim()) ? url.trim() : undefined)

const walk = (node: Nodes, visit: (node: Nodes) => void) => {
  visit(node)
  if ('children' in node) for (const child of node.children) walk(child, visit)
}

/** The reply's syntax tree, with each reference link or image (`[text][id]`) made an inline one with its definition's URL. */
function parse(markdown: string): Root {
  // Untrimmed, so a reply that opens with an indented code block stays code, as the app shows it.
  const tree = fromMarkdown(markdown)
  const urls = new Map<string, string>()
  walk(tree, (node) => {
    // CommonMark takes the first definition of a label.
    if (node.type === 'definition' && !urls.has(node.identifier)) urls.set(node.identifier, node.url)
  })
  walk(tree, (node) => {
    if (node.type === 'linkReference') Object.assign(node, { type: 'link', url: urls.get(node.identifier) ?? '' })
    if (node.type === 'imageReference') Object.assign(node, { type: 'image', url: urls.get(node.identifier) ?? '' })
  })
  return tree
}

const marker = (list: List, index: number) => (list.ordered ? `${(list.start ?? 1) + index}.` : '-')

const html = (node: Nodes, tight = false): string => {
  const children = (parent: Parents, tightChildren = tight) => parent.children.map((child) => html(child, tightChildren)).join('')
  switch (node.type) {
    case 'root':
      return children(node)
    case 'paragraph':
      // A tight list's items hold their text without the paragraph's spacing, as react-markdown renders them.
      return tight ? children(node) : `<p>${children(node)}</p>`
    case 'heading':
      return `<p><strong>${children(node)}</strong></p>`
    case 'text':
      // The app keeps a reply's line breaks, so the email does too.
      return escapeHtml(node.value).replaceAll('\n', '<br>')
    case 'emphasis':
      return `<em>${children(node)}</em>`
    case 'strong':
      return `<strong>${children(node)}</strong>`
    case 'delete':
      return `<s>${children(node)}</s>`
    case 'inlineCode':
      return `<code>${escapeHtml(node.value)}</code>`
    case 'code':
      return `<pre style="white-space:pre-wrap">${escapeHtml(node.value)}</pre>`
    case 'break':
      return '<br>'
    case 'thematicBreak':
      return '<hr>'
    case 'blockquote':
      return `<blockquote>${children(node, false)}</blockquote>`
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul'
      const start = node.ordered && node.start != null && node.start !== 1 ? ` start="${node.start}"` : ''
      return `<${tag}${start}>${node.children.map((item) => `<li>${children(item, !node.spread && !item.spread)}</li>`).join('')}</${tag}>`
    }
    case 'link': {
      const href = safeUrl(node.url)
      return href ? `<a href="${escapeHtml(href)}">${children(node)}</a>` : children(node)
    }
    case 'image': {
      // A pasted image shows as a link to it, so the email loads nothing from the reply on its own.
      const href = safeUrl(node.url)
      return href ? `<a href="${escapeHtml(href)}">Image</a>` : escapeHtml(node.alt ?? '')
    }
    case 'html':
      // Raw HTML in a reply shows as the text it is, never as markup.
      return escapeHtml(node.value).replaceAll('\n', '<br>')
    case 'definition':
      return ''
    default:
      return 'children' in node ? children(node) : 'value' in node ? escapeHtml(node.value) : ''
  }
}

const indent = (text: string, prefix: string) =>
  text
    .split('\n')
    .map((line, index) => (index === 0 || !line ? line : `${prefix}${line}`))
    .join('\n')

const text = (node: Nodes): string => {
  const inline = (parent: Parents) => parent.children.map(text).join('')
  const blocks = (parent: Parents, separator = '\n\n') => parent.children.map(text).filter(Boolean).join(separator)
  switch (node.type) {
    case 'root':
      return blocks(node)
    case 'paragraph':
    case 'heading':
    case 'emphasis':
    case 'strong':
    case 'delete':
      return inline(node)
    case 'text':
    case 'inlineCode':
    case 'code':
    case 'html':
      return node.value
    case 'break':
      return '\n'
    case 'thematicBreak':
      return '---'
    case 'blockquote':
      return blocks(node)
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n')
    case 'list':
      return node.children
        .map((item, index) => {
          const prefix = `${marker(node, index)} `
          return `${prefix}${indent(blocks(item, node.spread || item.spread ? '\n\n' : '\n'), ' '.repeat(prefix.length))}`
        })
        .join(node.spread ? '\n\n' : '\n')
    case 'link': {
      const label = inline(node)
      const url = safeUrl(node.url)
      if (!url) return label
      return label && label !== url ? `${label} (${url})` : url
    }
    case 'image': {
      const url = safeUrl(node.url)
      return url ? `Image (${url})` : (node.alt ?? '')
    }
    case 'definition':
      return ''
    default:
      return 'children' in node ? blocks(node) : 'value' in node ? node.value : ''
  }
}

/** A reply's Markdown as email HTML: escaped throughout, with web and mail links only, and no markup of its own. */
export const markdownEmailHtml = (markdown: string) => html(parse(markdown))

/** A reply's Markdown as it reads in plain text: no escapes or emphasis marks, links as `text (url)`, lists as lines. */
export const markdownEmailText = (markdown: string) => text(parse(markdown)).trim()
