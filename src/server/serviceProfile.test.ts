import { expect, it, vi } from 'vitest'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

function service(role: 'admin' | 'user', sponsorship: 'public' | 'private' | null, kofi: { public: boolean } | null = null) {
  const repository = {
    profileByUserId: vi.fn().mockResolvedValue({ id: 'player', name: 'Player', image: null }),
    githubSponsorship: vi.fn().mockResolvedValue(sponsorship),
    kofiSupport: vi.fn().mockResolvedValue(kofi),
    isAdmin: vi.fn().mockResolvedValue(role === 'admin'),
  } as unknown as RepositoryPort
  return new PraetoriumService(
    repository,
    () => 0,
    () => 0,
  )
}

it('shows both public supporter and admin status on an administrator profile', async () => {
  expect(await service('admin', 'public').profileService.userProfile('player')).toEqual({
    id: 'player',
    name: 'Player',
    image: null,
    supporter: true,
    admin: true,
  })
})

it('keeps a private sponsorship off an ordinary public profile', async () => {
  expect(await service('user', 'private').profileService.userProfile('player')).toMatchObject({ supporter: false, admin: false })
})

it('shows public Ko-fi support as a supporter, and keeps private Ko-fi support off the profile', async () => {
  const supporter = async (kofi: { public: boolean }) => (await service('user', null, kofi).profileService.userProfile('player'))?.supporter
  expect([await supporter({ public: true }), await supporter({ public: false })]).toEqual([true, false])
})
