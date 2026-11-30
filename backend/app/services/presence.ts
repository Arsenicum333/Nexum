import db from '@adonisjs/lucid/services/db'
import ws from '#services/ws'

export type UserStatus = 'ONLINE' | 'OFFLINE' | 'DND'

// Two statuses per user:
// - preferred_status: what the user picked in the status menu;
// - status: what other people see. It equals the preferred status while the
//   user has at least one open socket and is OFFLINE otherwise.
class Presence {
  async setPreferredStatus(userId: string, status: UserStatus) {
    await db.from('users').where('id', userId).update({ preferred_status: status })
    const visible = (await ws.isConnected(userId)) ? status : 'OFFLINE'
    await this.setVisibleStatus(userId, visible)
  }

  async connected(userId: string) {
    const user = await db.from('users').where('id', userId).select('preferred_status').first()
    if (user) await this.setVisibleStatus(userId, user.preferred_status as UserStatus)
  }

  async disconnected(userId: string) {
    await this.setVisibleStatus(userId, 'OFFLINE')
  }

  // Nobody is connected right after the server starts
  async resetVisibleStatuses() {
    await db.from('users').whereNot('status', 'OFFLINE').update({ status: 'OFFLINE' })
  }

  async filterReachable(userIds: string[]) {
    if (!userIds.length) return []
    const rows = await db
      .from('users')
      .whereIn('id', userIds)
      .whereNot('status', 'OFFLINE')
      .select('id')
    return rows.map((row) => String(row.id))
  }

  // Everyone who can see this user: members of shared channels and of
  // shared workspaces, plus the user themselves (for their other tabs)
  async getRelatedUserIds(userId: string) {
    const channelPeers = await db
      .from('channel_members as mine')
      .join('channel_members as others', 'others.channel_id', 'mine.channel_id')
      .join('channels', 'channels.id', 'mine.channel_id')
      .where('mine.user_id', userId)
      .where('mine.membership_status', 'ACTIVE')
      .where('others.membership_status', 'ACTIVE')
      .whereNull('channels.deleted_at')
      .distinct('others.user_id')
    const workspacePeers = await db
      .from('workspace_members as mine')
      .join('workspace_members as others', 'others.workspace_id', 'mine.workspace_id')
      .where('mine.user_id', userId)
      .distinct('others.user_id')

    return [
      ...new Set([
        userId,
        ...channelPeers.map((row) => String(row.user_id)),
        ...workspacePeers.map((row) => String(row.user_id)),
      ]),
    ]
  }

  private async setVisibleStatus(userId: string, status: UserStatus) {
    const updated = await db
      .from('users')
      .where('id', userId)
      .whereNot('status', status)
      .update({ status })
    if (!updated) return

    ws.emitToUsers(await this.getRelatedUserIds(userId), 'status:changed', {
      userId,
      status,
    })
  }
}

const presence = new Presence()
export default presence
