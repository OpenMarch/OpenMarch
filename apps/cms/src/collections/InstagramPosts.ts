import type { CollectionConfig, PayloadRequest } from 'payload'
import {
  rebuildAfterInstagramChange,
  rebuildAfterInstagramDelete,
} from '../hooks/triggerWebsiteRebuild'

const POST_ADDRESS = /^https:\/\/www\.instagram\.com\/([\w.]+\/)?(p|reel)\/[\w-]+/

/**
 * Instagram posts picked for the app's start page. The website puts the published ones in
 * `/start-feed.json` (apps/website/src/lib/startFeed).
 */
export const InstagramPosts: CollectionConfig = {
  slug: 'instagram-posts',
  labels: { singular: 'Instagram Post', plural: 'Instagram Posts' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'date', 'status'],
  },
  defaultSort: '-date',
  access: {
    read: ({ req: { user } }) => {
      if (user) return true
      return { status: { equals: 'published' } }
    },
  },
  hooks: {
    afterChange: [rebuildAfterInstagramChange],
    afterDelete: [rebuildAfterInstagramDelete],
  },
  fields: [
    {
      name: 'url',
      type: 'text',
      label: 'Link',
      required: true,
      unique: true,
      validate: async (
        value: string | null | undefined,
        { id, req }: { id?: number | string; req: PayloadRequest },
      ) => {
        if (!value || !POST_ADDRESS.test(value))
          return 'Paste a post’s link, like https://www.instagram.com/p/ABC123/'
        const { docs } = await req.payload.find({
          collection: 'instagram-posts',
          where: { url: { equals: value } },
          limit: 1,
          depth: 0,
          req,
        })
        return docs.every((doc) => doc.id === id) || 'This post is already in the list'
      },
    },
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'date',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      admin: {
        date: { pickerAppearance: 'dayOnly' },
      },
    },
    {
      name: 'picture',
      type: 'upload',
      relationTo: 'media',
      required: true,
      filterOptions: {
        mimeType: { contains: 'image' },
      },
    },
    {
      name: 'status',
      type: 'select',
      options: [
        { label: 'Draft', value: 'draft' },
        { label: 'Published', value: 'published' },
      ],
      defaultValue: 'draft',
      required: true,
      admin: {
        position: 'sidebar',
      },
    },
  ],
  timestamps: true,
}
