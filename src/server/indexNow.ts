import { notFound } from './notFound.ts'
import { unescapeHtml } from './escapeHtml.ts'

/**
 * IndexNow tells Bing and the engines that share its submissions which pages changed, so a points update is recrawled
 * when it ships.
 */

/** At the root, so the key file vouches for every URL on the host. */
export const INDEXNOW_KEY_PATH = '/indexnow.txt'

/** The protocol's own limit on one submission. */
export const INDEXNOW_BATCH = 10_000

/** Null, which leaves IndexNow off, when absent or not a key the protocol accepts. */
export function indexNowKey(value: string | undefined) {
  const key = value?.trim()
  return key && /^[A-Za-z0-9-]{8,128}$/.test(key) ? key : null
}

export function indexNowKeyResponse() {
  const key = indexNowKey(process.env.INDEXNOW_KEY)
  return key
    ? new Response(key, { headers: { 'Cache-Control': 'public, max-age=86400', 'Content-Type': 'text/plain; charset=utf-8' } })
    : notFound()
}

function sitemapEntries(xml: string) {
  const entries = new Map<string, string | null>()
  for (const [, url] of xml.matchAll(/<url>(.*?)<\/url>/gs)) {
    const loc = /<loc>(.*?)<\/loc>/s.exec(url!)?.[1]
    if (loc) entries.set(unescapeHtml(loc), /<lastmod>(.*?)<\/lastmod>/s.exec(url!)?.[1] ?? null)
  }
  return entries
}

/** Pages the sitemap gained or dated afresh. */
export function sitemapChanges(before: string, after: string) {
  const previous = sitemapEntries(before)
  return [...sitemapEntries(after)].filter(([url, modified]) => !previous.has(url) || previous.get(url) !== modified).map(([url]) => url)
}
