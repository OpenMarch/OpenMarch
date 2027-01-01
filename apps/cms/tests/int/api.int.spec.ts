import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { describe, it, beforeAll, expect } from 'vitest'

let payload: Payload

describe('API', () => {
  beforeAll(async () => {
    const payloadConfig = await config
    payload = await getPayload({ config: payloadConfig })
  })

  it('fetches users', async () => {
    const users = await payload.find({
      collection: 'users',
    })
    expect(users).toBeDefined()
  })

  it('posts read access returns only published when no user', async () => {
    const result = await payload.find({
      collection: 'posts',
      limit: 100,
      overrideAccess: false,
    })
    for (const doc of result.docs) {
      expect((doc as { status?: string }).status).toBe('published')
    }
  })

  it('instagram posts read access returns only published when no user', async () => {
    const result = await payload.find({
      collection: 'instagram-posts',
      limit: 100,
      overrideAccess: false,
    })
    for (const doc of result.docs) expect(doc.status).toBe('published')
  })

  it('instagram posts refuse a link that is not a post', async () => {
    const create = payload.create({
      collection: 'instagram-posts',
      data: {
        url: 'https://www.instagram.com/openmarch/',
        title: 'Profile',
        date: '2026-12-31T12:00:00.000Z',
        picture: 1,
        status: 'draft',
      },
    })
    await expect(create).rejects.toThrow('Link')
  })
})
