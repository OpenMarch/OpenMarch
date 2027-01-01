import * as migration_20250929_111647 from './20250929_111647'
import * as migration_20260130_052409 from './20260130_052409'
import * as migration_20260131_003112 from './20260131_003112'
import * as migration_20260131_003423 from './20260131_003423'
import * as migration_20260131_010000 from './20260131_010000'
import * as migration_20261217_002704_media_object_key from './20261217_002704_media_object_key'
import * as migration_20270101_170050_instagram_posts from './20270101_170050_instagram_posts'

export const migrations = [
  {
    up: migration_20250929_111647.up,
    down: migration_20250929_111647.down,
    name: '20250929_111647',
  },
  {
    up: migration_20260130_052409.up,
    down: migration_20260130_052409.down,
    name: '20260130_052409',
  },
  {
    up: migration_20260131_003112.up,
    down: migration_20260131_003112.down,
    name: '20260131_003112',
  },
  {
    up: migration_20260131_003423.up,
    down: migration_20260131_003423.down,
    name: '20260131_003423',
  },
  {
    up: migration_20260131_010000.up,
    down: migration_20260131_010000.down,
    name: '20260131_010000',
  },
  {
    up: migration_20261217_002704_media_object_key.up,
    down: migration_20261217_002704_media_object_key.down,
    name: '20261217_002704_media_object_key',
  },
  {
    up: migration_20270101_170050_instagram_posts.up,
    down: migration_20270101_170050_instagram_posts.down,
    name: '20270101_170050_instagram_posts',
  },
]
