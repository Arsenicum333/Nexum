import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Channel names are unique per workspace instead of globally, so every
 * workspace can have its own #general.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.raw('DROP INDEX IF EXISTS channels_active_name_unique')
    this.schema.raw(
      'CREATE UNIQUE INDEX channels_workspace_active_name_unique ON channels (workspace_id, name) WHERE deleted_at IS NULL'
    )
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS channels_workspace_active_name_unique')
    this.schema.raw(
      'CREATE UNIQUE INDEX channels_active_name_unique ON channels (name) WHERE deleted_at IS NULL'
    )
  }
}
