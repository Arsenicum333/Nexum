import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * - channel_members.last_read_message_id: server-side read tracking, so unread
 *   counts and the notification list survive a page reload.
 * - message_mentions.mentioned_as: the nickname exactly as it was written, so a
 *   mention stays highlighted after the mentioned user changes their nickname.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('channel_members', (table) => {
      table
        .bigInteger('last_read_message_id')
        .nullable()
        .references('id')
        .inTable('messages')
        .onDelete('SET NULL')
    })

    this.schema.alterTable('message_mentions', (table) => {
      table.string('mentioned_as', 40).nullable()
    })

    // Existing history counts as read, otherwise everyone starts with
    // every old message marked unread
    this.defer(async (db) => {
      await db.rawQuery(`
        UPDATE channel_members AS membership
        SET last_read_message_id = latest.id
        FROM (SELECT channel_id, MAX(id) AS id FROM messages GROUP BY channel_id) AS latest
        WHERE latest.channel_id = membership.channel_id
      `)
      await db.rawQuery(`
        UPDATE message_mentions AS mention
        SET mentioned_as = LOWER(users.username)
        FROM users
        WHERE users.id = mention.mentioned_user_id
      `)
    })
  }

  async down() {
    this.schema.alterTable('message_mentions', (table) => {
      table.dropColumn('mentioned_as')
    })
    this.schema.alterTable('channel_members', (table) => {
      table.dropColumn('last_read_message_id')
    })
  }
}
