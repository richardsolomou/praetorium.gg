// @vitest-environment happy-dom
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PlayerAvatar } from './PlayerAvatar'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('hydrates the initial of a name that starts with an emoji as the server sent it', async () => {
  const avatar = <PlayerAvatar name="🔥 Blaze" />
  const container = document.createElement('div')
  // The page crosses the network as UTF-8, which has no way to write half an emoji.
  container.innerHTML = new TextDecoder().decode(new TextEncoder().encode(renderToString(avatar)))
  const redrawn: unknown[] = []

  await act(async () => hydrateRoot(container, avatar, { onRecoverableError: (error) => redrawn.push(error) }))

  expect(redrawn).toEqual([])
  expect(container.textContent).toBe('🔥')
})
