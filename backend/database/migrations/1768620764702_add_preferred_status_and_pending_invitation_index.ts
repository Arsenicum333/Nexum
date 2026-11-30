import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * - users.preferred_status: the status the user picked (online / DND / offline).
 *   users.status stays what other people see: the preferred status while the
 *   user is connected, OFFLINE otherwise.
 * - At most one PENDING invitation per user and channel.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('users', (table) => {
      table.string('preferred_status', 16).notNullable().defaultTo('ONLINE')
    })
    this.schema.raw(
      "ALTER TABLE users ADD CONSTRAINT users_preferred_status_check CHECK (preferred_status IN ('ONLINE', 'DND', 'OFFLINE'))"
    )
    // A stored DND was always a choice; ONLINE/OFFLINE cannot be told apart
    // from connection state, so they start as ONLINE.
    this.schema.raw("UPDATE users SET preferred_status = 'DND' WHERE status = 'DND'")

    // Keep only the newest pending invitation before adding the constraint.
    this.schema.raw(`
      UPDATE invitations AS older
      SET status = 'REVOKED', responded_at = NOW()
      FROM invitations AS newer
      WHERE older.status = 'PENDING'
        AND newer.status = 'PENDING'
        AND older.channel_id = newer.channel_id
        AND older.invitee_id = newer.invitee_id
        AND older.id < newer.id
    `)
    this.schema.raw(
      "CREATE UNIQUE INDEX invitations_pending_unique ON invitations (channel_id, invitee_id) WHERE status = 'PENDING'"
    )
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS invitations_pending_unique')
    this.schema.raw('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_preferred_status_check')
    this.schema.alterTable('users', (table) => {
      table.dropColumn('preferred_status')
    })
  }
}
