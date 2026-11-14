import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('messages', (table) => {
      table.index(['channel_id', 'id'], 'messages_channel_id_id_index')
    })
  }

  async down() {
    this.schema.alterTable('messages', (table) => {
      table.dropIndex(['channel_id', 'id'], 'messages_channel_id_id_index')
    })
  }
}
