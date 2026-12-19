import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { githubSponsorshipQuery } from '../../queries'
import { GithubSupporter } from './GithubSupporter'

function render(status: { available: boolean; linked: boolean; sponsorship: 'public' | 'private' | null }) {
  const client = new QueryClient()
  client.setQueryData(githubSponsorshipQuery().queryKey, status)
  return renderToString(createElement(QueryClientProvider, { client }, createElement(GithubSupporter)))
}

it('fills the sponsorship heart only once the profile shows the Supporter badge', () => {
  const sponsor = render({ available: true, linked: true, sponsorship: 'public' })
  expect(sponsor).toContain('aria-label="GitHub sponsorship"')
  expect(sponsor).toContain('fill-current')
  expect(sponsor).not.toContain('<section')

  const nobody = render({ available: true, linked: true, sponsorship: null })
  expect(nobody).toContain('aria-label="GitHub sponsorship"')
  expect(nobody).not.toContain('fill-current')
})
